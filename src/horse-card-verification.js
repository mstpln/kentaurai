import { getUpcomingGameLeg, roundHistoryCutoff } from './routes/upcoming-games.js';
import { readExtendedHorseCardEvidence, compareExtendedHorseCards } from './horse-card-extended-verification.js';
import { readCurrentGameHorseFacts } from './routes/upcoming-game-raw-facts.js';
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

const blank=()=>Object.fromEntries(fields.map(key=>[key,{matched:0,mismatched:0,unknown:0,sourceConflicts:0}]));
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

// Independent D1 aggregation used only when the card exposes a source
// contradiction. Distinct finalized race identities and podium minima are
// recomputed rather than accepting a self-reported conflict as a pass.
async function readAnnualLowerBounds(env,round,cutoff,year) {
  const {results}=await env.DB.prepare(`
    SELECT cur.horse_id,CAST(substr(hr.race_date,1,4) AS INTEGER) AS year,
      COUNT(DISTINCT hr.id) AS starts,
      COUNT(DISTINCT CASE WHEN rr.placing=1 THEN hr.id END) AS wins,
      COUNT(DISTINCT CASE WHEN rr.placing=2 THEN hr.id END) AS seconds,
      COUNT(DISTINCT CASE WHEN rr.placing=3 THEN hr.id END) AS thirds,
      COUNT(DISTINCT CASE WHEN (typeof(rr.placing)='integer' AND rr.placing>=0) OR rr.disqualified=1 THEN hr.id END) AS classified
    FROM race_entries cur INDEXED BY idx_entries_race
    CROSS JOIN race_entries hre INDEXED BY idx_entries_horse_race ON hre.horse_id=cur.horse_id AND hre.id<>cur.id AND COALESCE(hre.scratched,0)=0
    CROSS JOIN races hr ON hr.id=hre.race_id
    CROSS JOIN race_results rr ON rr.race_entry_id=hre.id
    LEFT JOIN source_records sr ON sr.id=rr.source_record_id
    WHERE cur.race_id=? AND rr.result_status IN ('official','final')
      AND hr.race_date>=? AND hr.race_date<?
      AND ((hr.scheduled_start_at IS NOT NULL AND julianday(hr.scheduled_start_at)<julianday(?))
        OR (hr.scheduled_start_at IS NULL AND hr.race_date<?))
      AND (rr.source_record_id IS NULL OR julianday(sr.fetched_at)<=julianday(?))
    GROUP BY cur.horse_id,substr(hr.race_date,1,4)
  `).bind(round.race_id,(year-1)+'-01-01',(year+1)+'-01-01',cutoff,round.round_date,cutoff).all();
  return new Map((results||[]).map(row=>[row.horse_id+'|'+row.year,row]));
}
function verifiedAnnualConflict(conflict,actual,expected,known) {
  if (!conflict||!known||actual?.partial!==true) return null;
  const keys=['starts','wins','seconds','thirds'];
  if (!keys.every(key=>(conflict.official?.[key]??null)===(expected[key]??null)
    &&conflict.knownMinimum?.[key]===known[key]&&actual[key]===known[key])) return null;
  const placingKeys=keys.slice(1);
  const reason=expected.starts<known.starts?'starts_below_known':
    placingKeys.some(key=>expected[key]!=null&&expected[key]<known[key])?'podium_below_known':
    known.classified-known.wins-known.seconds-known.thirds+
      placingKeys.reduce((sum,key)=>sum+(expected[key]??known[key]),0)>expected.starts?'capacity_below_known':null;
  return reason&&reason===conflict.reason?reason:null;
}

