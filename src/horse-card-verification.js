import { getUpcomingGameLeg } from './routes/upcoming-games.js';
import { readCurrentGameHorseFacts } from './routes/upcoming-game-raw-facts.js';
import { requireV75RoundCutoff } from './analysis-round-time.js';
import { swedenDateKey } from './statistics/core.js';

const fields=['money','winRate','earningsPerStart','age','currentYear','previousYear'];
const failure=()=>new Error('horse_card_diagnostic_unavailable');

// Independent same-source indexed proof for the pre-deployment runner.
// This is NOT a raw archive comparison. Missing indexed facts stay unknown.
export async function readIndexedCurrentGameHorseFacts(env,round,leg,cutoff,entries) {
  const source=await env.DB.prepare(`
    SELECT id FROM source_records
    WHERE source_type='official_provider' AND external_id=?
      AND quality_status='normalized_verified_subset' AND julianday(fetched_at)<=julianday(?)
    ORDER BY fetched_at DESC,id DESC LIMIT 1
  `).bind('game:'+round.id,cutoff).first();
  if (!source) return null;
  const ids=new Set(entries.map(row=>row.horse_id));
  const {results:observations}=await env.DB.prepare(`
    SELECT re.horse_id,no.fields_json
    FROM race_entries re INDEXED BY idx_entries_race
    CROSS JOIN normalized_observations no ON no.entity_type='horse' AND no.entity_id=re.horse_id
      AND no.source_record_id=?
    WHERE re.race_id=? AND no.quality_status='normalized_verified_subset'
      AND julianday(no.observed_at)<=julianday(?)
  `).bind(source.id,leg.raceId,cutoff).all();
  const money=[],ages=new Map();
  for (const row of observations||[]) {
    if (!ids.has(row.horse_id)) continue;
    const fact=JSON.parse(row.fields_json);
    if (Number.isSafeInteger(fact.careerEarningsSek)&&fact.careerEarningsSek>=0)
      money.push({horse_id:row.horse_id,money_sek:fact.careerEarningsSek});
    if (Number.isSafeInteger(fact.ageYears)&&fact.ageYears>=1&&fact.ageYears<=30) ages.set(row.horse_id,fact.ageYears);
  }
  const {results:stats}=await env.DB.prepare(`
    SELECT hs.horse_id,hs.snapshot_scope,hs.starts,hs.wins,hs.seconds,hs.thirds
    FROM horse_stat_snapshots hs INDEXED BY idx_horse_stat_snapshots_source_record
    CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=hs.source_record_id AND os.status='complete'
    WHERE hs.source_record_id=? AND hs.quality_status='verified_official_snapshot'
      AND julianday(hs.observed_at)<=julianday(?)
    UNION
    SELECT hs.horse_id,hs.snapshot_scope,hs.starts,hs.wins,hs.seconds,hs.thirds
    FROM official_snapshot_observations oo
    CROSS JOIN horse_stat_snapshots hs ON hs.id=oo.snapshot_id AND hs.horse_id=oo.entity_key AND hs.snapshot_scope=oo.scope_key
    CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=oo.source_record_id AND os.status='complete'
    WHERE oo.source_record_id=? AND oo.snapshot_family='horse_stat'
      AND hs.quality_status='verified_official_snapshot'
      AND julianday(oo.observed_at)<=julianday(?) AND julianday(hs.observed_at)<=julianday(oo.observed_at)
  `).bind(source.id,cutoff,source.id,cutoff).all();
  return {money,ages,stats:(stats||[]).filter(row=>ids.has(row.horse_id))};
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
  return {cards:cards.length,sourceAvailable:raw!=null,checks,invariantFailures};
}
export async function diagnoseHorseCards(env,now=new Date(),{readFacts=readCurrentGameHorseFacts}={}) {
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
    const raw=await readFacts(env,{id:round.id,gameType:type,roundDate:round.round_date},
      {legNumber:1,raceId:round.race_id},cutoff,
      entries.map(card=>({race_entry_id:card.raceEntryId,horse_id:card.horseId})),[]);
    reports[type]={sampleAvailable:true,...compareHorseCardSample(entries,raw,Number(round.round_date.slice(0,4)))};
    } catch {
      reports[type]={sampleAvailable:false,errorStage:phase};
    }
  }
  return reports;
}

export function summarizeHorseCardReports(reports) {
  const values=Object.values(reports);
  const checked=values.filter(x=>x.sampleAvailable&&x.sourceAvailable&&x.cards>0);
  const mismatches=checked.reduce((sum,x)=>sum+x.invariantFailures+Object.values(x.checks).reduce((a,c)=>a+c.mismatched,0),0);
  const coverage=checked.reduce((sum,x)=>sum+Object.values(x.checks).reduce((a,c)=>a+c.matched,0),0);
  return {passed:checked.length>0&&coverage>0&&mismatches===0
    &&checked.every(x=>x.checks.money.matched>0)
    &&values.every(value=>!value.errorStage&&(!value.sampleAvailable||(value.sourceAvailable&&value.cards>0))),coverage,mismatches};
}
