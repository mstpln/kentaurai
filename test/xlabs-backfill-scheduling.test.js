import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import {
  ensureDailyXlabsJob,
  ensureRecentDailyXlabsJobs,
  ensureXlabsDailyDateJob,
  runXlabsBackfillBatch,
  runXlabsBackfillStep,
  startXlabsBackfill
} from '../src/import/xlabs-backfill.js';

const DATE = '2099-01-02';

test('a deferred daily X-Labs job does not starve a ready historical job', async () => {
  const { env, db } = createTestEnv();
  const daily = await ensureDailyXlabsJob(env, '2099-01-03T04:30:00.000Z');
  const historical = await startXlabsBackfill(env, DATE, DATE);
  db.prepare(`INSERT INTO historical_backfill_jobs
    (id,start_date,end_date,next_date,status)
    VALUES ('official_gate',?,?,?,'running')`).run(DATE, DATE, '2099-01-01');

  const batch = await runXlabsBackfillBatch(env);
  assert.equal(batch.stepCount, 1);
  const first = batch.results[0];
  assert.equal(first.jobId, daily.id);
  assert.equal(first.status, 'waiting_for_official_live');
  assert.equal(first.reason, 'calendar_missing');
  assert.ok(first.retryAfter);

  const second = await runXlabsBackfillStep(env);
  assert.equal(second.jobId, historical.id);
  assert.equal(second.scope, 'historical_all');
  assert.equal(second.status, 'completed');
  assert.equal(second.done, true);
});

test('recent automatic X-Labs catch-up creates only the previous three daily jobs newest first', async () => {
  const { env } = createTestEnv();
  const result = await ensureRecentDailyXlabsJobs(env, '2099-01-05T05:15:00.000Z', 3);

  assert.equal(result.lookbackDays, 3);
  assert.deepEqual(
    result.jobs.map((job) => [job.scope, job.start_date, job.end_date]),
    [
      ['daily_v85_v86', '2099-01-04', '2099-01-04'],
      ['daily_v85_v86', '2099-01-03', '2099-01-03'],
      ['daily_v85_v86', '2099-01-02', '2099-01-02']
    ]
  );
  assert.deepEqual(result.continuationJobs, []);
});

test('daily continuation is bounded to one established old job and excludes historical, empty, deferred and leased work', async () => {
  const { env, db } = createTestEnv();
  const now = '2099-01-10T05:15:00.000Z';
  const established = await ensureXlabsDailyDateJob(env, '2099-01-01');
  await ensureXlabsDailyDateJob(env, '2099-01-02');
  const historical = await startXlabsBackfill(env, '2098-12-01', '2099-01-01');
  const secondEstablished = await ensureXlabsDailyDateJob(env, '2098-12-31');
  db.prepare('UPDATE xlabs_backfill_jobs SET processed_races=3,next_race_index=3 WHERE id IN (?,?)')
    .run(established.id, historical.id);
  db.prepare("UPDATE xlabs_backfill_jobs SET processed_races=1,last_run_at='2099-01-09T05:15:00Z' WHERE id=?")
    .run(secondEstablished.id);
  const first = await ensureRecentDailyXlabsJobs(env, now);
  assert.deepEqual(first.continuationJobs.map(job => job.id), [established.id]);
  assert.equal(first.continuationJobs[0].scope, 'daily_v85_v86');
  assert.equal(first.continuationJobs[0].next_race_index, 3);
  assert.equal('lease_token' in first.continuationJobs[0], false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM xlabs_backfill_jobs').get().n, 7,
    'continuation must not create dates outside the recent discovery window');
  db.prepare("UPDATE xlabs_backfill_jobs SET status='completed' WHERE id=?").run(secondEstablished.id);

  db.prepare("UPDATE xlabs_backfill_jobs SET retry_after='2099-01-11T00:00:00Z' WHERE id=?").run(established.id);
  assert.deepEqual((await ensureRecentDailyXlabsJobs(env, now)).continuationJobs, []);
  db.prepare("UPDATE xlabs_backfill_jobs SET retry_after=NULL,lease_token='other-worker',lease_until='2099-01-11T00:00:00Z' WHERE id=?").run(established.id);
  assert.deepEqual((await ensureRecentDailyXlabsJobs(env, now)).continuationJobs, []);
  db.prepare("UPDATE xlabs_backfill_jobs SET lease_until='2099-01-09T00:00:00Z' WHERE id=?").run(established.id);
  assert.deepEqual((await ensureRecentDailyXlabsJobs(env, now)).continuationJobs.map(job => job.id), [established.id]);
  db.prepare("UPDATE xlabs_backfill_jobs SET status='failed',lease_token=NULL,lease_until=NULL WHERE id=?").run(established.id);
  assert.deepEqual((await ensureRecentDailyXlabsJobs(env, now)).continuationJobs, []);
});

test('daily continuation probes normalized sources by exact external identity', async () => {
  const { env, db } = createTestEnv();
  const prepare = env.DB.prepare.bind(env.DB);
  let plan = [];
  env.DB.prepare = sql => {
    const statement = prepare(sql);
    if (!sql.includes('SELECT j.* FROM xlabs_backfill_jobs')) return statement;
    return { bind(...bindings) {
      plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...bindings).map(row => row.detail);
      return statement.bind(...bindings);
    } };
  };
  await ensureRecentDailyXlabsJobs(env, '2099-01-10T05:15:00Z');
  assert.ok(plan.some(detail => /SEARCH sr.*source_type=\?.*external_id=\?/.test(detail)), plan.join('\n'));
});

test('exact-date X-Labs recovery reopens a completed daily job when a newly settled saved round adds eligible races', async () => {
  const { env, db } = createTestEnv();
  const date='2099-01-05';
  const round='V85_2099-01-05_7_1';
  db.prepare("INSERT INTO tracks (id,canonical_name,country_code) VALUES ('xtrack','X Park','SE')").run();
  db.prepare("INSERT INTO track_external_ids (track_id,source_type,external_id) VALUES ('xtrack','official','7')").run();
  db.prepare("INSERT INTO game_rounds (id,game_type,round_date) VALUES (?,'V85',?)").run(round,date);
  db.prepare("INSERT INTO systems (id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at) VALUES ('xsys',?,'main',200,1,3,?)").run(round,date+'T10:00:00Z');
  db.prepare("INSERT INTO horses (id,canonical_name) VALUES ('xh','X Horse')").run();
  for(let leg=1;leg<=8;leg++){
    const raceId=date+'_7_'+leg;
    const entryId='xe'+leg;
    db.prepare("INSERT INTO races (id,track_id,race_date,race_number) VALUES (?,'xtrack',?,?)").run(raceId,date,leg);
    db.prepare("INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES (?,?,?)").run(round,leg,raceId);
    db.prepare("INSERT INTO race_entries (id,race_id,horse_id,start_number) VALUES (?,?, 'xh',1)").run(entryId,raceId);
    db.prepare("INSERT INTO race_results (race_entry_id,placing,result_status) VALUES (?,1,'official')").run(entryId);
  }
  const first=await ensureXlabsDailyDateJob(env,date);
  db.prepare("UPDATE xlabs_backfill_jobs SET status='completed',next_date='2099-01-04',processed_races=0 WHERE id=?").run(first.id);
  const reopened=await ensureXlabsDailyDateJob(env,date);
  assert.equal(reopened.status,'running');
  assert.equal(reopened.next_date,date);
  assert.equal(reopened.next_race_index,0);
});
