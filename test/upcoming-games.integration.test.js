import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { archiveRawPayload } from '../src/raw.js';
import { diagnoseHorseCards, readIndexedCurrentGameHorseFacts, summarizeHorseCardReports } from '../src/horse-card-verification.js';
import { normalizeCapturedOfficialGameSequential } from '../src/import/official-live-sequential.js';
import { getCalendarYearDetailForm } from '../src/entity-detail-calendar-statistics.js';
import {
  distanceGroupForMeters,
  getUpcomingEntryFacts,
  getUpcomingGameLeg,
  getUpcomingLegHorseForms,
  listUpcomingGames
} from '../src/routes/upcoming-games.js';

function seedUpcoming(db) {
  db.prepare("INSERT INTO tracks (id,canonical_name,country_code) VALUES ('track_a','Synthetic Park','SE')").run();
  db.prepare("INSERT INTO drivers (id,canonical_name) VALUES ('driver_1','Synthetic Driver')").run();
  db.prepare("INSERT INTO trainers (id,canonical_name) VALUES ('trainer_1','Synthetic Trainer')").run();
  db.prepare("INSERT INTO horses (id,canonical_name,sex) VALUES ('horse_1','Synthetic Horse','gelding')").run();
  db.prepare("INSERT INTO game_rounds (id,game_type,round_date,primary_track_id,scheduled_start_at,bet_stop_at,status) VALUES ('round_up','V86','2099-09-20','track_a','2099-09-20T16:20:00Z','2099-09-20T16:10:00Z','upcoming')").run();

  for (let leg=1; leg<=8; leg+=1) {
    db.prepare("INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,first_prize_sek,status) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(`race_${leg}`,'track_a','2099-09-20',leg,`2099-09-20T${String(15+leg).padStart(2,'0')}:00:00Z`,2140,'auto',80000,'upcoming');
    db.prepare("INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES (?,?,?)").run('round_up',leg,`race_${leg}`);
    const horseId=leg===1?'horse_1':`horse_${leg}`;
    if (leg!==1) db.prepare("INSERT INTO horses (id,canonical_name) VALUES (?,?)").run(horseId,`Horse ${leg}`);
    db.prepare("INSERT INTO race_entries (id,race_id,horse_id,driver_id,trainer_id,start_number,actual_lane,scratched) VALUES (?,?,?,?,?,?,?,0)")
      .run(`entry_${leg}`,`race_${leg}`,horseId,leg===1?'driver_1':null,leg===1?'trainer_1':null,leg,leg);
  }

  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('src_current','official_provider','r1','2099-09-19T09:05:00Z','normalized_verified_subset')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status) VALUES ('src_current','complete')").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('obs_current','race','race_1','src_current','2099-09-19T09:05:00Z','{}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES ('bet_1','round_up',1,'entry_1','2099-09-19T08:50:00Z',21,1,'src_current')").run();
  db.prepare("INSERT INTO systems (id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at) VALUES ('system_up','round_up','main',200,100,3,'2099-09-19T09:00:00Z')").run();

  const history=[
    ['hist_auto_high','2099-06-01','auto',2140,120000,1,1,0,'1.12,8','1.06,8'],
    ['hist_auto_weekday','2099-05-01','auto',2100,30000,4,2,1,'1.13,4','1.07,2'],
    ['hist_volt_fast','2099-04-01','volt',2140,30000,6,1,0,'1.11,0','1.06,3']
  ];
  for (const [id,date,method,distance,prize,lane,placing,gallop,first200,last400] of history) {
    db.prepare("INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,first_prize_sek,status) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id,'track_a',date,1,`${date}T12:00:00Z`,distance,method,prize,'finished');
    db.prepare("INSERT INTO race_entries (id,race_id,horse_id,driver_id,trainer_id,start_number,actual_lane,scratched) VALUES (?,?,?,?,?,?,?,0)")
      .run(`${id}_entry`,id,'horse_1','driver_1','trainer_1',1,lane);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,gallop,disqualified,result_status) VALUES (?,?,?,?,?)")
      .run(`${id}_entry`,placing,gallop,0,'final');
    const src=`src_${id}`;
    db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES (?,?,?,?,?)")
      .run(src,'xlabs_race_json',id,`${date}T13:00:00Z`,'normalized');
    db.prepare("INSERT INTO xlabs_data (id,race_entry_id,first_200_time,last_400_time,quality_status,source_record_id) VALUES (?,?,?,?,?,?)")
      .run(`xlabs_${id}`,`${id}_entry`,first200,last400,'xlabs-telemetry-v1',src);
  }
}

test('first-prize and actual-payout medians resist a derby outlier and preserve independent sample coverage', async()=>{
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES ('life_median','horse_1','2099-09-19T09:05:00Z','life',20,'src_current')").run();
  db.prepare("UPDATE races SET first_prize_sek=2000000 WHERE id='hist_auto_high'").run();
  db.prepare("UPDATE race_results SET prize_sek=2000000 WHERE race_entry_id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_results SET prize_sek=25000 WHERE race_entry_id='hist_auto_weekday_entry'").run();
  db.prepare("UPDATE race_results SET prize_sek=30000 WHERE race_entry_id='hist_volt_fast_entry'").run();
  db.prepare("INSERT INTO races(id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,first_prize_sek,status) VALUES('hist_extra','track_a','2099-03-01',6,'2099-03-01T12:00:00Z',2140,'auto',30000,'finished')").run();
  db.prepare("INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES('hist_extra_entry','hist_extra','horse_1',6,0)").run();
  db.prepare("INSERT INTO race_results(race_entry_id,placing,prize_sek,result_status) VALUES('hist_extra_entry',5,0,'official')").run();
  let card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.medianFirstPrizeSek,30000,'a 2m SEK first prize does not distort the middle two 30000 prizes');
  assert.equal(card.medianEarningsPerStartSek,27500,'median of 0,25000,30000,2000000');
  assert.deepEqual(card.firstPrizeCoverage,{knownStarts:4,careerStarts:20,complete:false});
  assert.deepEqual(card.earningsCoverage,{knownStarts:4,careerStarts:20,complete:false});

  db.prepare("UPDATE race_results SET prize_sek=NULL WHERE race_entry_id='hist_extra_entry'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.medianEarningsPerStartSek,30000,'missing payout is excluded rather than counted as zero');
  assert.deepEqual(card.earningsCoverage,{knownStarts:3,careerStarts:20,complete:false});

  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.medianFirstPrizeSek,30000,'pending million-krona result must not influence the median');
  assert.equal(card.medianEarningsPerStartSek,27500,'two known payouts use the arithmetic midpoint');
  assert.deepEqual(card.earningsCoverage,{knownStarts:2,careerStarts:20,complete:false});

  db.prepare("UPDATE race_results SET prize_sek=NULL WHERE race_entry_id IN ('hist_auto_weekday_entry','hist_volt_fast_entry')").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.medianEarningsPerStartSek,null);
  assert.deepEqual(card.earningsCoverage,{knownStarts:0,careerStarts:20,complete:false});
});

