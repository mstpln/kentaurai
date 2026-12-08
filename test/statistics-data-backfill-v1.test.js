import test from 'node:test';
import assert from 'node:assert/strict';

import { createPreMarketAnalysisPackV3 } from '../src/analysis-pack-v3.js';
import { recordExternalAnalysisExport } from '../src/external-analysis-flow-v1.js';
import {
  auditStatisticsRound,
  ensureStatisticsDataBackfillQueue,
  getStatisticsDataBackfillStatus,
  runNextStatisticsDataBackfill
} from '../src/statistics-data-backfill-v1.js';
import { getGameStatistics } from '../src/routes/game-statistics.js';
import { getGameHistoryDetail } from '../src/routes/games.js';
import { createTestEnv } from './helpers/d1.js';

function seedRound(db) {
  db.prepare("INSERT INTO game_rounds (id,game_type,round_date,scheduled_start_at,bet_stop_at,status) VALUES ('stats_round','V86','2099-01-02','2099-01-02T12:10:00Z','2099-01-02T12:00:00.000Z','results')").run();
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('stats_official','official_provider','game:stats_round','2099-01-02T11:00:00Z','normalized_verified_subset')").run();

  for (let leg=1;leg<=8;leg+=1) {
    const track='stats_track_'+leg;
    const race='stats_race_'+leg;
    const horse='stats_horse_'+leg;
    const entry='stats_entry_'+leg;
    db.prepare("INSERT INTO tracks (id,canonical_name,country_code) VALUES (?,?,'SE')").run(track,'Track '+leg);
    db.prepare("INSERT INTO track_external_ids (track_id,source_type,external_id) VALUES (?,'official',?)").run(track,String(100+leg));
    db.prepare("INSERT INTO horses (id,canonical_name) VALUES (?,?)").run(horse,'Horse '+leg);
    db.prepare("INSERT INTO horse_external_ids (horse_id,source_type,external_id) VALUES (?,'official',?)").run(horse,String(200+leg));
    db.prepare("INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,status) VALUES (?,?,'2099-01-02',?,?,2140,'auto','upcoming')")
      .run(race,track,leg,`2099-01-02T12:${String(9+leg).padStart(2,'0')}:00Z`);
    db.prepare("INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES ('stats_round',?,?)").run(leg,race);
    db.prepare("INSERT INTO race_entries (id,race_id,horse_id,start_number,actual_lane,start_tier,handicap_m,actual_start_distance_m,scratched) VALUES (?,?,?, ?,?,1,0,2140,0)")
      .run(entry,race,horse,leg,leg);
    const raceFields=JSON.stringify({
      date:'2099-01-02',raceNumber:leg,distanceM:2140,startMethod:'auto',
      scheduledStartAt:`2099-01-02T12:${String(9+leg).padStart(2,'0')}:00Z`,
      trackExternalId:String(100+leg),status:'upcoming'
    });
    const entryFields=JSON.stringify({
      startNumber:leg,postPosition:leg,startTier:1,handicapM:0,actualStartDistanceM:2140,
      scratched:false,scratchSemanticsVerified:true,horseExternalId:String(200+leg)
    });
    db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race', ?, 'stats_official','2099-01-02T11:00:00Z',?,'normalized_verified_subset')")
      .run('stats_obs_race_'+leg,race,raceFields);
    db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race_entry', ?, 'stats_official','2099-01-02T11:00:00Z',?,'normalized_verified_subset')")
      .run('stats_obs_entry_'+leg,entry,entryFields);
  }
}

