import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestEnv } from './helpers/d1.js';
import { runDailyOfficialIncremental } from '../src/index.js';
import {
  DAILY_OFFICIAL_LOOKBACK_DAYS,
  ensureDailyOfficialHistoryJobs,
  runHistoricalBackfillStep,
  startHistoricalBackfill
} from '../src/import/official-historical-backfill.js';

function emptyCalendarResponse(url) {
  const date = url.split('/').pop();
  return new Response(JSON.stringify({ date, tracks: [], games: {} }), {
    headers: { 'content-type': 'application/json' }
  });
}

test('daily official history ensures three settled UTC dates idempotently', async () => {
  const { env, db } = createTestEnv();
  const first = await ensureDailyOfficialHistoryJobs(env, '2099-04-11T04:30:00Z');
  const second = await ensureDailyOfficialHistoryJobs(env, '2099-04-11T04:30:00Z');

  assert.equal(DAILY_OFFICIAL_LOOKBACK_DAYS, 3);
  assert.equal(first.lookbackDays, 3);
  assert.deepEqual(first.jobs.map((job) => job.start_date), ['2099-04-10', '2099-04-09', '2099-04-08']);
  assert.deepEqual(second.jobs.map((job) => job.id), first.jobs.map((job) => job.id));
  assert.deepEqual(first.continuationJobs, []);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM historical_backfill_jobs`).get().n, 3);
});

test('automatic official history processes recent one-day jobs before the long historical backfill', async () => {
  const { env } = createTestEnv();
  const longJob = await startHistoricalBackfill(env, '2099-04-01', '2099-04-07');
  const daily = await ensureDailyOfficialHistoryJobs(env, '2099-04-11T04:30:00Z');
  const fetchImpl = async (url) => {
    if (url.includes('/calendar/day/')) return emptyCalendarResponse(url);
    throw new Error(`unexpected URL ${url}`);
  };

  const first = await runHistoricalBackfillStep(env, null, { fetchImpl });
  const second = await runHistoricalBackfillStep(env, null, { fetchImpl });
  const third = await runHistoricalBackfillStep(env, null, { fetchImpl });
  const fourth = await runHistoricalBackfillStep(env, null, { fetchImpl });

  assert.equal(first.jobId, daily.jobs[0].id);
  assert.equal(second.jobId, daily.jobs[1].id);
  assert.equal(third.jobId, daily.jobs[2].id);
  assert.equal(first.status, 'completed');
  assert.equal(second.status, 'completed');
  assert.equal(third.status, 'completed');
  assert.equal(fourth.jobId, longJob.id);
  assert.equal(fourth.status, 'completed');
});

test('morning official budget is shared across all recent daily jobs', () => {
  const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function runDailyOfficialIncremental');
  const end = source.indexOf('async function runDailyXlabsIncremental', start);
  assert.ok(start >= 0 && end > start);
  const body = source.slice(start, end);
  assert.match(body, /const active = new Set/);
  assert.match(body, /while \(remaining > 0 && active\.size > 0\)/);
  assert.match(body, /for \(const job of orderedJobs\)/);
  assert.doesNotMatch(body, /for \(const job of orderedJobs\) \{\s*while \(remaining > 0\)/);
});

test('morning daily jobs isolate a failure to its own bounded date', () => {
  const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const officialStart = source.indexOf('async function runDailyOfficialIncremental');
  const xlabsStart = source.indexOf('async function runDailyXlabsIncremental');
  const scheduledStart = source.indexOf('export async function handleScheduled');
  assert.ok(officialStart >= 0 && xlabsStart > officialStart && scheduledStart > xlabsStart);
  const officialBody = source.slice(officialStart, xlabsStart);
  const xlabsBody = source.slice(xlabsStart, scheduledStart);
  assert.match(officialBody, /catch \(error\)[\s\S]*active\.delete\(job\.id\)[\s\S]*failures\.push\(error\)/);
  assert.match(officialBody, /bounded official daily batch\(es\) failed/);
  assert.match(xlabsBody, /catch \(error\)[\s\S]*failures\.push\(error\)/);
  assert.match(xlabsBody, /bounded X-Labs daily batch\(es\) failed/);
});

test('morning scheduler pins official and X-Labs work to daily job ids only', () => {
  const wrangler = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(wrangler.triggers?.crons, ['15 5 * * *', '45 5 * * *', '*/5 6-10 * * *']);

  const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const officialIndex = source.indexOf("official_daily_incremental");
  const settlementIndex = source.indexOf("post_race_settlement");
  const xlabsIndex = source.indexOf("xlabs_daily_incremental");
  assert.ok(officialIndex >= 0);
  assert.ok(settlementIndex > officialIndex);
  assert.ok(xlabsIndex > settlementIndex);
  assert.match(source, /runBatch\(env, job\.id\)/);
  assert.match(source, /runXlabsBackfillBatch\(env, job\.id(?:,\s*\{|\))/);
  assert.doesNotMatch(source, /30 4 \* \* \*/);
});

test('daily continuation rotates older daily jobs and excludes failed, leased and manual jobs', async () => {
  const { env, db } = createTestEnv();
  const scheduled = '2099-04-11T04:30:00Z';
  async function old(date, created, lastRun, patch = {}) {
    const job = await startHistoricalBackfill(env, date, date);
    db.prepare(`UPDATE historical_backfill_jobs SET created_at=?, last_run_at=?,
      status=?, lease_until=? WHERE id=?`).run(created, lastRun, patch.status || 'running', patch.lease || null, job.id);
    return job.id;
  }
  const first = await old('2099-04-04', '2099-04-05 04:30:00', '2099-04-06T04:30:00Z');
  const second = await old('2099-04-03', '2099-04-04 04:30:00', '2099-04-07T04:30:00Z');
  await old('2099-04-01', '2099-04-07 04:30:00', null); // manual outside the window
  await old('2099-04-02', '2099-04-03 04:30:00', null, { status: 'failed' });
  await old('2099-04-05', '2099-04-06 04:30:00', null, { lease: '2099-04-11T04:40:00Z' });
  await old('2099-04-06', '2099-04-07 04:30:00', null, { status: 'completed' });
  const long = await startHistoricalBackfill(env, '2099-03-01', '2099-03-31');
  db.prepare("UPDATE historical_backfill_jobs SET created_at='2099-04-01 04:30:00' WHERE id=?").run(long.id);
  const daily = await ensureDailyOfficialHistoryJobs(env, scheduled);
  assert.deepEqual(daily.continuationJobs.map(job => job.id), [first]);
  db.prepare("UPDATE historical_backfill_jobs SET last_run_at='2099-04-11T04:30:00Z' WHERE id=?").run(first);
  const rotated = await ensureDailyOfficialHistoryJobs(env, scheduled);
  assert.deepEqual(rotated.continuationJobs.map(job => job.id), [second]);

  const calls = [];
  const result = await runDailyOfficialIncremental(env, scheduled, async (_env, id) => {
    calls.push(id);
    return { status: 'running', done: false, results: [] };
  });
  assert.deepEqual(calls, [daily.jobs[0].id, second, daily.jobs[2].id]);
  assert.equal(result.batchCount, 3);
  assert.equal(result.maxBatches, 3);
  assert.deepEqual(result.continuationJobIds, [second]);
  assert.deepEqual(result.processedJobIds, calls);
  assert.deepEqual(result.jobIds, daily.jobs.map(job => job.id));
});

test('older continuation failure remains isolated and never expands the three-batch budget', async () => {
  const { env, db } = createTestEnv();
  const scheduled = '2099-04-11T04:30:00Z';
  const old = await startHistoricalBackfill(env, '2099-04-07', '2099-04-07');
  db.prepare("UPDATE historical_backfill_jobs SET created_at='2099-04-08 04:30:00' WHERE id=?").run(old.id);
  const daily = await ensureDailyOfficialHistoryJobs(env, scheduled);
  const calls = [];
  await assert.rejects(runDailyOfficialIncremental(env, scheduled, async (_env, id) => {
    calls.push(id);
    if (id === old.id) throw new Error('test failure');
    return { status: 'running', done: false };
  }), /1 bounded official daily batch\(es\) failed/);
  assert.deepEqual(calls, [daily.jobs[0].id, old.id, daily.jobs[2].id]);
});