test('record context is attached only to a qualifying verified race and never guessed from a standalone record',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE race_results SET km_time='1.12,5' WHERE race_entry_id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_results SET km_time='1.13,0' WHERE race_entry_id='hist_auto_weekday_entry'").run();
  db.prepare("UPDATE race_results SET km_time='1.10,0' WHERE race_entry_id='hist_volt_fast_entry'").run();
  let record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,'1.12,5','faster volt time is not an auto record');
  assert.equal(record.raceEntryId,'hist_auto_high_entry');
  assert.equal(record.placing,1);
  assert.equal(record.trackName,'Synthetic Park');
  assert.equal(record.year,2099,'year is read from the final race date, not the current round');

  db.prepare("INSERT INTO tracks(id,canonical_name,country_code) VALUES('track_b','Synthetic Jagersro','SE')").run();
  db.prepare("UPDATE races SET track_id='track_b' WHERE id='hist_auto_weekday'").run();
  db.prepare("UPDATE race_results SET km_time='1.11,4',placing=4 WHERE race_entry_id='hist_auto_weekday_entry'").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,'1.11,4');
  assert.equal(record.raceEntryId,'hist_auto_weekday_entry');
  assert.equal(record.placing,4);
  assert.equal(record.trackName,'Synthetic Jagersro');
  assert.equal(record.year,2099,'changed track remains tied to the historical racing year');

  db.prepare("UPDATE race_results SET placing=0 WHERE race_entry_id='hist_auto_weekday_entry'").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,'1.11,4','official unplaced still has the same valid record time');
  assert.equal(record.placing,0,'official unplaced must not become unknown on the record');
  assert.equal(record.trackName,'Synthetic Jagersro');
  assert.equal(record.year,2099);
  db.prepare("UPDATE race_results SET placing=NULL WHERE race_entry_id='hist_auto_weekday_entry'").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.placing,null,'an absent placing must never be inferred as zero');
  db.prepare("UPDATE race_results SET placing=0 WHERE race_entry_id='hist_auto_weekday_entry'").run();

  db.prepare("INSERT INTO horse_record_snapshots(id,horse_id,observed_at,record_scope,start_method,distance_group,time_minutes,time_seconds,time_tenths,source_record_id) VALUES('standalone_record','horse_1','2099-09-19T09:05:00Z','life','auto','medium',1,10,1,'src_current')").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,'1.11,4','undated lifetime snapshot record is excluded from the 12-month record');
  assert.equal(record.raceEntryId,'hist_auto_weekday_entry');
  assert.equal(record.placing,0);
  assert.equal(record.year,2099);

  // Races older than 12 months before the round date (2099-09-20) are excluded
  db.prepare("UPDATE races SET race_date='2098-09-19',scheduled_start_at='2098-09-19T12:00:00Z' WHERE id='hist_auto_weekday'").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,'1.12,5','a race older than 12 months does not supply matchingRecord');
  assert.equal(record.raceEntryId,'hist_auto_high_entry');

  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  record=(await getUpcomingGameLeg(env,'round_up',1)).entries[0].matchingRecord;
  assert.equal(record.value,null,'pending results may not supply the 12-month record');
  assert.equal(record.raceEntryId,null);
  assert.equal(record.year,null);
});

test('matchingWinRecord selects only the fastest win within the last 12 months on matching start method and distance group',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  // hist_auto_high_entry is a 1st-place auto 2140 win; hist_auto_weekday_entry is 2nd; hist_volt_fast_entry is volt
  db.prepare("UPDATE race_results SET km_time='1.12,5',placing=1 WHERE race_entry_id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_results SET km_time='1.11,2',placing=2 WHERE race_entry_id='hist_auto_weekday_entry'").run();
  db.prepare("UPDATE race_results SET km_time='1.10,0',placing=1 WHERE race_entry_id='hist_volt_fast_entry'").run();
  let card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.matchingRecord.value,'1.11,2','overall 12-month record includes non-winning auto time');
  assert.equal(card.matchingWinRecord.value,'1.12,5','12-month win record ignores faster non-win and faster volt win');
  assert.equal(card.matchingWinRecord.raceEntryId,'hist_auto_high_entry');
  assert.equal(card.matchingWinRecord.placing,1);
  assert.equal(card.matchingWinRecord.trackName,'Synthetic Park');
  assert.equal(card.matchingWinRecord.year,2099);

  // Undated lifetime snapshot with place=1 must not override 12-month win record
  db.prepare("INSERT INTO horse_record_snapshots(id,horse_id,observed_at,record_scope,start_method,distance_group,time_minutes,time_seconds,time_tenths,place,source_record_id) VALUES('rec_win','horse_1','2099-09-19T09:05:00Z','life','auto','medium',1,10,5,1,'src_current')").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.matchingWinRecord.value,'1.12,5','undated lifetime snapshot record is excluded from 12-month win record');

  // Win older than 12 months (round is 2099-09-20 -> window starts 2098-09-20) is excluded
  db.prepare("UPDATE races SET race_date='2098-09-19',scheduled_start_at='2098-09-19T12:00:00Z' WHERE id='hist_auto_high'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.matchingWinRecord.value,null,'win older than 12 months is excluded');
  assert.equal(card.matchingWinRecord.raceEntryId,null);

  // Win exactly on the 12-month boundary (2098-09-20) is included
  db.prepare("UPDATE races SET race_date='2098-09-20',scheduled_start_at='2098-09-20T12:00:00Z' WHERE id='hist_auto_high'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.matchingWinRecord.value,'1.12,5','win on the exact 12-month boundary is included');
  assert.equal(card.matchingWinRecord.year,2098);

  // Horse with no matching wins in last 12 months returns null value
  db.prepare("UPDATE race_results SET placing=3 WHERE race_entry_id='hist_auto_high_entry'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.matchingWinRecord.value,null);
  assert.equal(card.matchingWinRecord.raceEntryId,null);
});

test('canonical distance grouping keeps nearby standard distances together', () => {
  assert.deepEqual(distanceGroupForMeters(2100), { key:'2140', label:'2140-gruppen', min:2040, max:2240 });
  assert.equal(distanceGroupForMeters(2140).key, '2140');
  assert.equal(distanceGroupForMeters(2640).key, '2640');
});

test('upcoming list exposes only factual round status, X-Labs coverage and fetch freshness', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  const data = await listUpcomingGames(env, { gameType:'all', asOfDate:'2099-09-01' });
  assert.equal(data.items.length, 1);
  const round=data.items[0];
  assert.equal(round.gameType, 'V86');
  assert.equal(round.trackNames, 'Synthetic Park');
  assert.equal(round.systemRegistered, true);
  assert.deepEqual(round.xlabsCoverage, { covered:1, activeEntries:8 });
  assert.equal(round.latestFetchedAt, '2099-09-19T09:05:00Z');
  assert.equal('strength' in round, false);
  assert.equal('probability' in round, false);
});

test('active selection accepts seven-leg V75 and excludes V85 while keeping historical detail readable', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE game_rounds SET game_type='V85' WHERE id='round_up'").run();
  assert.equal((await listUpcomingGames(env,{asOfDate:'2099-09-01'})).items.length,0);
  assert.equal((await getUpcomingGameLeg(env,'round_up',8)).leg.legNumber,8);
  db.prepare("UPDATE game_rounds SET game_type='V75' WHERE id='round_up'").run();
  assert.equal((await listUpcomingGames(env,{asOfDate:'2099-09-01'})).items.length,0,'eight legs are invalid for V75');
  db.prepare("DELETE FROM game_legs WHERE game_round_id='round_up' AND leg_number=8").run();
  const current=await listUpcomingGames(env,{gameType:'V75',asOfDate:'2099-09-01'});
  assert.equal(current.items.length,1);
  assert.equal(current.items[0].legCount,7);
  assert.equal(current.items[0].xlabsCoverage.activeEntries,7);
  db.prepare("UPDATE game_rounds SET round_date='2026-11-27' WHERE id='round_up'").run();
  assert.equal((await listUpcomingGames(env,{asOfDate:'2026-01-01'})).items.length,0);
  db.prepare("UPDATE game_rounds SET round_date='2026-11-28' WHERE id='round_up'").run();
  assert.equal((await listUpcomingGames(env,{asOfDate:'2026-01-01'})).items.length,1);
  await assert.rejects(()=>listUpcomingGames(env,{gameType:'V7'}),/unsupported game type/);
});

test('V75 upcoming eligibility and displayed start never substitute a later leg for an unknown first leg', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE game_rounds SET game_type='V75',scheduled_start_at=NULL,bet_stop_at=NULL WHERE id='round_up'").run();
  db.prepare("DELETE FROM game_legs WHERE game_round_id='round_up' AND leg_number=8").run();
  db.prepare("UPDATE races SET scheduled_start_at=NULL WHERE id='race_1'").run();
  const sameDay={asOfDate:'2099-09-20',asOfNow:'2099-09-20T15:00:00Z'};
  assert.equal((await listUpcomingGames(env,sameDay)).items.length,0,
    'later legs cannot establish that a same-day round is still open');
  const future=await listUpcomingGames(env,{asOfDate:'2099-09-19',asOfNow:'2099-09-19T15:00:00Z'});
  assert.equal(future.items.length,1);
  assert.equal(future.items[0].scheduledStartAt,null,'unknown first-leg time remains unknown on the future-round card');

  db.prepare("UPDATE races SET scheduled_start_at='2099-09-20T14:00:00Z' WHERE id='race_1'").run();
  assert.equal((await listUpcomingGames(env,sameDay)).items.length,0,'a known first-leg start closes the round');
  const before=await listUpcomingGames(env,{...sameDay,asOfNow:'2099-09-20T13:00:00Z'});
  assert.equal(before.items[0].scheduledStartAt,'2099-09-20T14:00:00Z');

  db.prepare("UPDATE races SET scheduled_start_at=NULL WHERE id='race_1'").run();
  db.prepare("UPDATE game_rounds SET bet_stop_at='2099-09-20T16:00:00Z' WHERE id='round_up'").run();
  const trusted=await listUpcomingGames(env,sameDay);
  assert.equal(trusted.items.length,1,'an explicit round bet stop remains a valid deadline');
  assert.equal(trusted.items[0].scheduledStartAt,null,'bet stop is not presented as a scheduled start');
  assert.equal((await listUpcomingGames(env,{...sameDay,asOfNow:'2099-09-20T16:00:00Z'})).items.length,0);

  db.prepare("UPDATE game_rounds SET game_type='V86',bet_stop_at=NULL WHERE id='round_up'").run();
  db.prepare("INSERT INTO game_legs(game_round_id,leg_number,race_id) VALUES('round_up',8,'race_8')").run();
  const legacy=await listUpcomingGames(env,sameDay);
  assert.equal(legacy.items.length,1,'the existing V86 fallback remains unchanged');
  assert.equal(legacy.items[0].scheduledStartAt,'2099-09-20T17:00:00Z');
});