async function seedRecordedSystem(env,db) {
  const pack=await createPreMarketAnalysisPackV3(env,'stats_round',{asOf:'2099-01-02T11:30:00Z'});
  await recordExternalAnalysisExport(env,{
    stage:'step1',
    roundId:'stats_round',
    artifactId:pack.packId,
    artifactFingerprint:pack.factsFingerprint,
    asOf:pack.manifest.as_of,
    generatedAt:'2099-01-02T11:35:00.000Z',
    artifact:{pack_id:pack.packId,facts_fingerprint:pack.factsFingerprint}
  });
  db.prepare("INSERT INTO model_versions (id,created_at,feature_version) VALUES ('stats_model','2099-01-02T11:40:00.000Z','synthetic')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,model_version_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('stats_system','stats_round','stats_model','main',200,8,0.25,3,'2099-01-02T11:40:00.000Z',?)")
    .run(JSON.stringify({step1_pack_id:pack.packId,step1_facts_fingerprint:pack.factsFingerprint}));
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('stats_system',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }
  db.prepare(`INSERT INTO analysis_external_runs
    (id,game_round_id,model_version_id,main_system_id,contract_version,flow_version,prompt_version,provider,model,
     step1_pack_id,step1_pack_as_of,step1_generated_at,step1_facts_fingerprint,step2_market_fingerprint,
     step2_market_cutoff,step2_generated_at,analysis_blindness,import_timing,learning_eligibility,payload_digest,created_at)
    VALUES ('stats_run','stats_round','stats_model','stats_system','kentaurai-external-analysis-run-v1','external-analysis-v1',
      'synthetic','openai','synthetic',?,?,?,?, 'market-fp','2099-01-02T12:00:00.000Z','2099-01-02T11:50:00.000Z',
      'declared_unsealed','pre_race','eligible_by_timing','digest','2099-01-02T11:40:00.000Z')`)
    .run(pack.packId,pack.manifest.as_of,'2099-01-02T11:35:00.000Z',pack.factsFingerprint);
  return pack;
}

test('statistics backfill replays and freezes Form only when Step 1 fingerprint matches exactly',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  const pack=await seedRecordedSystem(env,db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots").get().n,0);

  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.metrics.form,'complete');
  const snapshots=db.prepare("SELECT step1_pack_id,as_of,used_starts FROM analysis_entry_form_snapshots ORDER BY leg_number").all();
  assert.equal(snapshots.length,8);
  assert.ok(snapshots.every(row=>row.step1_pack_id===pack.packId));
  assert.ok(snapshots.every(row=>row.as_of===pack.manifest.as_of));
  assert.ok(snapshots.every(row=>row.used_starts===0));

  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.status.form,'complete');
  assert.equal(audit.counts.formSnapshots,8);
});

test('statistics backfill fails closed on Step 1 fingerprint mismatch',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint='sha256:wrong' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET artifact_fingerprint='sha256:wrong' WHERE game_round_id='stats_round' AND stage='step1'").run();

  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.status,'manual_review');
  assert.equal(result.metrics.form,'manual_review');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots").get().n,0);
});

test('statistics backfill status reports coverage without inventing unavailable analysis facts',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  const status=await getStatisticsDataBackfillStatus(env);
  assert.equal(status.coverage.rounds,1);
  assert.equal(status.coverage.form,1);
  assert.equal(status.coverage.kaiRank,0);
  assert.equal(status.coverage.abcd,0);
  assert.equal(status.coverage.spikes,1);
});


test('statistics backfill status is read-only before queue creation',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM statistics_data_backfill_rounds').get().n,0);
  const status=await getStatisticsDataBackfillStatus(env);
  assert.equal(status.coverage.rounds,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM statistics_data_backfill_rounds').get().n,0);
});

test('explicit statistics backfill refuses a round that is not yet historically eligible even with a stale queue row',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await ensureStatisticsDataBackfillQueue(env,'2100-01-01T00:00:00Z');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM statistics_data_backfill_rounds WHERE game_round_id='stats_round'").get().n,1);
  await assert.rejects(
    () => runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2099-01-02T11:45:00Z'}),
    /not eligible for historical statistics backfill/
  );
  assert.equal(db.prepare('SELECT COUNT(*) n FROM analysis_entry_form_snapshots').get().n,0);
});


test('transient closing-market repair failure stays pending and does not falsely mark Form for manual review',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE source_records SET raw_object_key='raw/official_provider/transient.json' WHERE id='stats_official'").run();
  env.RAW_BUCKET.get=async()=>{ throw new Error('temporary R2 outage'); };
  db.prepare(`INSERT INTO game_round_final_results
    (game_round_id,game_type,source_record_id,captured_at,status,turnover_raw,turnover_sek,
     system_count,payouts_json,highest_payout_level,highest_payout_raw,highest_payout_sek)
    VALUES ('stats_round','V86','stats_official','2099-01-02T22:00:00Z','results',
      100000,1000,100,'{"8":{"payoutRaw":2500000,"payoutSek":25000,"systems":1,"jackpot":false}}',8,2500000,25000)`).run();

  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.status,'pending');
  assert.equal(result.metrics.finalMarket,'pending');
  assert.equal(result.metrics.form,'complete');
  assert.match(result.reason,/closing_market_repair/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots").get().n,8);
  const state=db.prepare("SELECT status,final_market_status,form_status FROM statistics_data_backfill_rounds WHERE game_round_id='stats_round'").get();
  assert.equal(state.status,'pending');
  assert.equal(state.final_market_status,'pending');
  assert.equal(state.form_status,'complete');
});


