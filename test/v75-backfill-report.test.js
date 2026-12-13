import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { startV75Backfill, stepV75Backfill, v75RoundRecoveryCoverage } from '../src/import/v75-backfill.js';
import { normalizeOfficialGame } from '../src/import/official-live.js';
import { persistFinalGameResult } from '../src/game-final-result-v1.js';
import { captureV75BackfillBaseline, acceptV75BackfillBaseline, getV75BackfillReport,
  V75_BACKFILL_REPORT_METRICS, V75_BACKFILL_REPORT_VERSION } from '../src/import/v75-backfill-report.js';

const DATE='2099-01-02';
const NOW='2099-01-03T12:00:00Z';
const GAME=`V75_${DATE}_77_5`;
const SOURCE='synthetic-report-source';

function payload() {
  return { id:GAME,status:'results',pools:{V75:{result:{payouts:{
    7:{payout:100000,systems:3},6:{payout:2000,systems:100},5:{payout:null,jackpot:true}
  }}}},races:Array.from({length:7},(_,index) => ({
    id:`${DATE}_77_${index+5}`,date:DATE,number:index+5,distance:2140,startMethod:'auto',sport:'trot',
    status:'results',scheduledStartTime:`${DATE}T15:00:00`,track:{id:77,name:'Synthetic report track',countryCode:'SE'},
    starts:[1,2,3].map(number => ({
      id:`synthetic-start-${index}-${number}`,number,postPosition:number,distance:2140,scratched:number===3,
      horse:{id:770000+index*10+number,name:`Synthetic report horse ${index}-${number}`},
      pools:{V75:{betDistribution:number===1?6000:number===2?4000:0}}
    }))
  })) };
}