test('all V75 leg history uses the verified round cutoff and fails closed when only later-leg times are known', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE game_rounds SET game_type='V75',scheduled_start_at=NULL,bet_stop_at=NULL WHERE id='round_up'").run();
  db.prepare("DELETE FROM game_legs WHERE game_round_id='round_up' AND leg_number=8").run();
  db.prepare("UPDATE races SET scheduled_start_at='2099-09-20T14:00:00Z' WHERE id='race_1'").run();
  db.prepare("INSERT INTO races(id,track_id,race_date,race_number,scheduled_start_at,start_method) VALUES('late_history','track_a','2099-09-20',20,'2099-09-20T14:30:00Z','auto')").run();
  db.prepare("INSERT INTO race_entries(id,race_id,horse_id,start_number,scratched) VALUES('late_entry','late_history','horse_2',1,0)").run();
  db.prepare("INSERT INTO race_results(race_entry_id,placing,gallop,result_status) VALUES('late_entry',1,0,'final')").run();
  db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES('late_xlabs','xlabs_race_json','late_history','2099-09-20T14:45:00Z','normalized')").run();
  db.prepare("INSERT INTO xlabs_data(id,race_entry_id,first_200_time,last_400_time,quality_status,source_record_id) VALUES('late_measurement','late_entry','1.05,0','1.06,0','xlabs-telemetry-v1','late_xlabs')").run();
  let leg=await getUpcomingGameLeg(env,'round_up',2);
  assert.equal(leg.entries[0].fastestFirst200.value,null,'a later-leg card excludes history after the V75 round start');
  let facts=await getUpcomingEntryFacts(env,'round_up',2,'entry_2',{asOfDate:'2099-09-20'});
  assert.equal(facts.metrics.rolling12Months.starts,0);

  db.prepare("UPDATE races SET scheduled_start_at=NULL WHERE id='race_1'").run();
  await assert.rejects(()=>getUpcomingGameLeg(env,'round_up',2),/no verified first-leg cutoff/);
  await assert.rejects(()=>getUpcomingEntryFacts(env,'round_up',2,'entry_2'),/no verified first-leg cutoff/);
  db.prepare("UPDATE game_rounds SET scheduled_start_at='2099-09-20T14:00:00' WHERE id='round_up'").run();
  await assert.rejects(()=>getUpcomingGameLeg(env,'round_up',2),/no verified first-leg cutoff/,
    'offsetless raw strings are not accepted as canonical database times');

  db.prepare("UPDATE game_rounds SET game_type='V86',scheduled_start_at=NULL WHERE id='round_up'").run();
  db.prepare("INSERT INTO game_legs(game_round_id,leg_number,race_id) VALUES('round_up',8,'race_8')").run();
  leg=await getUpcomingGameLeg(env,'round_up',2);
  assert.equal(leg.entries[0].fastestFirst200.value,'1.05,0','the existing V86 per-leg history convention is preserved');
  facts=await getUpcomingEntryFacts(env,'round_up',2,'entry_2',{asOfDate:'2099-09-20'});
  assert.equal(facts.metrics.rolling12Months.starts,1);
});

test('upcoming leg uses fastest first 200 from matching start method and fastest last 400 overall', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  const data = await getUpcomingGameLeg(env, 'round_up', 1);
  const horse=data.entries[0];
  assert.equal(horse.fastestFirst200.value, '1.12,8');
  assert.equal(horse.fastestFirst200.observationCount, 2);
  assert.equal(horse.fastestLast400.value, '1.06,3');
  assert.equal(horse.fastestLast400.observationCount, 3);
  assert.equal(horse.betPercent, 21);
});

test('career amount remains independently verified while race medians use only known individual prizes', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE horses SET career_earnings_sek=235199,birth_year=2096 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_verified','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":235199}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id) VALUES ('age_now','horse_1','2099-09-19T09:05:00Z',5,'src_current')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,earnings_raw,earnings_per_start_raw,wins,win_percentage_raw,source_record_id) VALUES ('life_stats','horse_1','2099-09-19T09:05:00Z','life',30,99999999,783900,4,1300,'src_current')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,seconds,thirds,source_record_id) VALUES ('yr_old','horse_1','2099-09-19T09:05:00Z','year:2098',2098,15,1,1,3,'src_current'),('yr_now','horse_1','2099-09-19T09:05:00Z','year:2099',2099,5,2,2,0,'src_current')").run();
  db.prepare("INSERT INTO race_entries (id,race_id,horse_id,start_number,scratched) VALUES ('entry_no_history','race_1','horse_2',9,0)").run();

  const result = await getUpcomingGameLeg(env, 'round_up', 1);
  const horse = result.entries.find(e => e.horseId === 'horse_1');
  assert.equal(horse.careerEarningsSek, 235199);
  assert.equal(horse.medianEarningsPerStartSek, null, 'the verified cumulative amount cannot establish an individual-race payout median');
  assert.equal(horse.medianFirstPrizeSek, 30000, 'median of known 30000,30000,120000 is 30000 regardless of lifetime starts');
  assert.deepEqual(horse.firstPrizeCoverage, { knownStarts:3, careerStarts:30, complete:false });
  assert.equal(horse.careerWinRate, 4 / 30, 'derive wins per verified lifetime starts; do not treat raw percentage as a verified scale');
  assert.equal(horse.age, 5, 'verified official current-year age outranks a conflicting birth-year inference');
  assert.deepEqual(horse.yearStats.prevYear, { year:2098, starts:15, wins:1, seconds:1, thirds:3 });
  assert.deepEqual(horse.yearStats.currentYear, { year:2099, starts:5, wins:2, seconds:2, thirds:0 });

  const unknown = result.entries.find(e => e.horseId === 'horse_2');
  assert.equal(unknown.medianEarningsPerStartSek, null);
  assert.equal(unknown.medianFirstPrizeSek, null);
  assert.equal(unknown.careerWinRate, null);
  assert.equal(unknown.yearStats.prevYear, null);
  assert.equal(unknown.yearStats.currentYear, null);
});

test('unverified raw money units and a lifetime count below known results fail closed', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE horses SET career_earnings_sek=256123 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_verified','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":256123}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,earnings_raw,earnings_per_start_raw,wins,win_percentage_raw,source_record_id) VALUES ('life_derived','horse_1','2099-09-19T09:05:00Z','life',2,1300000,715000,1,5000,'src_current')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.careerEarningsSek, 256123);
  assert.equal(horse.medianEarningsPerStartSek, null, 'no individual payout amounts were recorded, regardless of lifetime starts');
  assert.equal(horse.careerWinRate, null, 'spurious two-start snapshot must not produce 50% career wins');
  assert.equal(horse.medianFirstPrizeSek, 30000);
  assert.deepEqual(horse.firstPrizeCoverage, {knownStarts:3,careerStarts:null,complete:false});
  db.prepare("UPDATE horse_stat_snapshots SET starts=18,wins=2 WHERE id='life_derived'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'career aggregate cannot establish an individual-race median');
  assert.equal(horse.careerWinRate, 2/18);
  assert.equal(horse.medianFirstPrizeSek, 30000, 'known first-prize median uses three individual known races, not total lifetime starts');
  assert.deepEqual(horse.firstPrizeCoverage, {knownStarts:3,careerStarts:18,complete:false});
});

test('as-of career earnings cannot use mutable post-cutoff horse money', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE horses SET career_earnings_sek=999999 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,earnings_per_start_raw,source_record_id) VALUES ('life_verified','horse_1','2099-09-19T09:05:00Z','life',18,99999999,'src_current')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'later mutable career money must not invent per-race earnings');
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_late','horse','horse_1','src_current','2099-09-21T09:05:00Z','{\"careerEarningsSek\":270456}','normalized_verified_subset')").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'later observation must not invent pre-race payouts');
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('source_money_other','official_provider','synthetic-other-money','2099-09-19T09:05:00Z','normalized_verified_subset')").run();
  db.prepare("UPDATE normalized_observations SET observed_at='2099-09-19T09:05:00Z',source_record_id='source_money_other' WHERE id='money_late'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null,
    'other source career money cannot establish per-race payout median');
  db.prepare("UPDATE normalized_observations SET source_record_id='src_current' WHERE id='money_late'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null,
    'same-source lifetime total is still insufficient to establish median race payout');
});