export function compareHorseCardSample(cards,raw,year,knownAnnual=new Map()) {
  const checks=blank(),annualConflictReasons={starts_below_known:0,podium_below_known:0,capacity_below_known:0};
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
    for (const [label,scope,actual,conflict] of [
      ['currentYear',year,card.yearStats?.currentYear,card.annualSourceConflicts?.currentYear],
      ['previousYear',year-1,card.yearStats?.prevYear,card.annualSourceConflicts?.prevYear]]) {
      const expected=annualExpected(stats.get(id+'|year:'+scope));
      if (!expected) {checks[label].unknown++;continue;}
      const matches=actual?.partial!==true&&actual?.starts===expected.starts&&
        ['wins','seconds','thirds'].every(key=>expected[key]==null||actual?.[key]===expected[key]);
      if (matches&&!conflict) {checks[label].matched++;continue;}
      const reason=verifiedAnnualConflict(conflict,actual,expected,knownAnnual.get(id+'|'+scope));
      if (reason) {checks[label].sourceConflicts++;annualConflictReasons[reason]++;}
      else checks[label].mismatched++;
    }
    if (card.careerWinRate!=null&&(card.careerWinRate<0||card.careerWinRate>1||!Number.isFinite(card.careerWinRate))) invariantFailures++;
    if (card.averageEarningsPerStartSek!=null&&(!Number.isSafeInteger(card.averageEarningsPerStartSek)||card.averageEarningsPerStartSek<0)) invariantFailures++;
    const knownPrizes=card.firstPrizeCoverage?.knownStarts;
    const careerStarts=card.firstPrizeCoverage?.careerStarts;
    if (knownPrizes!=null && (!Number.isSafeInteger(knownPrizes)||knownPrizes<0)) invariantFailures++;
    if (careerStarts!=null && (!Number.isSafeInteger(careerStarts)||careerStarts<1
      || (Number.isSafeInteger(knownPrizes)&&knownPrizes>careerStarts))) invariantFailures++;
    // A verified partial sample is valid since PR #387: completeness is
    // reported separately, never required for a mathematically sound mean.
    if (card.averageFirstPrizeSek!=null && (!Number.isFinite(card.averageFirstPrizeSek)
      ||card.averageFirstPrizeSek<0||!Number.isSafeInteger(knownPrizes)||knownPrizes<1)) invariantFailures++;
    if (knownPrizes===0&&card.averageFirstPrizeSek!=null) invariantFailures++;
    if (card.firstPrizeCoverage?.complete===true &&
      !(Number.isSafeInteger(knownPrizes)&&Number.isSafeInteger(careerStarts)
        &&knownPrizes===careerStarts)) invariantFailures++;
    if ((card.recentStarts||[]).length>5) invariantFailures++;
  }
  return {cards:cards.length,sourceAvailable:raw!=null,checks,annualConflictReasons,invariantFailures};
}
// Validate start-level card identity without assigning unrelated null horse IDs
// to one common horse. Only mapped identities can be checked against history.
export function classifyHorseCardIdentity(entries,activeEntries) {
  if(!Array.isArray(entries)||!Number.isSafeInteger(activeEntries)||entries.length!==activeEntries
    ||entries.some(card=>typeof card.raceEntryId!=='string'||!card.raceEntryId
      ||typeof card.horseName!=='string'||!card.horseName.trim())
    ||new Set(entries.map(card=>card.raceEntryId)).size!==entries.length) return null;
  const linked=entries.filter(card=>typeof card.horseId==='string'&&card.horseId);
  if(new Set(linked.map(card=>card.horseId)).size!==linked.length) return null;
  return {linked,unlinkedEntries:entries.length-linked.length};
}

