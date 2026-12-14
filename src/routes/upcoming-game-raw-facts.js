import { validateOfficialGamePayload } from '../import/official-live.js';
import { parseHorseAggregate, parseOfficialRecord } from '../import/official-snapshots.js';
import { officialHorseMoney } from '../import/official-horse-money.js';

const MAX_BYTES=8*1024*1024;

// Read the exact latest normalized game capture only when a current-source
// indexed aggregate is missing. This is an independent integrity-checked raw
// read, not acceptance of incomplete snapshot writes. No fetch or mutation.
export async function readCurrentGameHorseFacts(env, round, leg, cutoff, entries, indexedFacts) {
  if (!env.RAW_BUCKET?.get || !entries.length) return null;
  try {
    const source=await env.DB.prepare(`
      SELECT id,external_id,fetched_at,raw_object_key,content_hash
      FROM source_records
      WHERE source_type='official_provider' AND external_id=?
        AND quality_status='normalized_verified_subset'
        AND julianday(fetched_at)<=julianday(?)
      ORDER BY fetched_at DESC,id DESC LIMIT 1
    `).bind('game:'+round.id,cutoff).first();
    if (!source || !/^[a-f0-9]{64}$/.test(source.content_hash||'')
      || source.raw_object_key!=='raw/official_provider/'+source.content_hash+'.json') return null;
    const scopes=['life','year:'+round.roundDate.slice(0,4),'year:'+(Number(round.roundDate.slice(0,4))-1)];
    const complete=entries.every(entry=>scopes.every(scope=>indexedFacts.some(row=>
      row.horse_id===entry.horse_id && row.snapshot_scope===scope &&
      row.effective_source_record_id===source.id &&
      row.starts!=null && row.wins!=null && row.seconds!=null && row.thirds!=null &&
      (scope!=='life'||row.verified_career_earnings_sek!=null))));
    if (complete) return null;
    const object=await env.RAW_BUCKET.get(source.raw_object_key);
    if (!object || !Number.isSafeInteger(object.size)||object.size<1||object.size>MAX_BYTES) return null;
    const bytes=await object.arrayBuffer();
    if (bytes.byteLength!==object.size||bytes.byteLength>MAX_BYTES) return null;
    const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
      .map(value=>value.toString(16).padStart(2,'0')).join('');
    if (digest!==source.content_hash) return null;
    const game=validateOfficialGamePayload(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
    const race=game.races[leg.legNumber-1];
    if (game.gameId!==round.id||game.gameType!==round.gameType||game.roundDate!==round.roundDate||race?.id!==leg.raceId) return null;
    const {results:mappings}=await env.DB.prepare(`
      SELECT re.id,re.horse_id,re.start_number,x.external_id
      FROM race_entries re JOIN horse_external_ids x ON x.horse_id=re.horse_id
      WHERE re.race_id=? AND x.source_type='official'
        AND NOT EXISTS (SELECT 1 FROM normalized_observations no
          WHERE no.entity_type='horse' AND no.entity_id=re.horse_id AND no.source_record_id=?
            AND no.quality_status<>'normalized_verified_subset')
    `).bind(leg.raceId,source.id).all();
    const mapped=new Map();
    for (const row of mappings||[]) {
      const key=String(row.start_number)+'|'+String(row.external_id);
      if (mapped.has(key)) mapped.set(key,null);
      else mapped.set(key,row);
    }
    const stats=[],money=[],records=[],ages=new Map(),equipment=new Map(),mappedHorses=new Set();
    // A verified declaration belongs to one race entry only. Never put it in
    // the horse maps (multiple unrelated starters can all have a null ID).
    const declarations=new Map();
    for (const start of race.starts) {
      const horse=start.horse;
      const row=mapped.get(String(start.number)+'|'+String(horse?.id));
      const linked=row && entries.some(entry=>entry.race_entry_id===row.id && entry.horse_id===row.horse_id);
      let declaration=null;
      if (linked) {
        mappedHorses.add(row.horse_id);
      } else {
        // Only use the exact start from this hash-verified game and race.
        // A newly supplied permanent ID needs normal import and reconciliation.
        if (horse.id!=null && horse.id!==0 && horse.id!=='0' && horse.id!=='') continue;
        const matches=entries.filter(entry=>entry.horse_id===null &&
          entry.source_start_id===start.id && entry.start_number===start.number &&
          entry.declared_horse_name===horse.name);
        if (matches.length!==1) continue;
        declaration={scopes:new Map(),records:[],age:null,moneySek:null};
        declarations.set(matches[0].race_entry_id,declaration);
      }
      const shoes=horse.shoes,sulky=horse.sulky;
      const front=shoes?.reported===true&&typeof shoes.front?.hasShoe==='boolean'?!shoes.front.hasShoe:null;
      const rear=shoes?.reported===true&&typeof shoes.back?.hasShoe==='boolean'?!shoes.back.hasShoe:null;
      const sulkyType=sulky?.reported===true&&typeof sulky.type?.text==='string'?sulky.type.text.trim()||null:null;
      if (linked) equipment.set(row.horse_id,{barefootFront:front,barefootRear:rear,sulkyType});
      const amount=officialHorseMoney(horse.money);
      if (declaration) declaration.moneySek=amount;
      else if (amount!=null) money.push({horse_id:row.horse_id,money_sek:amount,
        source_fetched_at:source.fetched_at,external_id:source.external_id,event_date:round.roundDate});
      if (Number.isSafeInteger(horse.age)&&horse.age>=1&&horse.age<=30) {
        if (declaration) declaration.age=horse.age;
        else ages.set(row.horse_id,horse.age);
      }
      for (const scope of scopes) {
        try {
          const value=scope==='life'?horse.statistics?.life:horse.statistics?.years?.[scope.slice(5)];
          if (!value||typeof value!=='object'||Array.isArray(value)) continue;
          // Parse only the verified count fields; malformed unrelated raw
          // money units must not hide otherwise valid counts.
          const aggregate=parseHorseAggregate({starts:value.starts,placement:value.placement});
          if (!aggregate) continue;
          if (declaration) {
            declaration.scopes.set(scope,[{starts:aggregate.starts,wins:aggregate.wins,
              seconds:aggregate.seconds,thirds:aggregate.thirds,verified_career_earnings_sek:amount}]);
            continue;
          }
          stats.push({horse_id:row.horse_id,snapshot_scope:scope,starts:aggregate.starts,
            wins:aggregate.wins,seconds:aggregate.seconds,thirds:aggregate.thirds,
            effective_source_record_id:source.id,source_external_id:source.external_id,
            event_date:round.roundDate,verified_career_earnings_sek:amount});
        } catch { /* A malformed optional aggregate is unknown, not zero. */ }
      }
      const lifetime=horse.statistics?.life?.records;
      for (const value of [horse.record,...(Array.isArray(lifetime)?lifetime:[])]) {
        try {
          const rec=parseOfficialRecord(value);
          if (rec) (declaration?.records ?? records).push({horse_id:row?.horse_id??null,start_method:rec.startMethod,
            distance_group:rec.distanceGroup,time_minutes:rec.timeMinutes,
            time_seconds:rec.timeSeconds,time_tenths:rec.timeTenths,place:rec.place});
        } catch { /* Preserve the remaining verified fields. */ }
      }
    }
    return {stats,money,records,ages,equipment,mappedHorses,declarations};
  } catch {
    // Missing retention, hash mismatch or unavailable storage cannot break
    // the indexed path. No private error strings or payloads are logged.
    return null;
  }
}