test('annual zero starts are suppressed when verified past results contradict them', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,source_record_id) VALUES ('year_zero','horse_1','2099-09-19T09:05:00Z','year:2099',2099,0,0,'src_current')").run();
  const horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.deepEqual(horse.yearStats.currentYear, {year:2099,starts:3,wins:2,seconds:1,thirds:0,partial:true}, 'a contradicted zero must fall back to explicitly labeled verified minimum annual history');
});
test('career money survives late historical replay while impossible lifetime totals and unknown annuals stay honest', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  // Historical race replay occurs after the relevant current game capture.
  db.prepare("UPDATE source_records SET external_id='game:round_up' WHERE id='src_current'").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_high','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":328900}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('src_lower','official_provider','race:2099-01-01_999_1','2099-09-20T01:00:00Z','normalized_verified_subset')").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_lower','horse','horse_1','src_lower','2099-09-20T01:00:00Z','{\"careerEarningsSek\":87000}','normalized_verified_subset')").run();
  db.prepare("UPDATE horses SET career_earnings_sek=87000 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,wins,source_record_id) VALUES ('life_wrong','horse_1','2099-09-20T01:00:00Z','life',2,1,'src_lower')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status) VALUES ('src_lower','complete')").run();

  let horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,328900,'restore archived pre-race cumulative amount despite a lower mutable value');
  assert.equal(horse.careerMoneySourceConflict,false,'different historical event with lower earnings is not an unresolved same-event disagreement');
  assert.equal(horse.careerWinRate,null,'a two-start aggregate contradicts three finalized starts');
  assert.equal(horse.medianEarningsPerStartSek,null);
  assert.equal(horse.medianFirstPrizeSek,30000);
  assert.deepEqual(horse.firstPrizeCoverage,{knownStarts:3,careerStarts:null,complete:false});
  assert.deepEqual(horse.yearStats.currentYear,{year:2099,starts:3,wins:2,seconds:1,thirds:0,partial:true},
    'show clearly labeled minimum verified annual starts instead of a misleading zero or blank');

  db.prepare("UPDATE source_records SET fetched_at='2099-09-21T01:00:00Z' WHERE id='src_lower'").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,328900,'source captured after race cutoff is excluded');
  assert.equal(horse.careerMoneySourceConflict,false);
});

test('a later invalid aggregate does not suppress an older completed and consistent career snapshot', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_good','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":328900}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,wins,source_record_id) VALUES ('life_valid','horse_1','2099-09-19T09:05:00Z','life',30,4,'src_current')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,source_record_id) VALUES ('year_good','horse_1','2099-09-19T09:05:00Z','year:2099',2099,8,2,'src_current')").run();
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('src_bad','official_provider','synthetic-bad','2099-09-20T01:00:00Z','normalized_verified_subset')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status) VALUES ('src_bad','complete')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,wins,source_record_id) VALUES ('life_bad','horse_1','2099-09-20T01:00:00Z','life',1,1,'src_bad')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,source_record_id) VALUES ('year_bad','horse_1','2099-09-20T01:00:00Z','year:2099',2099,0,0,'src_bad')").run();
  const horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,328900);
  assert.equal(horse.careerWinRate,4/30,'use prior consistent completed-source lifetime when newer aggregate is contradicted');
  assert.deepEqual(horse.yearStats.currentYear,{year:2099,starts:8,wins:2,seconds:null,thirds:null});
  assert.equal(horse.medianEarningsPerStartSek,null);
});
test('unchanged official stat snapshots remain available through completed source reobservations', async () => {
  const {env,db}=createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_first','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":328900}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,wins,source_record_id) VALUES ('life_original','horse_1','2099-09-19T09:05:00Z','life',30,4,'src_current')").run();
  let horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek,null);

  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('src_reobserved','official_provider','synthetic-reobserved','2099-09-20T01:00:00Z','normalized_verified_subset')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status) VALUES ('src_reobserved','complete')").run();
  db.prepare("INSERT INTO official_snapshot_observations (source_record_id,snapshot_family,entity_key,scope_key,observed_at,snapshot_id,factual_changed) VALUES ('src_reobserved','horse_stat','horse_1','life','2099-09-20T01:00:00Z','life_original',0)").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_second','horse','horse_1','src_reobserved','2099-09-20T01:00:00Z','{\"careerEarningsSek\":329200}','normalized_verified_subset')").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,329200);
  assert.equal(horse.careerWinRate,4/30);
  assert.equal(horse.medianEarningsPerStartSek,null,
    'a completed second source that reuses the unchanged 30-start snapshot still provides a valid same-source denominator');

  db.prepare("UPDATE official_snapshot_source_sync SET status='failed' WHERE source_record_id='src_reobserved'").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek,null,
    'a failed reobservation cannot be paired with the newer cumulative money');
  db.prepare("UPDATE official_snapshot_source_sync SET status='complete' WHERE source_record_id='src_reobserved'").run();
  db.prepare("UPDATE source_records SET fetched_at='2099-09-21T01:00:00Z' WHERE id='src_reobserved'").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,328900);
  assert.equal(horse.medianEarningsPerStartSek,null,
    'post-cutoff snapshot reobservation and associated money cannot leak into this pre-race context');
});
test('known first-prize median excludes missing prizes without minimum sample requirements', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES ('life_stats','horse_1','2099-09-19T09:05:00Z','life',3,'src_current')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 30000, 'median of 30000,30000,120000');
  assert.deepEqual(horse.firstPrizeCoverage, { knownStarts:3, careerStarts:3, complete:true });

  db.prepare("UPDATE races SET first_prize_sek=NULL WHERE id='hist_volt_fast'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 75000, 'median of the two known 120000 and 30000 prizes');
  assert.deepEqual(horse.firstPrizeCoverage, { knownStarts:2, careerStarts:3, complete:false });

  db.prepare("UPDATE races SET first_prize_sek=30000 WHERE id='hist_volt_fast'").run();
  db.prepare("DELETE FROM race_results WHERE race_entry_id='hist_volt_fast_entry'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 75000, 'median of the two known 120000 and 30000 prizes after resultless race exclusion');
  assert.deepEqual(horse.firstPrizeCoverage, { knownStarts:2, careerStarts:3, complete:false });
});

test('first-prize median uses one known race and stays unknown with zero known races',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES('sample_one','horse_1','2099-09-19T09:05:00Z','life',32,'src_current')").run();
  db.prepare("UPDATE races SET first_prize_sek=NULL WHERE id IN ('hist_auto_weekday','hist_volt_fast')").run();
  let horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek,120000);
  assert.deepEqual(horse.firstPrizeCoverage,{knownStarts:1,careerStarts:32,complete:false});
  db.prepare("UPDATE races SET first_prize_sek=NULL WHERE id='hist_auto_high'").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek,null);
  assert.deepEqual(horse.firstPrizeCoverage,{knownStarts:0,careerStarts:32,complete:false});
});

test('lifetime money remains separate from the per-race payout median', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE horses SET career_earnings_sek=230059 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('money_verified','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"careerEarningsSek\":230059}','normalized_verified_subset')").run();
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,earnings_raw,source_record_id) VALUES ('life_stats','horse_1','2099-09-19T09:05:00Z','life',20,2300590,'src_current')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null);
  db.prepare("UPDATE horse_stat_snapshots SET earnings_raw=230058 WHERE id='life_stats'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'unverified raw earnings are not verified race payouts');
  db.prepare("DELETE FROM horse_stat_snapshots WHERE id='life_stats'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'unknown race payouts remain unknown without verified per-race amounts');
  assert.equal(horse.medianFirstPrizeSek, 30000);
  assert.equal(horse.careerWinRate, null);
});