test('legacy registered systems backfill Form from verified pre-race analysis snapshots without inventing Step 1 lineage',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  db.prepare("INSERT INTO model_versions (id,created_at,feature_version) VALUES ('legacy_model','2099-01-02T11:40:00.000Z','analysis-exchange-v1')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,model_version_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('legacy_system','stats_round','legacy_model','main',200,8,0.25,3,'2099-01-02T11:40:00.000Z',?)")
    .run(JSON.stringify({step1_pack_id:'stale-pack',step1_facts_fingerprint:'sha256:stale'}));
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T11:30:00.000Z',1,'2099-01-02T11:40:00.000Z')")
      .run('legacy_analysis_'+leg,'stats_race_'+leg,'legacy_model');
    db.prepare("INSERT INTO ai_horse_predictions (id,ai_race_analysis_id,race_entry_id,win_probability,raw_rank,abcd_group) VALUES (?,?,?,?,1,'A')")
      .run('legacy_prediction_'+leg,'legacy_analysis_'+leg,'stats_entry_'+leg,1);
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('legacy_system',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }

  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.metrics.form,'complete');
  assert.equal(result.formLineageKind,'legacy_analysis_snapshot');
  assert.ok(result.formSnapshotRef);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots WHERE step1_pack_id=?").get(result.formSnapshotRef).n,8);
  // Give the synthetic no-history fixtures a deterministic score so the read-path fallback can be asserted separately.
  db.prepare("UPDATE analysis_entry_form_snapshots SET form_score=65,form_rank=1 WHERE step1_pack_id=?").run(result.formSnapshotRef);

  const state=db.prepare("SELECT form_lineage_kind,form_snapshot_ref,form_as_of_json FROM statistics_data_backfill_rounds WHERE game_round_id='stats_round'").get();
  assert.equal(state.form_lineage_kind,'legacy_analysis_snapshot');
  assert.equal(state.form_snapshot_ref,result.formSnapshotRef);
  assert.equal(Object.keys(JSON.parse(state.form_as_of_json)).length,8);

  // Statistics/history read the same verified backfilled Form set once results exist.
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES (?,1,'official',0,0)")
      .run('stats_entry_'+leg);
  }
  const stats=await getGameStatistics(env,{gameType:'V86'});
  assert.equal(stats.winners.byForm.reduce((sum,row)=>sum+row.starters,0),8);

  const detail=await getGameHistoryDetail(env,'stats_round');
  assert.ok(detail.legs.every(leg=>leg.systems.legacy_system.winnerContext?.formRank===1));
});

test('legacy Form fallback refuses analysis snapshots after the earliest pre-race cutoff',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  db.prepare("INSERT INTO model_versions (id,created_at,feature_version) VALUES ('late_model','2099-01-02T12:30:00.000Z','analysis-exchange-v1')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,model_version_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('late_system','stats_round','late_model','main',200,8,0.25,3,'2099-01-02T12:30:00.000Z','{}')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T12:05:00.000Z',1,'2099-01-02T12:30:00.000Z')")
      .run('late_analysis_'+leg,'stats_race_'+leg,'late_model');
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('late_system',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }
  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.formLineage,null);
  assert.equal(audit.status.form,'unavailable');
});


test('deterministic closing-market archive gaps require manual review instead of endless retry',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare(`INSERT INTO game_round_final_results
    (game_round_id,game_type,source_record_id,captured_at,status,turnover_raw,turnover_sek,
     system_count,payouts_json,highest_payout_level,highest_payout_raw,highest_payout_sek)
    VALUES ('stats_round','V86','stats_official','2099-01-02T22:00:00Z','results',
      100000,1000,100,'{"8":{"payoutRaw":2500000,"payoutSek":25000,"systems":1,"jackpot":false}}',8,2500000,25000)`).run();

  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.status,'manual_review');
  assert.equal(result.metrics.finalMarket,'manual_review');
  assert.equal(result.metrics.form,'complete');
  assert.match(result.reason,/closing_market_manual_review/);
});