async function setup({unlinkedRaces=false}={}) {
  const context=createTestEnv();
  const {env,db}=context;
  const game=payload();
  const job=await startV75Backfill(env,DATE,DATE,{now:NOW});
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES(?,'official_provider',?,'2099-01-03T11:00:00Z','captured_unmapped')`).run(SOURCE,`game:${GAME}`);
  if(unlinkedRaces) {
    db.prepare("INSERT INTO tracks(id,canonical_name,country_code) VALUES('existing-report-track','Synthetic report track','SE')").run();
    db.prepare("INSERT INTO track_external_ids(track_id,source_type,external_id) VALUES('existing-report-track','official','77')").run();
    for(const race of game.races) db.prepare(`INSERT INTO races(id,track_id,race_date,race_number)
      VALUES(?,'existing-report-track',?,?)`).run(race.id,DATE,race.number);
  }
  return {...context,game,job};
}

async function fillOfficial(context) {
  const {env,db,game}=context;
  await normalizeOfficialGame(env,game,{sourceRecordId:SOURCE});
  await persistFinalGameResult(env,game,{sourceRecordId:SOURCE,capturedAt:'2099-01-03T11:00:00Z'});
  for(const entry of db.prepare('SELECT id,start_number FROM race_entries WHERE scratched=0').all()) {
    db.prepare(`INSERT INTO race_results(race_entry_id,placing,result_status,source_record_id)
      VALUES(?,?,'official',?)`).run(entry.id,entry.start_number,SOURCE);
  }
}

async function baseline(context,sourceRecordId=SOURCE) {
  return captureV75BackfillBaseline(context.env,{jobId:context.job.id,sourceRecordId,payload:context.game,now:NOW});
}

test('report distinguishes pre-existing unlinked races, added facts, partial discovery and missing measurements',async()=>{
  const context=await setup({unlinkedRaces:true});
  const {env,db,job,d1Metrics}=context;
  const statementsBefore=d1Metrics.statements;
  await baseline(context);
  assert.ok(d1Metrics.statements-statementsBefore<=8,'baseline uses bounded group reads, not per-entry requests');
  const before=await getV75BackfillReport(env,job.id);
  assert.equal(before.discoveryComplete,false);
  assert.equal(before.baselineCoverageKnown,true);
  assert.deepEqual(before.expected,{rounds:1,races:7,legLinks:7,entries:21,activeResults:14,closingMarket:14,payouts:3});
  assert.deepEqual(before.before,{rounds:0,races:7,legLinks:0,entries:0,activeResults:0,closingMarket:0,payouts:0});
  assert.deepEqual(before.current,before.before);
  assert.ok(Object.values(before.addedDuringRecovery).every(value=>value===0));
  assert.equal(before.xlabs.expectedEntries,14,'scratches are excluded from measurement requirements');
  assert.equal(before.xlabs.expectedRaces,7);

  await fillOfficial(context);
  const entries=db.prepare('SELECT id,race_id,scratched FROM race_entries ORDER BY race_id,start_number').all();
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('synthetic-xlabs-one','xlabs_race_json','synthetic:measurements','2099-01-03T11:00:00Z','normalized_verified_subset'),
      ('synthetic-xlabs-two','xlabs_race_json','synthetic:duplicate-measurements','2099-01-03T11:01:00Z','normalized_verified_subset')`).run();
  for(const [index,entry] of [entries[0],entries[2],entries[0]].entries()) {
    db.prepare(`INSERT INTO xlabs_data(id,race_entry_id,actual_distance_m,quality_status,source_record_id)
      VALUES(?,?,2140,'xlabs-telemetry-v1',?)`).run(`synthetic-measurement-${index}`,entry.id,index===2?'synthetic-xlabs-two':'synthetic-xlabs-one');
  }
  await acceptV75BackfillBaseline(env,job.id,GAME,NOW);
  db.prepare("UPDATE v75_backfill_jobs SET processed_rounds=1,status='completed' WHERE id=?").run(job.id);
  const statementCount=d1Metrics.statements;
  const after=await getV75BackfillReport(env,job.id);
  assert.ok(d1Metrics.statements-statementCount<=3,'one group query covers all entry checks');
  assert.equal(after.discoveryComplete,true);
  assert.deepEqual(after.current,after.expected);
  assert.equal(after.addedDuringRecovery.races,0,'existing races are not newly added by creating game links');
  assert.equal(after.addedDuringRecovery.legLinks,7);
  assert.equal(after.addedDuringRecovery.entries,21);
  assert.ok(Object.values(after.remaining).every(value=>value===0));
  assert.equal(after.xlabs.entriesWithMeasurements,1,'duplicate sources and scratches do not inflate coverage');
  assert.equal(after.xlabs.racesWithMeasurements,1);
  assert.equal(after.xlabs.addedEntriesWithMeasurements,1);
  assert.equal(after.xlabs.entriesWithoutMeasurementsInDb,13);
  assert.equal(after.xlabs.verifiedUnavailableEntries,null,'absence in D1 does not prove provider unavailability');
  assert.equal(after.xlabs.verifiedUnavailableRaces,null);
  assert.equal(after.additionsExclusiveToJob,false);
  assert.equal(after.rawFactsReturned,false);
  assert.equal(after.sourceIdsReturned,false);
  for(const privateValue of [GAME,SOURCE,'synthetic-report-source','Synthetic report horse',entries[0].id]) {
    assert.equal(JSON.stringify(after).includes(privateValue),false);
  }
  assert.equal(JSON.parse(db.prepare('SELECT payouts_json FROM game_round_final_results').get().payouts_json)['5'].payoutSek,null);
});