test('unverified or future-captured official stats and ages cannot change the card', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,earnings_raw,earnings_per_start_raw,wins,source_record_id) VALUES ('life_fact','horse_1','2099-09-19T09:05:00Z','life',20,200199,10009,5,'src_current')").run();
  db.prepare("INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id) VALUES ('age_fact','horse_1','2099-09-19T09:05:00Z',7,'src_current')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'raw per-start has unknown units and cannot establish a SEK median');
  assert.equal(horse.age, 7);

  db.prepare("UPDATE official_snapshot_source_sync SET status='failed' WHERE source_record_id='src_current'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'failed snapshot cannot supply a known race payout');
  assert.equal(horse.age, null, 'partial official age snapshot must not be used');

  db.prepare("UPDATE official_snapshot_source_sync SET status='complete' WHERE source_record_id='src_current'").run();
  db.prepare("UPDATE source_records SET fetched_at='2099-09-21T09:05:00Z' WHERE id='src_current'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianEarningsPerStartSek, null, 'future-captured source cannot supply pre-race race payouts');
  assert.equal(horse.age, null, 'future-captured source cannot override current-year unknown age');
});

test('a pending racing result cannot make a partial first-prize history appear complete', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES ('life_fact','horse_1','2099-09-19T09:05:00Z','life',3,'src_current')").run();
  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  const horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 30000);
  assert.deepEqual(horse.firstPrizeCoverage, { knownStarts:2, careerStarts:3, complete:false });
});

test('later-imported historical results cannot leak into a pre-race first-prize mean', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES ('life_fact','horse_1','2099-09-19T09:05:00Z','life',3,'src_current')").run();
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('result_later','official_provider','synthetic-late-race','2099-09-21T09:05:00Z','normalized_verified_subset')").run();
  db.prepare("UPDATE race_results SET result_status='official',source_record_id='result_later' WHERE race_entry_id='hist_auto_high_entry'").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 30000, 'late official result never contributes to the pre-race median');
  assert.deepEqual(horse.firstPrizeCoverage, {knownStarts:2,careerStarts:3,complete:false});
  db.prepare("UPDATE source_records SET fetched_at='2099-09-19T09:05:00Z' WHERE id='result_later'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 30000);
});

test('a negative recorded first prize is unknown rather than polluting the median', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,starts,source_record_id) VALUES ('life_fact','horse_1','2099-09-19T09:05:00Z','life',3,'src_current')").run();
  db.prepare("UPDATE races SET first_prize_sek=-1 WHERE id='hist_auto_high'").run();
  const horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.medianFirstPrizeSek, 30000);
  assert.deepEqual(horse.firstPrizeCoverage, {knownStarts:2,careerStarts:3,complete:false});
});
test('unknown annual placements remain null even when year start count is known', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots (id,horse_id,observed_at,snapshot_scope,stat_year,starts,source_record_id) VALUES ('yr_part','horse_1','2099-09-19T09:05:00Z','year:2099',2099,8,'src_current')").run();
  const horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.deepEqual(horse.yearStats.currentYear, {year:2099,starts:8,wins:null,seconds:null,thirds:null});
});
test('expanded facts use rolling 12 months, canonical distance group, lane type and canonical prize scopes', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  const data = await getUpcomingEntryFacts(env, 'round_up', 1, 'entry_1', { asOfDate:'2099-09-19' });
  assert.equal(data.metrics.rolling12Months.starts, 3);
  assert.equal(data.metrics.rolling12Months.wins, 2);
  assert.equal(data.metrics.gallop.starts, 3);
  assert.equal(data.metrics.gallop.gallops, 1);
  assert.equal(data.metrics.currentDriver.starts, 3);
  assert.equal(data.metrics.currentTrack.starts, 3);
  assert.equal(data.metrics.sameStartMethod.starts, 2);
  assert.equal(data.metrics.sameDistanceGroup.key, '2140');
  assert.equal(data.metrics.sameDistanceGroup.starts, 3);
  assert.equal(data.metrics.laneType.key, 'auto_front');
  assert.equal(data.metrics.laneType.starts, 2);
  assert.equal(data.metrics.highPrize.starts, 1);
  assert.equal(data.metrics.weekday.starts, 2);
  assert.match(data.metrics.laneType.explanation, /framspår 1–8/);
});


test('upcoming round treats null scratch state as active until an official scratch is verified', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE race_entries SET scratched=NULL WHERE id='entry_1'").run();
  const data = await listUpcomingGames(env, { asOfDate:'2099-09-01', asOfNow:'2099-09-01T00:00:00Z' });
  assert.equal(data.items[0].xlabsCoverage.activeEntries, 8);
});

function countedEnv(base) {
  let prepared = 0;
  const db = new Proxy(base.DB, {
    get(target, property) {
      if (property === 'prepare') return (sql) => {
        prepared += 1;
        return target.prepare(sql);
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  return { env:{ ...base, DB:db }, count:() => prepared };
}

test('upcoming horse forms use a single batch, preserve existing scoring and include every verified start', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  for (let number = 2; number <= 12; number++) {
    const horseId = 'leg1_horse_' + number;
    db.prepare('INSERT INTO horses (id, canonical_name) VALUES (?,?)')
      .run(horseId, 'Synthetic ' + number);
    db.prepare('INSERT INTO race_entries (id,race_id,horse_id,start_number,scratched) VALUES (?,?,?,?,0)')
      .run('leg1_entry_' + number, 'race_1',horseId,number);
    const date = '2099-03-' + String(number).padStart(2, '0');
    db.prepare('INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,status) VALUES (?,?,?,?,?,?)')
      .run('leg1_old_race_' + number,'track_a',date,1,date+'T12:00:00Z','finished');
    db.prepare('INSERT INTO race_entries (id,race_id,horse_id,start_number,scratched) VALUES (?,?,?,?,0)')
      .run('leg1_old_entry_' + number,'leg1_old_race_'+number,horseId,1);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status) VALUES (?,?,'official')")
      .run('leg1_old_entry_'+number,number%3+1);
  }
  db.prepare("UPDATE race_results SET source_record_id='src_current' WHERE source_record_id IS NULL").run();
  const batch = countedEnv(env);
  const result = await getUpcomingLegHorseForms(batch.env, 'round_up', 1, { asOfDate:'2099-09-19' });
  assert.equal(result.forms.length,12);
  const countAfterBatch = batch.count();
  const legacy = countedEnv(env);
  const opts = {asOfDate:'2099-09-19',year:2099,raceScope:'all',startMethod:'all',distanceGroup:'all'};
  for (const item of result.forms) {
    const single = await getCalendarYearDetailForm(legacy.env,'horses',item.horseId,opts);
    assert.equal(item.score,single?.formLast?.score ?? null,item.horseId);
    assert.equal(item.usedStarts,single?.formLast?.usedStarts ?? 0,item.horseId);
  }
  assert.ok(countAfterBatch*2 < legacy.count(),
    'batch form lookups must use less than half the individual query preparations');
});

test('upcoming form batch retains the null/zero convention for horses with no result history', async () => {
  const {env,db} = createTestEnv();
  seedUpcoming(db);
  const result = await getUpcomingLegHorseForms(env,'round_up',2,{asOfDate:'2099-09-19'});
  assert.equal(result.forms.length,1);
  assert.equal(result.forms[0].score,null);
  assert.equal(result.forms[0].usedStarts,0);
});


test('verified live official horse age overrides a conflicting imported birth year without allowing future observations', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  db.prepare("UPDATE horses SET birth_year=2096 WHERE id='horse_1'").run();
  db.prepare("INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('age_live','horse','horse_1','src_current','2099-09-19T09:05:00Z','{\"ageYears\":5}','normalized_verified_subset')").run();
  let horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.age, 5, 'the current game official age is more authoritative than old inferred birth year');
  db.prepare("UPDATE source_records SET fetched_at='2099-09-21T09:05:00Z' WHERE id='src_current'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.age, 3, 'an observation entered before cutoff but first fetched afterwards cannot leak backwards');
  db.prepare("UPDATE source_records SET fetched_at='2099-09-19T09:05:00Z' WHERE id='src_current'").run();
  db.prepare("UPDATE normalized_observations SET observed_at='2099-09-21T09:05:00Z' WHERE id='age_live'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.age, 3, 'a post-cutoff age observation must not leak into pre-race context');
  db.prepare("UPDATE normalized_observations SET observed_at='2098-09-19T09:05:00Z' WHERE id='age_live'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.age, 3, 'a previous-year observed age is not the current-year age');
  db.prepare("UPDATE normalized_observations SET observed_at='2099-09-19T09:05:00Z',quality_status='source_conflict' WHERE id='age_live'").run();
  horse = (await getUpcomingGameLeg(env, 'round_up', 1)).entries[0];
  assert.equal(horse.age, 3, 'conflicting unverified observations must not replace verified age');
});
test('upcoming card age uses verified same-year horse profile when normalized birth year is missing', async () => {
  const { env, db } = createTestEnv();
  seedUpcoming(db);
  const missing = await getUpcomingGameLeg(env, 'round_up', 1);
  assert.equal(missing.entries[0].age, null);

  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES (?,?,?,?,?)")
    .run('src_prior','official_provider','prior-horse-age','2098-09-19T08:00:00Z','normalized_verified_subset');
  db.prepare("INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id,quality_status) VALUES (?,?,?,?,?,?)")
    .run('profile_2098','horse_1','2098-09-19T08:00:00Z',5,'src_prior','verified_official_snapshot');
  assert.equal((await getUpcomingGameLeg(env, 'round_up', 1)).entries[0].age, null,
    'a previous-year observation must not be presented as current age');

  db.prepare("INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id,quality_status) VALUES (?,?,?,?,?,?)")
    .run('profile_2099','horse_1','2099-09-19T09:05:00Z',6,'src_current','verified_official_snapshot');
  assert.equal((await getUpcomingGameLeg(env, 'round_up', 1)).entries[0].age, 6);

  db.prepare("UPDATE horses SET birth_year=2092 WHERE id='horse_1'").run();
  assert.equal((await getUpcomingGameLeg(env, 'round_up', 1)).entries[0].age, 6,
    'verified official current-year profile age outranks a conflicting birth-year inference');
  db.prepare("DELETE FROM horse_profile_snapshots WHERE id='profile_2099'").run();
  assert.equal((await getUpcomingGameLeg(env, 'round_up', 1)).entries[0].age, 7,
    'birth-year inference remains a fallback when a current official profile is absent');
});


test('current game money and complete aggregate outrank a later historical capture; current correction is not a permanent maximum',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE source_records SET external_id='game:round_up' WHERE id='src_current'").run();
  const source=(id,external,time)=>{db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES (?,'official_provider',?,?,'normalized_verified_subset')").run(id,external,time);db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES (?,'complete')").run(id);};
  const add=(id,time,money,starts,wins,yearWins)=>{db.prepare("INSERT INTO normalized_observations(id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?,'horse','horse_1',?,?,?,'normalized_verified_subset')").run('money_'+id,id,time,JSON.stringify({careerEarningsSek:money}));db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,starts,wins,source_record_id) VALUES (?,'horse_1',?,'life',?,?,?)").run('life_'+id,time,starts,wins,id);db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,seconds,thirds,source_record_id) VALUES (?,'horse_1',?,'year:2099',2099,8,?,1,1,?)").run('year_'+id,time,yearWins,id);};
  add('src_current','2099-09-19T09:05:00Z',300000,30,5,3);
  source('old_replay','race:2099-02-01_999_1','2099-09-20T10:00:00Z');add('old_replay','2099-09-20T10:00:00Z',90000,10,3,2);
  let horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,300000);assert.equal(horse.medianEarningsPerStartSek,null);assert.equal(horse.careerWinRate,5/30);
  assert.deepEqual(horse.yearStats.currentYear,{year:2099,starts:8,wins:3,seconds:1,thirds:1});
  source('corrected','game:round_up','2099-09-20T11:00:00Z');add('corrected','2099-09-20T11:00:00Z',294000,30,5,3);
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerEarningsSek,294000);assert.equal(horse.medianEarningsPerStartSek,null);assert.equal(horse.careerMoneySourceConflict,true);
  source('wrong_podium','game:round_up','2099-09-20T12:00:00Z');add('wrong_podium','2099-09-20T12:00:00Z',294000,30,1,1);
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.careerWinRate,5/30,'known two career wins disprove the newer one-win aggregate');
  assert.equal(horse.yearStats.currentYear.wins,2,'a disputed exact-current aggregate displays the independently known minimum');
  assert.equal(horse.yearStats.currentYear.partial,true);
  assert.equal(horse.annualSourceConflicts.currentYear.official.wins,1);
  assert.equal(horse.annualSourceConflicts.currentYear.reason,'podium_below_known');
  assert.equal(horse.medianEarningsPerStartSek,null);
});