export async function diagnoseHorseCards(env,now=new Date(),{readFacts=readCurrentGameHorseFacts,product=null,legNumber=1,includeExtended=false}={}) {
  if(product!=null&&!['V75','V86'].includes(product))throw failure();
  if(!Number.isSafeInteger(legNumber)||legNumber<1||legNumber>8||product==='V75'&&legNumber>7)throw failure();
  const date=swedenDateKey(now),reports={};
  for (const type of product?[product]:['V75','V86']) {
    if(type==='V75'&&legNumber>7)continue;
    let phase='sample_round';
    try {
      const round=await env.DB.prepare(`
        SELECT gr.id,gr.game_type,gr.round_date,gr.bet_stop_at,gr.scheduled_start_at,r.id race_id,r.scheduled_start_at leg_start,
          (SELECT first_r.scheduled_start_at FROM game_legs first_gl JOIN races first_r ON first_r.id=first_gl.race_id
           WHERE first_gl.game_round_id=gr.id AND first_gl.leg_number=1) first_leg_start
        FROM game_rounds gr JOIN game_legs gl ON gl.game_round_id=gr.id AND gl.leg_number=?
        JOIN races r ON r.id=gl.race_id
        WHERE gr.game_type=? AND gr.round_date>=? AND gr.round_date<=date(?,'+7 days')
          AND (SELECT COUNT(*) FROM game_legs gg WHERE gg.game_round_id=gr.id)=?
          AND EXISTS(SELECT 1 FROM source_records sr WHERE sr.source_type='official_provider'
            AND sr.external_id='game:'||gr.id AND sr.quality_status='normalized_verified_subset')
        ORDER BY gr.round_date,gr.id LIMIT 1
      `).bind(legNumber,type,date,date,type==='V75'?7:8).first();
      if (!round) {reports[type]={sampleAvailable:false};continue;}
      phase='cutoff';
      const roundModel={id:round.id,gameType:type,roundDate:round.round_date,betStopAt:round.bet_stop_at,
        scheduledStartAt:round.scheduled_start_at,legs:[{legNumber:1,scheduledStartAt:round.first_leg_start}]};
      const cutoff=roundHistoryCutoff(roundModel,{scheduledStartAt:round.leg_start});
      phase='card_read';
      const result=await getUpcomingGameLeg(env,round.id,legNumber);
      if(!result||!result.entries.length||result.entries.length>20)throw failure();
      const entries=result.entries.filter(card=>!card.scratched);
      if(entries.length!==result.leg.activeEntries)throw failure();
      // Unknown horse IDs remain null; start-level identity is independently
      // validated. Never turn a declared name into a permanent horse mapping.
      const identity=classifyHorseCardIdentity(entries,result.leg.activeEntries);
      if(!identity)throw failure();
      const {linked,unlinkedEntries:unlinked}=identity;
      phase='raw_comparison';
      // Never compare two distinct unknown starters through the shared null ID.
      // Such entries remain visible but have no identity-based statistics.
      const raw=linked.length?await readFacts(env,roundModel,{legNumber,raceId:round.race_id},cutoff,
        linked.map(card=>({race_entry_id:card.raceEntryId,horse_id:card.horseId})),[]):null;
      const year=Number(round.round_date.slice(0,4));
      const knownAnnual=linked.some(card=>card.annualSourceConflicts?.prevYear||card.annualSourceConflicts?.currentYear)
        ?await readAnnualLowerBounds(env,round,cutoff,year):new Map();
      // Arithmetic and card-shape invariants apply to every visible starter;
      // source-backed identity comparisons remain unknown for null horse IDs.
      const comparison=compareHorseCardSample(entries,raw,year,knownAnnual);
      const report={sampleAvailable:true,...comparison,cards:entries.length,
        linkedEntries:linked.length,unlinkedEntries:unlinked,identityOnly:linked.length===0};
      if(raw?.mappedHorses&&linked.some(card=>!raw.mappedHorses.has(card.horseId)))report.invariantFailures++;
      // Extended statistics are available only for linked identities. Missing
      // permanent IDs must not cause a made-up telemetry/form comparison.
      if(includeExtended&&linked.length){
        phase='extended_comparison';
        const evidence=await readExtendedHorseCardEvidence(env,roundModel,result.leg,cutoff,now);
        Object.assign(report.checks,compareExtendedHorseCards(linked,raw,result.leg,evidence));
      }
      reports[type]=report;
    } catch {
      reports[type]={sampleAvailable:false,errorStage:phase};
    }
  }
  return reports;
}

export function summarizeHorseCardReports(reports) {
  const values=Object.values(reports);
  const checked=values.filter(x=>x.sampleAvailable&&x.sourceAvailable&&x.cards>0);
  // Card-shape/arithmetic invariants apply even when there is no mapped horse
  // for a source comparison; do not silently forgive invalid declared cards.
  const mismatches=values.filter(x=>x.sampleAvailable).reduce((sum,x)=>sum+(x.invariantFailures||0),0)
    +checked.reduce((sum,x)=>sum+Object.values(x.checks).reduce((a,c)=>a+c.mismatched,0),0);
  const coverage=checked.reduce((sum,x)=>sum+Object.values(x.checks).reduce((a,c)=>a+c.matched,0),0);
  const identityOnly=values.filter(x=>x.sampleAvailable&&x.identityOnly&&x.unlinkedEntries>0);
  const comparable=values.filter(x=>x.sampleAvailable&&!x.identityOnly);
  return {passed:mismatches===0
    &&checked.every(x=>x.checks.money.matched>0)
    &&comparable.every(x=>x.sourceAvailable&&x.cards>0)
    &&values.every(value=>!value.errorStage&&(!value.sampleAvailable||value.cards>0))
    &&(checked.length>0&&coverage>0||identityOnly.length>0&&comparable.length===0),
    coverage,mismatches,identityOnlyLegs:identityOnly.length};
}