test('baseline identity and before coverage remain immutable on retries and verified source reuse',async()=>{
  const context=await setup();
  const {env,db,job,game}=context;
  await baseline(context);
  const original=db.prepare('SELECT * FROM v75_backfill_report_rounds').get();
  await fillOfficial(context);
  await baseline(context);
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('synthetic-new-final-source','official_provider',?,'2099-01-03T12:05:00Z','captured_unmapped')`).run(`game:${GAME}`);
  await baseline(context,'synthetic-new-final-source');
  assert.deepEqual(db.prepare('SELECT * FROM v75_backfill_report_rounds').get(),original);
  assert.equal((await getV75BackfillReport(env,job.id)).before.entries,0);
  const changed=structuredClone(game);
  changed.races[0].starts[1].scratched=true;
  await assert.rejects(()=>captureV75BackfillBaseline(env,{jobId:job.id,sourceRecordId:'synthetic-new-final-source',payload:changed,now:NOW}),/report is unavailable/);
  assert.deepEqual(db.prepare('SELECT * FROM v75_backfill_report_rounds').get(),original);
});

test('baseline matches existing canonical entries even before game links and after provider start IDs change',async()=>{
  const context=await setup({unlinkedRaces:true});
  const {env,db,game,job}=context;
  const start=game.races[0].starts[0];
  db.prepare("INSERT INTO horses(id,canonical_name) VALUES('prior-canonical-horse',?)").run(start.horse.name);
  db.prepare("INSERT INTO horse_external_ids(horse_id,source_type,external_id) VALUES('prior-canonical-horse','official',?)").run(String(start.horse.id));
  db.prepare(`INSERT INTO race_entries(id,race_id,horse_id,source_start_id,start_number,scratched)
    VALUES('prior-canonical-entry',?,'prior-canonical-horse','prior-provider-start-id',1,0)`).run(game.races[0].id);
  await baseline(context);
  const first=await getV75BackfillReport(env,job.id);
  assert.equal(first.before.rounds,0);
  assert.equal(first.before.legLinks,0);
  assert.equal(first.before.entries,1);
  await fillOfficial(context);
  const after=await getV75BackfillReport(env,job.id);
  assert.equal(after.current.entries,21);
  assert.equal(after.addedDuringRecovery.entries,20);
  assert.equal(db.prepare("SELECT source_start_id FROM race_entries WHERE id='prior-canonical-entry'").get().source_start_id,'prior-provider-start-id');
});

test('filling an unknown canonical horse identity is enrichment, not newly added entries or result coverage',async()=>{
  const context=await setup();
  const {env,db,game,job}=context;
  const anonymous=structuredClone(game);
  for(const race of anonymous.races) for(const start of race.starts) start.horse.id=0;
  await fillOfficial({...context,game:anonymous});
  const idsBefore=db.prepare('SELECT id FROM race_entries ORDER BY id').all();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries WHERE horse_id IS NULL').get().n,21);
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('synthetic-identified-final','official_provider',?,'2099-01-03T11:05:00Z','captured_unmapped')`).run(`game:${GAME}`);
  await baseline(context,'synthetic-identified-final');
  const before=await getV75BackfillReport(env,job.id);
  assert.equal(before.before.entries,21);
  assert.equal(before.before.activeResults,14);
  assert.equal(before.before.closingMarket,14);
  await normalizeOfficialGame(env,game,{sourceRecordId:'synthetic-identified-final'});
  await persistFinalGameResult(env,game,{sourceRecordId:'synthetic-identified-final',capturedAt:'2099-01-03T11:05:00Z'});
  const after=await getV75BackfillReport(env,job.id);
  assert.deepEqual(db.prepare('SELECT id FROM race_entries ORDER BY id').all(),idsBefore);
  assert.equal(after.current.entries,21);
  assert.equal(after.addedDuringRecovery.entries,0);
  assert.equal(after.addedDuringRecovery.activeResults,0);
  assert.equal(after.addedDuringRecovery.closingMarket,0);
});