test('legacy Form and historical KAI judgments reject analyses created after the registered system',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  db.prepare("INSERT INTO model_versions (id,created_at,feature_version) VALUES ('late_created_model','2099-01-02T11:00:00.000Z','analysis-exchange-v1')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,model_version_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('late_created_system','stats_round','late_created_model','main',200,8,0.25,3,'2099-01-02T11:40:00.000Z','{}')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T11:30:00.000Z',1,'2099-01-02T11:41:00.000Z')")
      .run('late_created_analysis_'+leg,'stats_race_'+leg,'late_created_model');
    db.prepare("INSERT INTO ai_horse_predictions (id,ai_race_analysis_id,race_entry_id,win_probability,raw_rank,abcd_group) VALUES (?,?,?,?,1,'A')")
      .run('late_created_prediction_'+leg,'late_created_analysis_'+leg,'stats_entry_'+leg,1);
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('late_created_system',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }

  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.formLineage,null);
  assert.equal(audit.status.form,'unavailable');
  assert.equal(audit.counts.kaiRank,0);
  assert.equal(audit.counts.abcd,0);
  assert.equal(audit.status.kaiRank,'unavailable');
  assert.equal(audit.status.abcd,'unavailable');
});

test('historical KAI judgments reject snapshots after the round pre-race cutoff',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  db.prepare("INSERT INTO model_versions (id,created_at,feature_version) VALUES ('post_cutoff_model','2099-01-02T11:00:00.000Z','analysis-exchange-v1')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,model_version_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('post_cutoff_system','stats_round','post_cutoff_model','main',200,8,0.25,3,'2099-01-02T12:30:00.000Z','{}')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T12:05:00.000Z',1,'2099-01-02T12:20:00.000Z')")
      .run('post_cutoff_analysis_'+leg,'stats_race_'+leg,'post_cutoff_model');
    db.prepare("INSERT INTO ai_horse_predictions (id,ai_race_analysis_id,race_entry_id,win_probability,raw_rank,abcd_group) VALUES (?,?,?,?,1,'A')")
      .run('post_cutoff_prediction_'+leg,'post_cutoff_analysis_'+leg,'stats_entry_'+leg,1);
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('post_cutoff_system',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }

  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.counts.kaiRank,0);
  assert.equal(audit.counts.abcd,0);
  assert.equal(audit.status.kaiRank,'unavailable');
  assert.equal(audit.status.abcd,'unavailable');
});


function addStatisticsFinalFacts(db,{market=true,payout=true}={}) {
  db.prepare("INSERT OR IGNORE INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('stats_final','official_provider','game:stats_round:final','2099-01-02T22:00:00Z','normalized_verified_subset')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT OR REPLACE INTO race_results (race_entry_id,placing,result_status,gallop,disqualified,source_record_id) VALUES (?,1,'official',0,0,'stats_final')")
      .run('stats_entry_'+leg);
    if(market){
      db.prepare("INSERT OR IGNORE INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES (?,'stats_round',?,?, '2099-01-02T22:00:00Z',12.5,1,'stats_final')")
        .run('stats_final_market_'+leg,leg,'stats_entry_'+leg);
    }
  }
  const payouts=payout ? '{"8":{"payoutRaw":2500000,"payoutSek":25000,"systems":1,"jackpot":false}}' : '{}';
  db.prepare(`INSERT OR REPLACE INTO game_round_final_results
    (game_round_id,game_type,source_record_id,captured_at,status,turnover_raw,turnover_sek,
     system_count,payouts_json,highest_payout_level,highest_payout_raw,highest_payout_sek)
    VALUES ('stats_round','V86','stats_final','2099-01-02T22:00:00Z','results',
      100000,1000,100,?,?,?,?)`)
    .run(payouts,payout?8:null,payout?2500000:null,payout?25000:null);
}

function statisticsBackfillRow(db) {
  return db.prepare("SELECT * FROM statistics_data_backfill_rounds WHERE game_round_id='stats_round'").get();
}

test('Form manual review does not freeze later factual settlement metrics',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint='sha256:wrong' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET artifact_fingerprint='sha256:wrong' WHERE game_round_id='stats_round' AND stage='step1'").run();

  const first=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(first.metrics.form,'manual_review');
  assert.equal(statisticsBackfillRow(db).attempt_count,1);

  addStatisticsFinalFacts(db);
  const refreshed=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  assert.equal(refreshed.metrics.form,'manual_review');
  assert.equal(refreshed.metrics.results,'complete');
  assert.equal(refreshed.metrics.finalMarket,'complete');
  assert.equal(refreshed.metrics.payout,'complete');
  assert.equal(statisticsBackfillRow(db).attempt_count,1,'passive factual refresh must not replay terminal Form');
});

