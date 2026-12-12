// Read-only candidate verification against real private D1/R2 data.
// Public output is restricted to fixed aggregate counters. No payload,
// race/horse/source identifiers, amounts, names or private errors are logged.
import { pathToFileURL } from 'node:url';
import { appendFileSync } from 'node:fs';
import { getUpcomingGameLeg } from '../src/routes/upcoming-games.js';
import { readCurrentGameHorseFacts } from '../src/routes/upcoming-game-raw-facts.js';
import { requireV75RoundCutoff } from '../src/analysis-round-time.js';
import { swedenDateKey } from '../src/statistics/core.js';

const MAX_BYTES=8*1024*1024,MAX_REQUESTS=40,MAX_ROWS=500000;
const fields=['money','winRate','earningsPerStart','age','currentYear','previousYear'];
const failure=()=>new Error('horse_card_diagnostic_unavailable');
async function bytes(response,limit=MAX_BYTES) {
  if (!response.body?.getReader) throw failure();
  const length=response.headers.get('content-length');
  if (length!=null&&(!/^\d+$/.test(length)||Number(length)>limit)) {
    await response.body.cancel();throw failure();
  }
  const reader=response.body.getReader(),chunks=[];
  let size=0,done=false;
  try {
    while (true) {
      const part=await reader.read();
      if (part.done) {done=true;break;}
      size+=part.value.byteLength;
      if (size>limit) throw failure();
      chunks.push(part.value);
    }
    const result=new Uint8Array(size);
    let offset=0;
    for (const chunk of chunks) {result.set(chunk,offset);offset+=chunk.byteLength;}
    return result;
  } finally {if (!done) await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createReadOnlyHorseCardEnv(config,{fetchImpl=fetch}={}) {
  const account=config.CLOUDFLARE_ACCOUNT_ID,db=config.D1_DATABASE_ID,token=config.CLOUDFLARE_API_TOKEN;
  if (!/^[a-f0-9]{32}$/i.test(account||'')||!/^[a-f0-9-]{36}$/i.test(db||'')
    ||typeof token!=='string'||!token||/[\r\n]/.test(token)) throw failure();
  const base='https://api.cloudflare.com/client/v4/accounts/'+account;
  const cost={requests:0,rowsRead:0,rowsWritten:0,rawObjects:0},cache=new Map();
  const stages={},errors={};
  let failed=false,queue=Promise.resolve();
  function reject(stage,reason) {
    failed=true;
    errors[stage]??=reason;
    return failure();
  }
  function stageFor(sql) {
    if (sql.includes('stat_events')) return 'statistics';
    if (sql.includes('record_events')) return 'records';
    if (sql.includes('verified_live_age')) return 'entries';
    if (sql.includes('AS money_sek')) return 'money';
    if (sql.includes('prior_race_id')) return 'prior_results';
    if (sql.includes('xd.first_200_time')) return 'telemetry';
    if (sql.includes('eq.verification_status')) return 'equipment';
    if (sql.includes('raw_object_key')) return 'archive_source';
    if (sql.includes('x.external_id')) return 'horse_mapping';
    if (sql.includes('first_leg_start')) return 'sample_round';
    if (sql.includes('active_entries')) return 'round_legs';
    if (sql.includes('system_count')) return 'round';
    return 'other_read';
  }
  async function request(stage,url,method,body) {
    if (++cost.requests>MAX_REQUESTS||cost.rowsRead>MAX_ROWS) throw reject(stage,'budget');
    try {
      return await fetchImpl(url,{method,redirect:'manual',signal:AbortSignal.timeout(25000),
        headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},body});
    } catch (error) {
      throw reject(stage,error?.name==='TimeoutError'||error?.name==='AbortError'?'timeout':'transport');
    }
  }
  const DB={prepare(sql) {
    const stage=stageFor(sql);
    const code=sql.replace(/'(?:''|[^'])*'/g,"''").replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
    if (!/^\s*(SELECT|WITH)\b/i.test(code)||/;|\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM)\b/i.test(code)) throw reject(stage,'not_readonly');
    let params=[];
    async function read() {
      const stageCost=stages[stage]??={requests:0,rowsRead:0};
      stageCost.requests++;
      try {
        const res=await request(stage,base+'/d1/database/'+db+'/query','POST',JSON.stringify({sql,params}));
        if (res.status!==200) {await res.body?.cancel();throw reject(stage,'http_'+res.status);}
        const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bytes(res)));
        const row=doc.result?.[0],meta=row?.meta;
        if (doc.success!==true||doc.result?.length!==1||row?.success!==true||!Array.isArray(row.results)) throw reject(stage,'query_failed');
        if (meta?.rows_written!==0||meta.changed_db===true) throw reject(stage,'write_or_unknown');
        if (!Number.isSafeInteger(meta.rows_read)||meta.rows_read<0) throw reject(stage,'invalid_cost');
        cost.rowsRead+=meta.rows_read;stageCost.rowsRead+=meta.rows_read;
        if (cost.rowsRead>MAX_ROWS) throw reject(stage,'row_budget');
        return {results:row.results};
      } catch {
        if (!errors[stage]) throw reject(stage,'invalid_response');
        throw failure();
      }
    }
    // The D1 REST API is not the in-Worker binding. Avoid simultaneous
    // remote queries contending for the same database.
    function all() {
      const result=queue.then(read);
      queue=result.catch(()=>{});
      return result;
    }
    const statement={bind(...values){params=values;return statement;},all,async first(){return (await all()).results[0]??null;}};
    return statement;
  }};
  const RAW_BUCKET={async get(key) {
    if (!/^raw\/official_provider\/[a-f0-9]{64}\.json$/.test(key)) throw failure();
    if (cache.has(key)) return cache.get(key);
    if (++cost.rawObjects>2) {failed=true;throw failure();}
    const res=await request('raw_object',base+'/r2/buckets/kentaurai-raw/objects/'+key,'GET');
    if (res.status!==200) {await res.body?.cancel();throw reject('raw_object','http_'+res.status);}
    const raw=await bytes(res);
    const object={size:raw.byteLength,async arrayBuffer(){return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);}};
    cache.set(key,object);return object;
  }};
  return {env:{DB,RAW_BUCKET},cost,stages,errors,hasFailed:()=>failed};
}
const blank=()=>Object.fromEntries(fields.map(key=>[key,{matched:0,mismatched:0,unknown:0}]));
function compare(counter,expected,actual) {
  if (expected==null) counter.unknown++;
  else if (expected===actual) counter.matched++;
  else counter.mismatched++;
}
function annualExpected(row) {
  if (!row||!Number.isSafeInteger(row.starts)||row.starts<0) return null;
  const keys=['wins','seconds','thirds'];
  if (keys.some(key=>row[key]!=null&&(!Number.isSafeInteger(row[key])||row[key]<0))) return null;
  if (keys.reduce((sum,key)=>sum+(row[key]??0),0)>row.starts) return null;
  return row;
}
export function compareHorseCardSample(cards,raw,year) {
  const checks=blank();
  const byMoney=new Map((raw?.money||[]).map(row=>[row.horse_id,row.money_sek]));
  const stats=new Map((raw?.stats||[]).map(row=>[row.horse_id+'|'+row.snapshot_scope,row]));
  let invariantFailures=0;
  for (const card of cards) {
    const id=card.horseId,amount=byMoney.get(id)??null;
    const life=annualExpected(stats.get(id+'|life'));
    const wins=life?.wins,starts=life?.starts;
    compare(checks.money,amount,card.careerEarningsSek);
    compare(checks.winRate,starts>0&&wins!=null?wins/starts:null,card.careerWinRate);
    compare(checks.earningsPerStart,amount!=null&&starts>0?Math.floor(amount/starts):null,card.averageEarningsPerStartSek);
    compare(checks.age,raw?.ages.get(id)??null,card.age);
    for (const [label,scope,actual] of [['currentYear',year,card.yearStats?.currentYear],['previousYear',year-1,card.yearStats?.prevYear]]) {
      const expected=annualExpected(stats.get(id+'|year:'+scope));
      if (!expected) {checks[label].unknown++;continue;}
      const matches=actual?.partial!==true&&actual?.starts===expected.starts&&
        ['wins','seconds','thirds'].every(key=>expected[key]==null||actual?.[key]===expected[key]);
      compare(checks[label],true,matches);
    }
    if (card.careerWinRate!=null&&(card.careerWinRate<0||card.careerWinRate>1||!Number.isFinite(card.careerWinRate))) invariantFailures++;
    if (card.averageEarningsPerStartSek!=null&&(!Number.isSafeInteger(card.averageEarningsPerStartSek)||card.averageEarningsPerStartSek<0)) invariantFailures++;
    if (card.averageFirstPrizeSek!=null&&(!card.firstPrizeCoverage?.complete||!Number.isFinite(card.averageFirstPrizeSek)||card.averageFirstPrizeSek<0)) invariantFailures++;
    if ((card.recentStarts||[]).length>5) invariantFailures++;
  }
  return {cards:cards.length,rawAvailable:raw!=null,checks,invariantFailures};
}
export async function diagnoseHorseCards(env,now=new Date()) {
  const date=swedenDateKey(now),reports={};
  for (const type of ['V75','V86']) {
    let phase='sample_round';
    try {
    const round=await env.DB.prepare(`
      SELECT gr.id,gr.game_type,gr.round_date,gr.bet_stop_at,gr.scheduled_start_at,r.id race_id,r.scheduled_start_at first_leg_start
      FROM game_rounds gr JOIN game_legs gl ON gl.game_round_id=gr.id AND gl.leg_number=1
      JOIN races r ON r.id=gl.race_id
      WHERE gr.game_type=? AND gr.round_date>=? AND gr.round_date<=date(?,'+7 days')
        AND (SELECT COUNT(*) FROM game_legs gg WHERE gg.game_round_id=gr.id)=?
        AND EXISTS(SELECT 1 FROM source_records sr WHERE sr.source_type='official_provider'
          AND sr.external_id='game:'||gr.id AND sr.quality_status='normalized_verified_subset')
      ORDER BY gr.round_date,gr.id LIMIT 1
    `).bind(type,date,date,type==='V75'?7:8).first();
    if (!round) {reports[type]={sampleAvailable:false};continue;}
    phase='cutoff';
    const cutoff=type==='V75'?requireV75RoundCutoff(round).at:
      round.first_leg_start||round.scheduled_start_at||round.round_date+'T23:59:59Z';
    phase='card_read';
    const result=await getUpcomingGameLeg(env,round.id,1);
    if (!result||!result.entries.length||result.entries.length>20) throw failure();
    const entries=result.entries.filter(card=>!card.scratched);
    phase='raw_comparison';
    const raw=await readCurrentGameHorseFacts(env,{id:round.id,gameType:type,roundDate:round.round_date},
      {legNumber:1,raceId:round.race_id},cutoff,
      entries.map(card=>({race_entry_id:card.raceEntryId,horse_id:card.horseId})),[]);
    reports[type]={sampleAvailable:true,...compareHorseCardSample(entries,raw,Number(round.round_date.slice(0,4)))};
    } catch {
      reports[type]={sampleAvailable:false,errorStage:phase};
    }
  }
  return reports;
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const reader=createReadOnlyHorseCardEnv(process.env);
    const reports=await diagnoseHorseCards(reader.env);
    const values=Object.values(reports);
    const checked=values.filter(x=>x.sampleAvailable&&x.rawAvailable&&x.cards>0);
    const mismatches=checked.reduce((sum,x)=>sum+x.invariantFailures+Object.values(x.checks).reduce((a,c)=>a+c.mismatched,0),0);
    const coverage=checked.reduce((sum,x)=>sum+Object.values(x.checks).reduce((a,c)=>a+c.matched,0),0);
    const passed=!reader.hasFailed()&&checked.length>0&&coverage>0&&mismatches===0
      &&values.every(value=>!value.errorStage&&(!value.sampleAvailable||(value.rawAvailable&&value.cards>0)));
    const report={readOnly:true,passed,reports,cost:reader.cost,stages:reader.stages,errors:reader.errors};
    const output=JSON.stringify(report);
    console.log(output);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Horse-card archived-source verification\n\n'+output+'\n');
    if (!passed) process.exitCode=1;
  } catch {
    console.error('horse_card_diagnostic_unavailable');
    process.exitCode=1;
  }
}