test('recovery repairs pre-existing reference results before completion and reports only verified additions',async()=>{
  const context=await setup();
  const {env,db,game,job}=context;
  await fillOfficial(context);
  db.prepare("UPDATE race_results SET result_status='reference',source_record_id=NULL").run();
  assert.equal((await v75RoundRecoveryCoverage(env,GAME,SOURCE)).resultsComplete,false);
  const requested=[];
  const fetchImpl=async rawUrl=>{
    const url=new URL(rawUrl);
    requested.push(url.pathname);
    const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
    if(url.pathname.includes('/calendar/day/')) return json({
      date:DATE,tracks:[{id:77,countryCode:'SE',sport:'trot',races:game.races.map(race=>({id:race.id}))}],
      games:{V75:[{id:GAME,races:game.races.map(race=>race.id)}]}
    });
    if(url.pathname.includes('/games/')) return json(game);
    if(url.pathname.includes('/races/')) {
      const race=structuredClone(game.races.find(item=>url.pathname.endsWith(item.id)));
      for(const start of race.starts) if(!start.scratched) start.result={place:start.number,finishOrder:start.number,kmTime:{minutes:1,seconds:12,tenths:3},prizeMoney:1000};
      return json(race);
    }
    if(url.host==='kmtid.atgx.se') return new Response('synthetic telemetry absence',{status:404});
    assert.fail('unexpected synthetic recovery request');
  };
  let state;
  for(let index=0;index<100;index++) {
    state=await stepV75Backfill(env,job.id,{now:NOW,fetchImpl});
    assert.ok(!['failed','waiting','busy'].includes(state.status),`${state.phase}: ${state.status}: ${state.last_error}`);
    if(state.done) break;
  }
  assert.equal(state.done,true);
  assert.equal(requested.filter(path=>path.includes('/races/')).length,7);
  const report=await getV75BackfillReport(env,job.id);
  assert.equal(report.before.entries,21);
  assert.equal(report.before.activeResults,0);
  assert.equal(report.current.activeResults,14);
  assert.equal(report.addedDuringRecovery.entries,0);
  assert.equal(report.addedDuringRecovery.activeResults,14);
  assert.equal(report.remaining.activeResults,0);
  assert.equal(report.discoveryComplete,true);
});

test('only official finalized market/payout facts count and net losses remain visible',async()=>{
  const context=await setup();
  const {env,db,job}=context;
  await fillOfficial(context);
  await baseline(context);
  const before=await getV75BackfillReport(env,job.id);
  assert.deepEqual(before.before,before.expected);
  db.prepare('DELETE FROM betting_snapshots WHERE leg_number=1').run();
  db.prepare("UPDATE game_round_final_results SET payouts_json=json_remove(payouts_json,'$.6')").run();
  db.prepare("UPDATE race_results SET result_status='reference' WHERE placing=2").run();
  const after=await getV75BackfillReport(env,job.id);
  assert.equal(after.current.closingMarket,12);
  assert.equal(after.remaining.closingMarket,2);
  assert.equal(after.addedDuringRecovery.closingMarket,-2);
  assert.equal(after.current.payouts,2);
  assert.equal(after.remaining.payouts,1);
  assert.equal(after.current.activeResults,7);
  db.prepare("UPDATE game_round_final_results SET payouts_json=json_set(payouts_json,'$.5.jackpot',1)").run();
  assert.equal((await getV75BackfillReport(env,job.id)).current.payouts,1,'numeric flags do not replace an explicit true jackpot fact');
  db.prepare("UPDATE source_records SET quality_status='captured_unmapped' WHERE id=?").run(SOURCE);
  const unverified=await getV75BackfillReport(env,job.id);
  assert.equal(unverified.current.closingMarket,0);
  assert.equal(unverified.current.payouts,0);
  assert.equal(unverified.current.activeResults,0);
});