test('unchanged deterministic Form mismatch is not retried on later cron ticks',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint='sha256:wrong' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET artifact_fingerprint='sha256:wrong' WHERE game_round_id='stats_round' AND stage='step1'").run();
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  const attempts=statisticsBackfillRow(db).attempt_count;
  assert.equal((await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:01:00Z'})).status,'idle');
  await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});

test('changed verified Form lineage reopens a terminal metric for safe re-evaluation',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  const pack=await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint='sha256:wrong' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET artifact_fingerprint='sha256:wrong' WHERE game_round_id='stats_round' AND stage='step1'").run();
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint=? WHERE id='stats_run'").run(pack.factsFingerprint);
  db.prepare("UPDATE analysis_external_exports SET artifact_fingerprint=? WHERE game_round_id='stats_round' AND stage='step1'").run(pack.factsFingerprint);
  const recovered=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  assert.equal(recovered.metrics.form,'complete');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots WHERE step1_pack_id=?").get(pack.packId).n,8);
});

test('transient Form errors back off instead of hot-looping and can recover',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  const failed=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    formReplayImpl:async()=>{ throw new Error('temporary database timeout'); }
  });
  assert.equal(failed.workState,'retryable');
  assert.equal(failed.metrics.form,'pending');
  assert.equal(statisticsBackfillRow(db).attempt_count,1);
  assert.equal((await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:01:00Z'})).status,'idle');
  const recovered=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:06:00Z'});
  assert.equal(recovered.metrics.form,'complete');
  assert.equal(statisticsBackfillRow(db).attempt_count,2);
});

test('deterministic unsupported Form replay becomes terminal and stops consuming attempts',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  const failed=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    formReplayImpl:async()=>{ throw new Error('round leg 5 has no active horse entries'); }
  });
  assert.equal(failed.metrics.form,'manual_review');
  assert.equal(statisticsBackfillRow(db).form_terminal_reason,'form_replay_no_active_entries');
  const attempts=statisticsBackfillRow(db).attempt_count;
  await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});

test('waiting for settlement is passive work and later source facts converge automatically',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  const first=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(first.workState,'waiting');
  const attempts=statisticsBackfillRow(db).attempt_count;
  const passive=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  assert.equal(passive.workState,'waiting');
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
  addStatisticsFinalFacts(db);
  const settled=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:32:00Z'});
  assert.equal(settled.metrics.results,'complete');
  assert.equal(settled.metrics.finalMarket,'complete');
  assert.equal(settled.metrics.payout,'complete');
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});

test('payout correction after an unavailable audit is picked up without inventing payout',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  addStatisticsFinalFacts(db,{market:true,payout:false});
  const first=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(first.metrics.payout,'unavailable');
  db.prepare("UPDATE game_round_final_results SET payouts_json=?,highest_payout_level=8,highest_payout_raw=2500000,highest_payout_sek=25000 WHERE game_round_id='stats_round'")
    .run('{"8":{"payoutSek":25000}}');
  const refreshed=await runNextStatisticsDataBackfill(env,{now:'2100-01-02T00:01:00Z'});
  assert.equal(refreshed.metrics.payout,'complete');
});

test('statistics status separates work-state semantics and remains aggregate/sanitized',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  db.prepare("UPDATE statistics_data_backfill_rounds SET next_check_at='2000-01-01T00:00:00Z' WHERE game_round_id='stats_round'").run();
  const status=await getStatisticsDataBackfillStatus(env);
  assert.equal(status.workStates.waiting,1);
  assert.equal(status.actionable,1);
  assert.equal(status.attention.length,1);
  assert.equal(Object.hasOwn(status.attention[0],'game_round_id'),false);
});

test('lease blocks duplicate statistics execution until it expires',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  db.prepare("UPDATE statistics_data_backfill_rounds SET lease_token='other',lease_until='2100-01-01T00:20:00Z',next_check_at='2100-01-01T00:10:00Z' WHERE game_round_id='stats_round'").run();
  const busy=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:11:00Z'});
  assert.equal(busy.status,'busy');
  const after=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:21:00Z'});
  assert.notEqual(after.status,'busy');
});

test('attempt counter records actual replay/repair work but not passive audits',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  const attempts=statisticsBackfillRow(db).attempt_count;
  await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:16:00Z'});
  await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:32:00Z'});
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});


function seedStatisticsPredictions(db,{withAbcd=true}={}) {
  for(let leg=1;leg<=8;leg+=1){
    const analysis='stats_complete_analysis_'+leg;
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T11:30:00.000Z',1,'2099-01-02T11:39:00.000Z')")
      .run(analysis,'stats_race_'+leg,'stats_model');
    db.prepare("INSERT INTO ai_horse_predictions (id,ai_race_analysis_id,race_entry_id,win_probability,raw_rank,abcd_group) VALUES (?,?,?,?,1,?)")
      .run('stats_complete_prediction_'+leg,analysis,'stats_entry_'+leg,1,withAbcd?'A':null);
  }
}