test('missing podium fields recover only from compatible aggregates with the same denominator',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,seconds,thirds,source_record_id) VALUES ('old_complete','horse_1','2099-09-19T09:05:00Z','year:2099',2099,8,3,2,1,'src_current')").run();
  db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES ('new_partial','official_provider','new-partial','2099-09-20T01:00:00Z','normalized_verified_subset')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES ('new_partial','complete')").run();
  db.prepare("INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,stat_year,starts,wins,source_record_id) VALUES ('new_incomplete','horse_1','2099-09-20T01:00:00Z','year:2099',2099,8,3,'new_partial')").run();
  let horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.deepEqual(horse.yearStats.currentYear,{year:2099,starts:8,wins:3,seconds:2,thirds:1});
  db.prepare("UPDATE horse_stat_snapshots SET starts=9 WHERE id='new_incomplete'").run();
  horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.deepEqual(horse.yearStats.currentYear,{year:2099,starts:9,wins:3,seconds:null,thirds:null});
});

test('post-cutoff X-Labs captures and undated lifetime official records do not supply 12-month card records',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES ('future_xlabs','xlabs_race_json','hist_auto_high','2099-09-21T01:00:00Z','normalized')").run();
  db.prepare("INSERT INTO xlabs_data(id,race_entry_id,first_200_time,last_400_time,quality_status,source_record_id) VALUES ('future_measurement','hist_auto_high_entry','1.00,0','1.00,0','xlabs-telemetry-v1','future_xlabs')").run();
  db.prepare("INSERT INTO horse_record_snapshots(id,horse_id,observed_at,record_scope,start_method,distance_group,time_minutes,time_seconds,time_tenths,source_record_id) VALUES ('official_record','horse_1','2099-09-19T09:05:00Z','life','auto','medium',1,10,1,'src_current')").run();
  const horse=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(horse.fastestFirst200.value,'1.12,8');
  assert.notEqual(horse.matchingRecord.value,'1.10,1');
});


test('form sequence comes from distinct finalized pre-round results, not a mutable horse-profile cache',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  let card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.deepEqual(card.recentStarts.map(x=>x.placing),[1,2,1]);
  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.deepEqual(card.recentStarts.map(x=>x.placing),[2,1]);
});