test('measurement metadata without an actual measured value is not available telemetry',async()=>{
  const context=await setup();
  const {env,db,job}=context;
  await baseline(context);
  await fillOfficial(context);
  const entry=db.prepare('SELECT id FROM race_entries WHERE scratched=0 LIMIT 1').get();
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('synthetic-empty-measurement-source','xlabs_race_json','synthetic:empty-measurement',?,'normalized_verified_subset')`).run(NOW);
  db.prepare(`INSERT INTO xlabs_data(id,race_entry_id,quality_status,source_record_id)
    VALUES('synthetic-empty-measurement',?,'xlabs-telemetry-v1','synthetic-empty-measurement-source')`).run(entry.id);
  const report=await getV75BackfillReport(env,job.id);
  assert.equal(report.xlabs.entriesWithMeasurements,0);
  assert.equal(report.xlabs.racesWithMeasurements,0);
  assert.equal(report.xlabs.entriesWithoutMeasurementsInDb,14);
});

test('old progressed jobs never receive fabricated original baselines or zero missing totals',async()=>{
  const {env,db}=createTestEnv();
  db.prepare(`INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,status,processed_rounds)
    VALUES('synthetic-legacy-job',?,?,?,'completed',2)`).run(DATE,DATE,DATE);
  const report=await getV75BackfillReport(env,'synthetic-legacy-job');
  assert.equal(report.discoveryComplete,true);
  assert.equal(report.baselineCoverageKnown,false);
  assert.equal(report.baselineCount,0);
  assert.equal(report.processedWithoutBaseline,2);
  for(const group of ['expected','before','current','addedDuringRecovery','remaining']) {
    assert.deepEqual(report[group],Object.fromEntries(V75_BACKFILL_REPORT_METRICS.map(field=>[field,null])));
  }
  assert.equal(report.xlabs.entriesWithMeasurements,null);

  const context=await setup();
  await baseline(context);
  context.db.prepare('UPDATE v75_backfill_jobs SET processed_rounds=1 WHERE id=?').run(context.job.id);
  const partial=await getV75BackfillReport(context.env,context.job.id);
  assert.equal(partial.processedWithoutBaseline,1,'an unaccepted current baseline cannot hide a prior missing baseline');
  assert.equal(partial.baselineCoverageKnown,false);
});

test('new empty and partial jobs identify discovery state without inventing unpublished rounds',async()=>{
  const {env,job,db}=await setup();
  const partial=await getV75BackfillReport(env,job.id);
  assert.equal(partial.version,V75_BACKFILL_REPORT_VERSION);
  assert.equal(partial.discoveryComplete,false);
  assert.equal(partial.baselineCount,0);
  assert.equal(partial.expected.rounds,0,'known inventory is empty while discovery remains incomplete');
  db.prepare("UPDATE v75_backfill_jobs SET status='completed',processed_dates=1 WHERE id=?").run(job.id);
  const complete=await getV75BackfillReport(env,job.id);
  assert.equal(complete.discoveryComplete,true);
  assert.equal(complete.baselineCoverageKnown,true);
  assert.equal(complete.remaining.rounds,0);
});

test('report count bounds reject excess manifests instead of silently truncating totals',async()=>{
  const context=await setup();
  await baseline(context);
  const {env,db,job}=context;
  const row=db.prepare('SELECT * FROM v75_backfill_report_rounds').get();
  const insert=db.prepare(`INSERT INTO v75_backfill_report_rounds
    (job_id,game_round_id,source_record_id,baseline_at,baseline_known,manifest_json,before_json)
    VALUES(?,?,?,?,1,?,?)`);
  for(let index=0;index<500;index++) insert.run(job.id,`synthetic-cap-${index}`,SOURCE,NOW,row.manifest_json,row.before_json);
  await assert.rejects(()=>getV75BackfillReport(env,job.id),/report is unavailable/);
});

test('report query plans use entry indexes for market and X-Labs probes',async()=>{
  const context=await setup();
  await baseline(context);
  const {env,db,job}=context;
  const prepare=env.DB.prepare.bind(env.DB);
  let observed;
  env.DB.prepare=sql=>{
    const statement=prepare(sql);
    if(sql.includes('WITH wanted_rounds')) observed={sql,statement};
    return statement;
  };
  await getV75BackfillReport(env,job.id);
  assert.ok(observed);
  const plan=db.prepare('EXPLAIN QUERY PLAN '+observed.sql).all(...observed.statement.args).map(row=>row.detail).join('\n');
  assert.match(plan,/SEARCH bs USING INDEX idx_betting_snapshots_entry_time/);
  assert.match(plan,/SEARCH xd USING INDEX idx_xlabs_entry/);
  assert.doesNotMatch(plan,/SCAN (?:bs|xd|sr|xs|rs)\b/);
});