function seedSecondStatisticsRound(db) {
  db.prepare("INSERT INTO game_rounds (id,game_type,round_date,scheduled_start_at,bet_stop_at,status) VALUES ('stats_round_2','V86','2099-01-02','2099-01-02T12:10:00Z','2099-01-02T12:00:00.000Z','results')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES ('stats_round_2',?,?)").run(leg,'stats_race_'+leg);
  }
  db.prepare("INSERT INTO systems (id,game_round_id,system_type,budget_sek,row_count,line_price_sek,spike_count,created_at,metrics_json) VALUES ('stats_system_2','stats_round_2','main',200,8,0.25,3,'2099-01-02T11:40:00.000Z','{}')").run();
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO system_selections (system_id,leg_number,race_entry_id,is_spike) VALUES ('stats_system_2',?,?,?)")
      .run(leg,'stats_entry_'+leg,leg<=3?1:0);
  }
}

test('complete_with_gaps ABCD unavailability is stable and does not retry every minute',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  seedStatisticsPredictions(db,{withAbcd:false});
  addStatisticsFinalFacts(db);
  const first=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(first.status,'complete_with_gaps');
  assert.equal(first.metrics.kaiRank,'complete');
  assert.equal(first.metrics.abcd,'unavailable');
  const attempts=statisticsBackfillRow(db).attempt_count;
  assert.equal((await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:01:00Z'})).status,'idle');
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});

test('one terminally bad round does not starve a later actionable round',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  seedSecondStatisticsRound(db);
  const bad=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    formReplayImpl:async()=>{ throw new Error('round leg 5 has no active horse entries'); }
  });
  assert.equal(bad.metrics.form,'manual_review');
  const next=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:01:00Z'});
  assert.equal(next.roundId,'stats_round_2');
});

test('partial Form snapshots are completed idempotently from the same verified lineage',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  const pack=await seedRecordedSystem(env,db);
  for(let leg=1;leg<=4;leg+=1){
    db.prepare(`INSERT INTO analysis_entry_form_snapshots
      (id,game_round_id,step1_pack_id,leg_number,race_entry_id,as_of,form_version,form_score,used_starts,form_rank)
      VALUES (?,?,?,?,?,'2099-01-02T11:30:00.000Z','synthetic',NULL,0,NULL)`)
      .run('stats_partial_form_'+leg,'stats_round',pack.packId,leg,'stats_entry_'+leg);
  }
  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.metrics.form,'complete');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM analysis_entry_form_snapshots WHERE game_round_id='stats_round' AND step1_pack_id=?").get(pack.packId).n,8);
});

test('pre-v2 unfingerprinted Form manual-review state keeps its terminal decision while factual metrics refresh',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    formReplayImpl:async()=>{ throw new Error('round leg 5 has no active horse entries'); }
  });
  db.prepare(`UPDATE statistics_data_backfill_rounds
    SET form_input_fingerprint=NULL,form_terminal_fingerprint=NULL,form_terminal_reason=NULL,
        form_status='manual_review',status='manual_review',last_error='form_replay: round leg # has no active horse entries',
        last_error_class='form_replay_other',next_check_at='2100-01-01T00:01:00Z'
    WHERE game_round_id='stats_round'`).run();
  addStatisticsFinalFacts(db);
  const recovered=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:02:00Z'});
  assert.equal(recovered.metrics.form,'manual_review');
  assert.equal(recovered.metrics.results,'complete');
  assert.equal(recovered.metrics.finalMarket,'complete');
  assert.equal(recovered.metrics.payout,'complete');
  assert.equal(statisticsBackfillRow(db).form_terminal_reason,'form_replay_no_active_entries');
});


test('Step 1 Form lineage after the round pre-race cutoff is rejected fail-closed',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_pack_as_of='2099-01-02T12:05:00.000Z',step1_generated_at='2099-01-02T12:06:00.000Z' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET as_of='2099-01-02T12:05:00.000Z',generated_at='2099-01-02T12:06:00.000Z' WHERE game_round_id='stats_round' AND stage='step1'").run();
  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.formLineage,null);
  assert.equal(audit.formLineageIssue,'step1_lineage_timing_invalid');
  assert.equal(audit.status.form,'manual_review');
});