for (const gameType of ['V75','V86']) test(gameType+' card independently restores verified current-game facts before snapshot promotion',async()=>{
  const {env,db}=createTestEnv();
  const date='2099-12-19',gameId=gameType+'_'+date+'_998_1',legs=gameType==='V75'?7:8;
  const payload={id:gameId,status:'bettable',pools:{[gameType]:{id:gameId,status:'bettable',betType:gameType}},
    races:Array.from({length:legs},(_,i)=>({id:date+'_998_'+(i+1),date,number:i+1,distance:2140,
      scheduledStartTime:date+'T18:00:00+01:00',startMethod:'auto',status:'upcoming',track:{id:998,name:'Synthetic Track',countryCode:'SE'},
      starts:[{id:date+'_998_'+(i+1)+'_1',number:1,postPosition:1,distance:2140,
        horse:{id:810000+i,name:'Synthetic Horse '+i,money:300000,age:5,statistics:{
          life:{starts:30,placement:{1:6,2:4,3:2},records:[{startMethod:'auto',distance:'medium',time:{minutes:1,seconds:12,tenths:3}}]},
          years:{2099:{starts:10,placement:{1:2,2:1,3:1}},2098:{starts:12,placement:{1:3,2:2,3:1}}}
        }},driver:{id:820000+i,firstName:'Synthetic',lastName:'Driver '+i},pools:{[gameType]:{betDistribution:10000}}}]}))};
  const source=await archiveRawPayload(env,{sourceType:'official_provider',externalId:'game:'+gameId,
    fetchedAt:'2099-12-18T10:00:00.000Z',payload,qualityStatus:'captured_unmapped'});
  for(let cursor=0;cursor<=legs;cursor++) await normalizeCapturedOfficialGameSequential(env,source.sourceRecordId,cursor);
  let card=(await getUpcomingGameLeg(env,gameId,1)).entries[0];
  assert.equal(card.careerEarningsSek,300000);
  assert.equal(card.medianEarningsPerStartSek,null);
  assert.equal(card.careerWinRate,6/30);
  assert.deepEqual(card.yearStats.currentYear,{year:2099,starts:10,wins:2,seconds:1,thirds:1});
  assert.deepEqual(card.yearStats.prevYear,{year:2098,starts:12,wins:3,seconds:2,thirds:1});
  assert.equal(card.matchingRecord.value,null,'undated lifetime record is not used for 12-month Rekord alla');
  assert.equal(card.age,5);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_stat_snapshots').get().n,0,'card fallback never writes snapshots');
  const diagnosticDate=new Date('2099-12-18T12:00:00Z');
  const indexed=await diagnoseHorseCards({DB:env.DB},diagnosticDate,{readFacts:readIndexedCurrentGameHorseFacts});
  assert.equal(indexed[gameType].checks.money.matched,1);
  assert.equal(indexed[gameType].checks.age.matched,1);
  assert.equal(indexed[gameType].checks.winRate.unknown,1,'missing indexed snapshot is not a raw-source proof');
  assert.equal(summarizeHorseCardReports(indexed).passed,true);
  const raw=await diagnoseHorseCards(env,diagnosticDate);
  assert.equal(raw[gameType].checks.winRate.matched,1);
  assert.equal(raw[gameType].checks.money.matched,1,'verified career money remains independently checked, not misrepresented as payout median');
  assert.equal(raw[gameType].checks.currentYear.matched,1);
  assert.equal(raw[gameType].checks.previousYear.matched,1);
  assert.equal(summarizeHorseCardReports(raw).passed,true);
  // Sample every leg, including V75 leg seven and V86 leg eight, with
  // the extended private release comparison on each synthetic payload.
  for(let legNumber=1;legNumber<=legs;legNumber++){
    const complete=await diagnoseHorseCards(env,diagnosticDate,{product:gameType,legNumber,includeExtended:true});
    const report=complete[gameType];
    assert.equal(summarizeHorseCardReports(complete).passed,true,JSON.stringify(report));
    assert.equal(report.checks.record.unknown,1);
    assert.equal(report.checks.formSequence.matched,1);
    assert.equal(report.checks.firstPrizeCoverage.matched,1);
    assert.equal(report.checks.market.matched,1);
    assert.equal(report.checks.firstPrize.unknown,1);
    assert.equal(report.checks.earningsMedian.unknown,1,'without verified per-race payouts the median remains unknown');
    assert.equal(report.checks.formArithmetic.unknown,1);
  }
  assert.doesNotMatch(JSON.stringify(raw),/Synthetic Horse|300000|2099-12-19/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_stat_snapshots').get().n,0);
  // Four distinct finalized wins contradict the current official prior-year
  // aggregate's three wins. Preserve both source values, and independently
  // prove the contradiction rather than treating an unexplained mismatch as OK.
  const horseId=card.horseId;
  const trackId=db.prepare("SELECT track_id FROM races WHERE id=?").get(payload.races[0].id).track_id;
  for(let n=1;n<=4;n++){
    const rid='synthetic-prior-'+n,eid='synthetic-prior-entry-'+n,rdate='2098-06-0'+n;
    db.prepare("INSERT INTO races(id,track_id,race_date,race_number,scheduled_start_at) VALUES (?,?,?,?,?)").run(rid,trackId,rdate,1,rdate+'T12:00:00Z');
    db.prepare("INSERT INTO race_entries(id,race_id,horse_id,scratched) VALUES (?,?,?,0)").run(eid,rid,horseId);
    db.prepare("INSERT INTO race_results(race_entry_id,placing,result_status) VALUES (?,1,'final')").run(eid);
  }
  card=(await getUpcomingGameLeg(env,gameId,1)).entries[0];
  assert.deepEqual(card.yearStats.prevYear,{year:2098,starts:4,wins:4,seconds:0,thirds:0,partial:true});
  assert.equal(card.annualSourceConflicts.prevYear.official.wins,3);
  assert.equal(card.annualSourceConflicts.prevYear.reason,'podium_below_known');
  const conflictReport=await diagnoseHorseCards(env,diagnosticDate);
  assert.equal(conflictReport[gameType].checks.previousYear.sourceConflicts,1);
  assert.equal(conflictReport[gameType].checks.previousYear.mismatched,0);
  assert.equal(conflictReport[gameType].annualConflictReasons.podium_below_known,1);
  assert.equal(summarizeHorseCardReports(conflictReport).passed,true);
  await env.RAW_BUCKET.put(source.objectKey,'{"corrupt":true}');
  card=(await getUpcomingGameLeg(env,gameId,1)).entries[0];
  assert.equal(card.careerWinRate,null,'a mismatched raw hash must not supply statistics');
  assert.equal(card.medianEarningsPerStartSek,null);
  assert.equal(card.careerEarningsSek,300000,'independent normalized money survives an unavailable raw object');
});


test('horse form score excludes pending and after-cutoff results',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  // This form test exercises the cutoff, not eligibility of legacy 'final' rows.
  // Declare synthetic historical results official before assigning the controlled source.
  db.prepare("UPDATE race_results SET result_status='official' WHERE result_status='final'").run();
  db.prepare("UPDATE race_results SET source_record_id='src_current' WHERE source_record_id IS NULL").run();
  let result=await getUpcomingLegHorseForms(env,'round_up',1,{asOfDate:'2099-09-20'});
  assert.equal(result.forms[0].usedStarts,3);
  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  result=await getUpcomingLegHorseForms(env,'round_up',1,{asOfDate:'2099-09-20'});
  assert.equal(result.forms[0].usedStarts,2);
  db.prepare("UPDATE source_records SET fetched_at='2099-09-21T09:05:00Z' WHERE id='src_current'").run();
  result=await getUpcomingLegHorseForms(env,'round_up',1,{asOfDate:'2099-09-20'});
  assert.equal(result.forms[0].usedStarts,0);
  assert.equal(result.forms[0].score,null);
});


test('horse-card historical lookups stay on current-leg indexes and exact same-source money uses the unique lookup',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  const plans=[];
  const base=env.DB;
  const wrapped={...env,DB:{prepare(sql){
    const statement=base.prepare(sql);
    if (!sql.includes('stat_events')&&!sql.includes('record_events')) return statement;
    return {bind(...values){
      plans.push(db.prepare('EXPLAIN QUERY PLAN '+sql).all(...values).map(row=>row.detail).join('\n'));
      return statement.bind(...values);
    }};
  }}};
  const result=await getUpcomingGameLeg(wrapped,'round_up',1);
  assert.equal(result.entries.length,1);
  assert.equal(plans.length,1);
  assert.match(plans[0],/idx_horse_stat_snapshots_asof/);
  assert.match(plans[0],/idx_official_snapshot_observations_snapshot_lookup/);
  assert.match(plans[0],/SEARCH no USING INDEX .*entity_type=\? AND entity_id=\? AND source_record_id=\?/);
});


test('horse cards reject zero pace, and retain valid record and telemetry',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE xlabs_data SET first_200_time='0.00,0',last_400_time='0.00,0' WHERE race_entry_id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_results SET km_time='0.00,0' WHERE race_entry_id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_results SET km_time='1.14,0' WHERE race_entry_id='hist_auto_weekday_entry'").run();
  const card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.fastestFirst200.value,'1.13,4');
  assert.equal(card.fastestFirst200.observationCount,1);
  assert.equal(card.fastestLast400.value,'1.06,3');
  assert.equal(card.matchingRecord.value,'1.14,0');
  assert.equal(card.recentStarts[0].km_time,null);
  assert.equal(card.recentStarts[0].xlabs.first200Time,null);
});

test('round market and equipment ignore post-cutoff captures and never revive old reported equipment',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  for(const [id,date] of [['old','2099-09-19T10:00:00Z'],['fresh','2099-09-20T14:00:00Z'],['late','2099-09-20T16:30:00Z']]){
    db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES (?,'official_provider','game:round_up',?,'normalized_verified_subset')").run(id,date);
  }
  db.prepare("INSERT INTO equipment(id,race_entry_id,shoes_front,barefoot_front,sulky_type,verification_status,source_record_id) VALUES('eqold','entry_1','barefoot',1,'american','reported','old')").run();
  db.prepare("INSERT INTO equipment(id,race_entry_id,shoes_rear,barefoot_rear,verification_status,source_record_id) VALUES('eqfresh','entry_1','shod',0,'reported','fresh')").run();
  db.prepare("INSERT INTO equipment(id,race_entry_id,shoes_front,barefoot_front,sulky_type,verification_status,source_record_id) VALUES('eqlate','entry_1','shod',0,'american','reported','late')").run();
  db.prepare("INSERT INTO betting_snapshots(id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,source_record_id) VALUES ('late-market','round_up',1,'entry_1','2099-09-20T15:00:00Z',99,'late')").run();
  db.prepare("INSERT INTO betting_snapshots(id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,source_record_id) VALUES ('fresh-market','round_up',1,'entry_1','2099-09-20T14:00:00Z',37,'fresh')").run();
  let card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.betPercent,37);
  assert.equal(card.equipment.barefootRear,false);
  assert.equal(card.equipment.barefootFront,null);
  assert.equal(card.equipment.sulkyType,null);
  db.prepare("DELETE FROM equipment WHERE id='eqfresh'").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.equipment,null,'an unreported current capture must not inherit stale equipment');
  db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES('latest-no-market','official_provider','game:round_up','2099-09-20T14:10:00Z','normalized_verified_subset')").run();
  card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  assert.equal(card.betPercent,null,'missing market in latest verified game must not revive older percentages');
});