test('Step 1 Form lineage generated after the registered system is rejected fail-closed',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("UPDATE analysis_external_runs SET step1_generated_at='2099-01-02T11:41:00.000Z' WHERE id='stats_run'").run();
  db.prepare("UPDATE analysis_external_exports SET generated_at='2099-01-02T11:41:00.000Z' WHERE game_round_id='stats_round' AND stage='step1'").run();
  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.formLineage,null);
  assert.equal(audit.formLineageIssue,'step1_lineage_timing_invalid');
  assert.equal(audit.status.form,'manual_review');
});

test('statistics source audit fails closed if an eligible round later loses its eight-leg shape',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  await ensureStatisticsDataBackfillQueue(env,'2100-01-01T00:00:00Z');
  db.prepare("DELETE FROM game_legs WHERE game_round_id='stats_round' AND leg_number=8").run();
  await assert.rejects(()=>auditStatisticsRound(env,'stats_round'),/exactly the required game legs/);
  const failed=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:01:00Z'});
  assert.equal(failed.status,'manual_review');
  assert.equal(failed.reason,'audit: audit_ineligible_or_invalid');
});


test('known transient Form failures stay retryable beyond the generic retry cap and can still recover',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  const failing=async()=>{ throw new Error('temporary database timeout'); };
  for(const at of ['2100-01-01T00:00:00Z','2100-01-01T00:06:00Z','2100-01-01T00:17:00Z','2100-01-01T00:38:00Z','2100-01-01T01:19:00Z']){
    const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:at,formReplayImpl:failing});
    assert.equal(result.workState,'retryable');
    assert.equal(result.metrics.form,'pending');
  }
  assert.equal(statisticsBackfillRow(db).form_retry_count,5);
  const recovered=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T02:40:00Z'});
  assert.equal(recovered.metrics.form,'complete');
});

test('unchanged generic Form calculation failure becomes terminal after bounded retries',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  const failing=async()=>{ throw new Error('unexpected deterministic calculation failure'); };
  const times=['2100-01-01T00:00:00Z','2100-01-01T00:06:00Z','2100-01-01T00:17:00Z','2100-01-01T00:38:00Z'];
  let result=null;
  for(const at of times) result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:at,formReplayImpl:failing});
  assert.equal(result.metrics.form,'manual_review');
  assert.equal(statisticsBackfillRow(db).form_terminal_reason,'form_replay_retry_exhausted');
  const attempts=statisticsBackfillRow(db).attempt_count;
  await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:39:00Z',formReplayImpl:failing});
  assert.equal(statisticsBackfillRow(db).attempt_count,attempts);
});

test('race-entry identity change reopens a terminal closing-market repair for the same final source',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  addStatisticsFinalFacts(db,{market:false,payout:true});
  const first=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    closingMarketRepairImpl:async()=>{ throw new Error('closing_market_manual_review: deterministic identity gap'); }
  });
  assert.equal(first.metrics.finalMarket,'manual_review');

  db.prepare("UPDATE race_entries SET updated_at='2100-01-01T12:00:00Z' WHERE id='stats_entry_1'").run();
  let repairs=0;
  const source='stats_final';
  const repair=async()=>{
    repairs+=1;
    for(let leg=1;leg<=8;leg+=1){
      db.prepare("INSERT OR IGNORE INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES (?,'stats_round',?,?, '2099-01-02T22:00:00Z',12.5,1,?)")
        .run('stats_identity_market_'+leg,leg,'stats_entry_'+leg,source);
    }
  };
  const recovered=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-02T00:01:00Z',closingMarketRepairImpl:repair});
  assert.equal(repairs,1);
  assert.equal(recovered.metrics.finalMarket,'complete');
});


test('closing-market repair is not repeated after canonical coverage becomes complete',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  addStatisticsFinalFacts(db,{market:false,payout:true});
  let repairs=0;
  const repair=async()=>{
    repairs+=1;
    for(let leg=1;leg<=8;leg+=1){
      db.prepare("INSERT OR IGNORE INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES (?,'stats_round',?,?, '2099-01-02T22:00:00Z',12.5,1,'stats_final')")
        .run('stats_idempotent_market_'+leg,leg,'stats_entry_'+leg);
    }
  };
  const first=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z',closingMarketRepairImpl:repair});
  assert.equal(first.metrics.finalMarket,'complete');
  assert.equal(repairs,1);
  const second=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:01:00Z',closingMarketRepairImpl:repair});
  assert.equal(second.metrics.finalMarket,'complete');
  assert.equal(repairs,1);
});

test('malformed historical system is surfaced for review without rewriting selections',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("DELETE FROM system_selections WHERE system_id='stats_system' AND leg_number=8").run();
  const before=db.prepare("SELECT COUNT(*) n FROM system_selections WHERE system_id='stats_system'").get().n;
  const result=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(result.status,'manual_review');
  assert.equal(result.metrics.spikes,'unavailable');
  assert.match(result.reason,/malformed_registered_system/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM system_selections WHERE system_id='stats_system'").get().n,before);
});

test('ambiguous duplicate factual winners fail closed instead of being counted as complete results',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  db.prepare("INSERT INTO horses (id,canonical_name) VALUES ('stats_duplicate_horse','Duplicate Winner')").run();
  db.prepare("INSERT INTO race_entries (id,race_id,horse_id,start_number,actual_lane,start_tier,handicap_m,actual_start_distance_m,scratched) VALUES ('stats_duplicate_entry','stats_race_1','stats_duplicate_horse',9,9,1,0,2140,0)").run();
  db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES ('stats_entry_1',1,'official',0,0)").run();
  db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status,gallop,disqualified) VALUES ('stats_duplicate_entry',1,'official',0,0)").run();
  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.status.results,'unavailable');
  assert.equal(audit.counts.ambiguousWinnerLegs,1);
  assert.ok(audit.integrityReasons.includes('ambiguous_factual_winners'));
});

test('due waiting work is selected before low-priority terminal maintenance',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  addStatisticsFinalFacts(db);
  const terminal=await runNextStatisticsDataBackfill(env,{roundId:'stats_round',now:'2100-01-01T00:00:00Z'});
  assert.equal(terminal.status,'complete_with_gaps');
  db.prepare("UPDATE statistics_data_backfill_rounds SET next_check_at='2100-01-01T00:01:00Z' WHERE game_round_id='stats_round'").run();

  seedSecondStatisticsRound(db);
  await ensureStatisticsDataBackfillQueue(env,'2100-01-01T00:02:00Z');
  const next=await runNextStatisticsDataBackfill(env,{now:'2100-01-01T00:03:00Z'});
  assert.equal(next.roundId,'stats_round_2');
});


test('invalid Step 1 lineage never falls back to unrelated legacy analysis snapshots',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  for(let leg=1;leg<=8;leg+=1){
    db.prepare("INSERT INTO ai_race_analyses (id,race_id,model_version_id,data_snapshot_at,market_blind,created_at) VALUES (?,?,?,'2099-01-02T11:20:00.000Z',1,'2099-01-02T11:30:00.000Z')")
      .run('invalid_step1_legacy_analysis_'+leg,'stats_race_'+leg,'stats_model');
  }
  db.prepare("UPDATE analysis_external_runs SET step1_facts_fingerprint='sha256:wrong' WHERE id='stats_run'").run();
  const audit=await auditStatisticsRound(env,'stats_round');
  assert.equal(audit.lineage.audited,false);
  assert.equal(audit.formLineage,null);
  assert.equal(audit.formLineageIssue,'step1_lineage_provenance_unverified');
  assert.equal(audit.status.form,'manual_review');
});

test('partial closing-market progress changes the input fingerprint and reopens terminal repair',async()=>{
  const {env,db}=createTestEnv();
  seedRound(db);
  await seedRecordedSystem(env,db);
  addStatisticsFinalFacts(db,{market:false,payout:true});
  const first=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-01T00:00:00Z',
    closingMarketRepairImpl:async()=>{ throw new Error('closing_market_manual_review: deterministic identity gap'); }
  });
  assert.equal(first.metrics.finalMarket,'manual_review');

  db.prepare("INSERT INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES ('stats_partial_market','stats_round',1,'stats_entry_1','2099-01-02T22:00:00Z',12.5,1,'stats_final')").run();
  let repairs=0;
  const recovered=await runNextStatisticsDataBackfill(env,{
    roundId:'stats_round',now:'2100-01-02T00:01:00Z',
    closingMarketRepairImpl:async()=>{
      repairs+=1;
      for(let leg=2;leg<=8;leg+=1){
        db.prepare("INSERT OR IGNORE INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES (?,'stats_round',?,?, '2099-01-02T22:00:00Z',12.5,1,'stats_final')")
          .run('stats_partial_market_'+leg,leg,'stats_entry_'+leg);
      }
    }
  });
  assert.equal(repairs,1);
  assert.equal(recovered.metrics.finalMarket,'complete');
});