test('expanded distance stats use actual start distance including handicap; historic rolling window is round-relative',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE race_entries SET actual_start_distance_m=2640,handicap_m=500 WHERE id='entry_1'").run();
  db.prepare("UPDATE race_entries SET actual_start_distance_m=2640 WHERE id='hist_auto_high_entry'").run();
  db.prepare("UPDATE race_entries SET actual_start_distance_m=NULL,handicap_m=540 WHERE id='hist_auto_weekday_entry'").run();
  db.prepare("UPDATE races SET race_date='2098-09-19',scheduled_start_at='2098-09-19T12:00:00Z' WHERE id='hist_volt_fast'").run();
  const facts=await getUpcomingEntryFacts(env,'round_up',1,'entry_1',{asOfDate:'2100-09-20'});
  assert.equal(facts.metrics.sameDistanceGroup.key,'2640');
  assert.equal(facts.metrics.sameDistanceGroup.starts,2);
  assert.equal(facts.metrics.sameDistanceGroup.wins,1);
  assert.equal(facts.metrics.rolling12Months.starts,2);
  assert.equal(facts.metrics.rolling12Months.wins,1);
});

test('the card and form evidence use the same distinct last five official starts across New Year',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE race_results SET result_status='official' WHERE result_status='final'").run();
  db.prepare("UPDATE game_rounds SET round_date='2100-01-03',bet_stop_at='2100-01-03T15:00:00Z',scheduled_start_at='2100-01-03T16:00:00Z' WHERE id='round_up'").run();
  db.prepare("UPDATE races SET race_date='2100-01-03',scheduled_start_at='2100-01-03T16:00:00Z' WHERE id LIKE 'race_%'").run();
  db.prepare("UPDATE race_results SET source_record_id='src_current' WHERE source_record_id IS NULL").run();
  const card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  const form=(await getUpcomingLegHorseForms(env,'round_up',1,{asOfDate:'2100-01-03',includeEvidence:true})).forms[0];
  assert.deepEqual(card.recentStarts.map(x=>x.raceEntryId),form.evidence.map(x=>x.raceEntryId));
  assert.equal(form.usedStarts,3);
  assert.equal(card.recentStarts[0].race_date,'2099-06-01');
  assert.equal(card.recentStarts[0].track_name,'Synthetic Park');
  assert.equal(card.recentStarts[0].driver_name,'Synthetic Driver');
  assert.equal(card.recentStarts[0].result_status,'official');
  db.prepare("UPDATE race_results SET result_status='pending' WHERE race_entry_id='hist_auto_high_entry'").run();
  const after=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  const afterForm=(await getUpcomingLegHorseForms(env,'round_up',1,{asOfDate:'2100-01-03',includeEvidence:true})).forms[0];
  assert.deepEqual(after.recentStarts.map(x=>x.raceEntryId),afterForm.evidence.map(x=>x.raceEntryId));
  assert.equal(afterForm.usedStarts,2);
});


test('form and expanded statistics retain an official untimed start from today for a future round',async()=>{
  const {env,db}=createTestEnv();seedUpcoming(db);
  db.prepare("UPDATE race_results SET result_status='official' WHERE result_status='final'").run();
  db.prepare("UPDATE race_results SET source_record_id='src_current' WHERE source_record_id IS NULL").run();
  db.prepare("INSERT INTO races(id,track_id,race_date,race_number,distance_m,start_method,status) VALUES('untimed','track_a','2099-09-19',1,2140,'auto','results')").run();
  db.prepare("INSERT INTO race_entries(id,race_id,horse_id,driver_id,trainer_id,start_number,scratched) VALUES('untimed-e','untimed','horse_1','driver_1','trainer_1',1,0)").run();
  db.prepare("INSERT INTO race_results(race_entry_id,placing,result_status,source_record_id) VALUES('untimed-e',1,'official','src_current')").run();
  const opts={asOfInstant:'2099-09-19T12:00:00Z',includeEvidence:true};
  const card=(await getUpcomingGameLeg(env,'round_up',1)).entries[0];
  const form=(await getUpcomingLegHorseForms(env,'round_up',1,opts)).forms[0];
  assert.equal(card.recentStarts[0].raceEntryId,'untimed-e');
  assert.deepEqual(form.evidence.map(x=>x.raceEntryId),card.recentStarts.map(x=>x.raceEntryId));
  const expanded=await getUpcomingEntryFacts(env,'round_up',1,'entry_1',opts);
  assert.equal(expanded.metrics.rolling12Months.starts,4);
});

test('unlinked official starters keep distinct cards and verified start facts without creating identities',async()=>{
  const {env,db}=createTestEnv();
  const date='2099-12-19',gameId='V86_'+date+'_998_1';
  const payload={id:gameId,status:'bettable',pools:{V86:{id:gameId,status:'bettable',betType:'V86'}},
    races:Array.from({length:8},(_,i)=>({id:date+'_998_'+(i+1),date,number:i+1,distance:2140,
      scheduledStartTime:date+'T18:00:00+01:00',startMethod:'auto',status:'upcoming',
      track:{id:998,name:'Synthetic Track',countryCode:'NO'},
      starts:[1,2].map(n=>({id:date+'_998_'+(i+1)+'_'+n,number:n,postPosition:n,distance:2140,
        horse:{...(i===1&&n===2?{id:810002}:{}),name:'Declared Horse '+n,money:10000*n,age:4+n,
          statistics:{life:{starts:10,placement:{1:n,2:1,3:1}},
            years:{2099:{starts:5,placement:{1:n,2:1,3:1}}}}},
        driver:{id:0,firstName:'Declared',lastName:'Driver '+n},pools:{V86:{betDistribution:5000}}}))}))};
  const source=await archiveRawPayload(env,{sourceType:'official_provider',externalId:'game:'+gameId,
    fetchedAt:'2099-12-18T10:00:00.000Z',payload,qualityStatus:'captured_unmapped'});
  const startCount=payload.races.reduce((sum,race)=>sum+race.starts.length,0);
  for(let cursor=0;cursor<=startCount;cursor++) await normalizeCapturedOfficialGameSequential(env,source.sourceRecordId,cursor);
  const read=async leg=>(await getUpcomingGameLeg(env,gameId,leg)).entries;
  const cards=await read(1);
  assert.equal(cards.length,2);
  assert.notEqual(cards[0].raceEntryId,cards[1].raceEntryId);
  for(const [index,card] of cards.entries()){
    const n=index+1;
    assert.equal(card.horseId,null);
    assert.equal(card.driverId,null);
    assert.equal(card.horseName,'Declared Horse '+n);
    assert.equal(card.driverName,'Declared Driver '+n);
    assert.equal(card.careerEarningsSek,10000*n);
    assert.equal(card.medianEarningsPerStartSek,null,'cumulative career money is not the median of unknown individual payouts');
    assert.equal(card.careerWinRate,n/10);
    assert.equal(card.yearStats.currentYear.wins,n);
    assert.equal(card.age,4+n);
    assert.deepEqual(card.recentStarts,[]);
    assert.equal(await getUpcomingEntryFacts(env,gameId,1,card.raceEntryId),null);
  }
  assert.deepEqual((await getUpcomingLegHorseForms(env,gameId,1)).forms,[]);
  const mixed=await read(2);
  assert.equal(mixed.length,2);
  assert.ok(mixed[1].horseId);
  assert.equal(mixed[1].driverName,'Declared Driver 2');
  assert.equal((await getUpcomingLegHorseForms(env,gameId,2)).forms.length,1);
  const indexed=await getUpcomingGameLeg({DB:env.DB},gameId,1);
  assert.equal(indexed.entries.length,2);
  assert.equal(indexed.entries[0].careerWinRate,null);
  db.prepare("UPDATE race_entries SET source_start_id='unrelated' WHERE id=?").run(cards[0].raceEntryId);
  db.prepare("UPDATE race_entries SET declared_horse_name='Different' WHERE id=?").run(cards[1].raceEntryId);
  for(const card of await read(1)){
    assert.equal(card.careerEarningsSek,null);
    assert.equal(card.yearStats.currentYear,null);
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM horses').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM drivers').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_entries').get().n,16);
});
