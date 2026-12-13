import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { startV75Backfill, stepV75Backfill, getV75Backfill, v75RoundRecoveryCoverage,
  hasVerifiedV75PreRaceMarketCoverage } from '../src/import/v75-backfill.js';
import worker from '../src/worker-v079.js';

const DATE = '2099-01-02';
const NOW = '2099-01-03T12:00:00Z';
const GAME = `V75_${DATE}_7_5`;

function race(number) {
  return {
    id: `${DATE}_7_${number}`, date: DATE, number, distance: 1000, startMethod: 'auto', sport: 'trot',
    name: `Synthetic recovery race ${number}`, status: 'results',
    scheduledStartTime: `${DATE}T15:${String(number).padStart(2, '0')}:00`,
    startTime: `${DATE}T15:${String(number).padStart(2, '0')}:20`,
    track: { id: 7, name: 'Synthetic Recovery Track', countryCode: 'NO' },
    starts: [1, 2].map(start => ({
      id: `${DATE}_7_${number}_${start}`, number: start, postPosition: start, distance: 1000, scratched: false,
      horse: { id: 980000 + number * 10 + start, name: `Synthetic recovery horse ${number}-${start}`,
        age: 5, sex: 'gelding', money: 120000, startPoints: 1500,
        trainer: { id: 970000 + start, firstName: 'Synthetic', lastName: `Trainer ${start}` } },
      driver: { id: 960000 + start, firstName: 'Synthetic', lastName: `Driver ${start}` },
      pools: { V75: { betDistribution: start === 1 ? 6000 : 4000 }, vinnare: { odds: start === 1 ? 200 : 300 } },
      result: { place: start, finishOrder: start, kmTime: { minutes: 1, seconds: 12, tenths: start },
        prizeMoney: start === 1 ? 10000 : 5000, finalOdds: start === 1 ? 2 : 3 }
    }))
  };
}

function game() {
  return { id: GAME, '@type': '.Game', status: 'results',
    pools: { V75: { id: GAME, status: 'results', betType: 'V75', turnover: 100000000, systemCount: 1000,
      result: { payouts: { 7: { payout: 1000000, systems: 2 }, 6: { payout: 25000, systems: 40 },
        5: { payout: 2000, systems: 500 } } } } },
    races: Array.from({ length: 7 }, (_, index) => race(index + 5)) };
}

function telemetry(number) {
  return Array.from({ length: 12 }, (_, index) => ({
    trackId: 7, raceNumber: number, timestamp: new Date(Date.UTC(2099, 0, 2, 15, number, index * 10)).toISOString(),
    targets: [1, 2].map(start => ({ number: start, posX: index * (start === 1 ? 100 : 101), posY: 0,
      distanceToFinish: Math.max(0, 1100 - index * 100) }))
  }));
}

function fetcher(requested, { unavailableXlabs = false, failGames = false, notFinal = false } = {}) {
  return async urlValue => {
    const url = new URL(urlValue);
    requested.push(`${url.host}${url.pathname}`);
    const json = body => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (url.pathname.includes('/calendar/day/')) {
      const date = url.pathname.split('/').at(-1);
      return json({ date, tracks:date===DATE ? [{ id:7, sport:'trot', races:game().races.map(item=>({ id:item.id })) }] : [], games: date === DATE ? {
        V75: [{ id: GAME, races: game().races.map(item => item.id) }]
      } : {} });
    }
    if (url.pathname.includes('/games/')) {
      if (failGames) return new Response('synthetic unavailable', { status: 503, headers: { 'retry-after': '300' } });
      const payload = game();
      if (notFinal) payload.status = 'bettable';
      return json(payload);
    }
    if (url.pathname.includes('/races/')) return json(race(Number(url.pathname.split('_').at(-1))));
    if (url.host === 'kmtid.atgx.se') {
      if (unavailableXlabs) return new Response('synthetic missing telemetry', { status: 404 });
      if (/^\/\d{6}\/?$/.test(url.pathname)) return new Response(
        '<html><head><script src="js/calculate.js"></script><script src="js/main.js"></script></head><body>Synthetic</body></html>',
        { headers: { 'content-type': 'text/html' } });
      if (url.pathname.endsWith('calculate.js')) return new Response(
        "function parseData(path) { const fileName = '1' + monthString + dayString + trackNumber + raceNumberString + '.json'; $.getJSON(path + fileName); }",
        { headers: { 'content-type': 'application/javascript' } });
      if (url.pathname.endsWith('main.js')) return new Response("parseData('json/');", { headers: { 'content-type': 'application/javascript' } });
      if (url.pathname.endsWith('.json')) return json(telemetry(Number(url.pathname.match(/(\d{2})\.json$/)[1])));
    }
    throw new Error(`unexpected synthetic request ${url.host}${url.pathname}`);
  };
}

async function finish(env, id, fetchImpl, now = NOW) {
  let state;
  for (let count = 0; count < 100; count += 1) {
    state = await stepV75Backfill(env, id, { fetchImpl, now });
    assert.ok(!['failed', 'waiting', 'busy'].includes(state.status), `unexpected ${state.status}: ${state.phase}: ${state.last_error}`);
    if (state.done) return state;
  }
  assert.fail(`recovery did not complete: ${state?.phase}`);
}

const zeroSnapshotCounts = () => ({ horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0, skippedUnmapped: 0 });

async function reachSnapshots(env) {
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const fetchImpl = fetcher([], { unavailableXlabs: true });
  for (let count = 0; count < 20; count++) {
    const state = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
    assert.equal(state.status, 'running');
    if (state.phase === 'snapshots') return { job, state, fetchImpl };
  }
  assert.fail('synthetic recovery did not reach snapshots');
}

test('V75 snapshot recovery accepts bounded pages before finalization and clears page state after the round', async () => {
  const { env, db, d1Metrics } = createTestEnv();
  const { job, state, fetchImpl } = await reachSnapshots(env);
  const sourceId = state.game_source_record_id;
  assert.equal(state.start_points_cursor, 0);
  assert.equal(state.snapshot_cursor, 0);
  assert.deepEqual(JSON.parse(state.snapshot_counts_json), zeroSnapshotCounts());
  const before = d1Metrics.statements;
  const first = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
  assert.equal(first.phase, 'snapshots');
  assert.equal(first.snapshot_cursor, 8);
  assert.equal(first.snapshotsComplete, false);
  assert.ok(d1Metrics.statements - before < 100, 'one snapshot request must stay bounded');
  assert.deepEqual(JSON.parse(first.snapshot_counts_json), { ...zeroSnapshotCounts(), horseProfiles: 8 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM horse_profile_snapshots WHERE source_record_id=?').get(sourceId).n, 8);
  assert.notEqual(db.prepare('SELECT status FROM official_snapshot_source_sync WHERE source_record_id=?').get(sourceId)?.status, 'complete');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM game_round_final_results').get().n, 0);

  const second = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
  assert.equal(second.phase, 'finalize');
  assert.equal(second.snapshot_cursor, 14);
  assert.equal(second.snapshotsComplete, true);
  assert.deepEqual(JSON.parse(second.snapshot_counts_json), { ...zeroSnapshotCounts(), horseProfiles: 14 });
  assert.equal(db.prepare('SELECT status FROM official_snapshot_source_sync WHERE source_record_id=?').get(sourceId).status, 'complete');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM official_snapshot_observations WHERE source_record_id=?').get(sourceId).n, 14);
  const completed = await finish(env, job.id, fetchImpl);
  assert.equal(completed.processed_rounds, 1);
  assert.equal(completed.start_points_cursor, 0);
  assert.equal(completed.snapshot_cursor, 0);
  assert.deepEqual(JSON.parse(completed.snapshot_counts_json), zeroSnapshotCounts());
});

for (const interruption of ['partial_fact_write', 'page_checkpoint', 'final_page_checkpoint']) {
  test(`V75 snapshot recovery safely replays after ${interruption} without advancing its accepted cursor`, async () => {
    const { env, db } = createTestEnv();
    const { job, state, fetchImpl } = await reachSnapshots(env);
    const sourceId = state.game_source_record_id;
    const accepted = interruption === 'final_page_checkpoint'
      ? await stepV75Backfill(env, job.id, { now: NOW, fetchImpl }) : state;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    let injected = false, profileWrites = 0;
    env.DB.prepare = sql => {
      const statement = originalPrepare(sql);
      if (!injected && ((interruption === 'partial_fact_write' && /INSERT OR IGNORE INTO horse_profile_snapshots/.test(sql))
        || (interruption !== 'partial_fact_write' && /UPDATE v75_backfill_jobs SET\s+snapshot_cursor=\?/.test(sql)))) {
        const run = statement.run.bind(statement);
        statement.run = async () => {
          if (interruption !== 'partial_fact_write') {
            injected = true;
            throw new Error('synthetic interrupted checkpoint');
          }
          const result = await run();
          if (++profileWrites === 3) {
            injected = true;
            throw new Error('synthetic interruption after a persisted fact');
          }
          return result;
        };
      }
      return statement;
    };
    const waiting = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
    env.DB.prepare = originalPrepare;
    assert.equal(injected, true);
    assert.equal(waiting.status, 'waiting');
    assert.equal(waiting.phase, 'snapshots');
    assert.equal(waiting.snapshot_cursor, accepted.snapshot_cursor);
    assert.deepEqual(JSON.parse(waiting.snapshot_counts_json), JSON.parse(accepted.snapshot_counts_json));
    assert.equal(waiting.normalize_cursor, state.normalize_cursor);
    assert.equal(waiting.game_source_record_id, sourceId);
    assert.equal(waiting.processed_rounds, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM horse_profile_snapshots WHERE source_record_id=?').get(sourceId).n,
      interruption === 'partial_fact_write' ? 3 : interruption === 'page_checkpoint' ? 8 : 14);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM game_round_final_results').get().n, 0);
    const resumed = await stepV75Backfill(env, job.id, { now: '2099-01-03T12:10:00Z', fetchImpl });
    assert.equal(resumed.status, 'running');
    assert.equal(resumed.snapshot_cursor, 8);
    assert.equal(resumed.phase, interruption === 'final_page_checkpoint' ? 'finalize' : 'snapshots');
    assert.deepEqual(JSON.parse(resumed.snapshot_counts_json), {
      ...zeroSnapshotCounts(), horseProfiles: interruption === 'final_page_checkpoint' ? 14 : 8
    });
    const completed = await finish(env, job.id, fetchImpl, '2099-01-03T12:10:00Z');
    assert.equal(completed.processed_rounds, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM horse_profile_snapshots WHERE source_record_id=?').get(sourceId).n, 14);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM official_snapshot_observations WHERE source_record_id=?').get(sourceId).n, 14);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
}

test('V75 recovery imports foreign seven-leg rounds, full results, closing market, payouts and available X-Labs', async () => {
  const { env, db } = createTestEnv();
  const requested = [];
  const initial = await startV75Backfill(env, '2099-01-01', DATE, { now: NOW });
  const completed = await finish(env, initial.id, fetcher(requested));
  assert.equal(completed.processed_dates, 2);
  assert.equal(completed.processed_rounds, 1);
  assert.equal(completed.xlabs_unavailable_dates, 0);
  assert.equal(completed.xlabs_unavailable_races, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_legs').get().n, 7);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries').get().n, 14);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_results').get().n, 14);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM xlabs_data').get().n, 14);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM xlabs_intervals').get().n > 0);
  const final = db.prepare('SELECT * FROM game_round_final_results').get();
  assert.equal(JSON.parse(final.payouts_json)['7'].payoutSek, 10000);
  assert.equal((await v75RoundRecoveryCoverage(env, GAME, final.source_record_id)).complete, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM v75_backfill_rounds').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_source_sync WHERE status=\'complete\'').get().n, 1);
  assert.equal(requested.filter(path => path.includes('/games/')).length, 1);
  assert.equal(requested.filter(path => path.includes('/races/')).length, 7);
  const marketTimes = db.prepare(`SELECT COUNT(*) AS n FROM betting_snapshots bs
    JOIN source_records sr ON sr.id=bs.source_record_id WHERE bs.captured_at<>sr.fetched_at`).get().n;
  assert.equal(marketTimes, 0, 'capture times must never be backdated to the recovered race');
  const before = db.prepare('SELECT COUNT(*) AS n FROM source_records').get().n;
  assert.equal((await startV75Backfill(env, '2099-01-01', DATE, { now: NOW })).id, initial.id);
  const replay = await stepV75Backfill(env, initial.id, { now: NOW, fetchImpl: async () => assert.fail('completed job fetched again') });
  assert.equal(replay.status, 'completed');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM source_records').get().n, before);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('V75 recovery reports unavailable telemetry without inventing measurements', async () => {
  const { env, db } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const completed = await finish(env, job.id, fetcher([], { unavailableXlabs: true }));
  assert.equal(completed.processed_rounds, 1);
  assert.equal(completed.xlabs_unavailable_dates, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM xlabs_data').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_results').get().n, 14);
});

test('recovery pre-race coverage requires the trusted cutoff, timely official source and exact leg', async () => {
  const { env, db } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  await finish(env, job.id, fetcher([], { unavailableXlabs: true }));
  const finalSource = db.prepare('SELECT source_record_id FROM game_round_final_results').get().source_record_id;
  db.prepare('UPDATE game_rounds SET bet_stop_at=? WHERE id=?').run(`${DATE}T13:55:00Z`, GAME);
  db.prepare('UPDATE betting_snapshots SET captured_at=?').run(`${DATE}T13:50:00Z`);
  db.prepare('UPDATE source_records SET fetched_at=? WHERE id=?').run(NOW, finalSource);
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), false, 'a late source cannot be backdated into pre-race coverage');
  db.prepare('UPDATE source_records SET fetched_at=? WHERE id=?').run(`${DATE}T13:50:00Z`, finalSource);
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), true);
  db.prepare('UPDATE betting_snapshots SET captured_at=?').run(`${DATE}T13:57:00Z`);
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), false, 'the earlier betting stop precedes the first race');
  db.prepare('UPDATE betting_snapshots SET captured_at=?').run(`${DATE}T13:50:00Z`);
  db.prepare('UPDATE betting_snapshots SET leg_number=8 WHERE leg_number=1').run();
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), false, 'wrong leg attribution is not coverage');
  db.prepare('UPDATE betting_snapshots SET leg_number=1 WHERE leg_number=8').run();
  db.prepare("UPDATE source_records SET quality_status='captured_unmapped' WHERE id=?").run(finalSource);
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), false, 'unverified raw capture is not normalized evidence');
  db.prepare("UPDATE source_records SET quality_status='normalized_verified_subset' WHERE id=?").run(finalSource);
  db.prepare('UPDATE game_rounds SET bet_stop_at=NULL,scheduled_start_at=NULL WHERE id=?').run(GAME);
  db.prepare('UPDATE races SET scheduled_start_at=NULL WHERE id IN (SELECT race_id FROM game_legs WHERE game_round_id=? AND leg_number=1)').run(GAME);
  assert.equal(await hasVerifiedV75PreRaceMarketCoverage(env, GAME), false, 'a later leg cannot invent the missing cutoff');
});

test('V75 recovery keeps a failed checkpoint resumable and prevents concurrent overlapping ranges', async () => {
  const { env, db } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  await assert.rejects(() => startV75Backfill(env, '2099-01-01', DATE, { now: NOW }), /another V75 recovery/);
  const failedFetch = fetcher([], { failGames: true });
  await stepV75Backfill(env, job.id, { now: NOW, fetchImpl: failedFetch });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await stepV75Backfill(env, job.id, { now: new Date(Date.parse(NOW) + attempt * 600_000).toISOString(), fetchImpl: failedFetch });
  }
  assert.equal((await getV75Backfill(env, job.id)).status, 'failed');
  assert.equal((await getV75Backfill(env, job.id)).phase, 'game');
  await startV75Backfill(env, DATE, DATE, { resume: true, now: '2099-01-03T13:00:00Z' });
  db.prepare("UPDATE v75_backfill_jobs SET lease_token='other-worker',lease_until='2099-01-03T14:00:00Z' WHERE id=?").run(job.id);
  assert.equal((await stepV75Backfill(env, job.id, { now: NOW })).status, 'busy');
  db.prepare('UPDATE v75_backfill_jobs SET lease_token=NULL,lease_until=NULL WHERE id=?').run(job.id);
  const completed = await finish(env, job.id, fetcher([], { unavailableXlabs: true }), '2099-01-03T13:00:00Z');
  assert.equal(completed.processed_rounds, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_rounds').get().n, 1);
});

test('V75 recovery waits for final results and rejects unsupported dates', async () => {
  const { env } = createTestEnv();
  await assert.rejects(() => startV75Backfill(env, '2026-11-27', '2026-11-28', { now: NOW }), /older V75 rules/);
  await assert.rejects(() => startV75Backfill(env, DATE, '2099-01-04', { now: NOW }), /future dates/);
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const fetchImpl = fetcher([], { notFinal: true });
  await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
  const waiting = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.reason, 'official_game_not_final');
  assert.equal(waiting.processed_rounds, 0);
  assert.equal(waiting.done, false);
});

test('V75 backfill routes require admin authentication through the deployed Worker chain', async () => {
  const { env } = createTestEnv();
  for (const [method, path] of [['POST','start'],['POST','step'],['GET','status']]) {
    const response = await worker.fetch(new Request(`https://synthetic.example/v1/v75/backfill/${path}`, { method }), env, {});
    assert.equal(response.status, 401);
  }
  const request = new Request('https://synthetic.example/v1/v75/backfill/start', {
    method: 'POST', headers: { authorization: `Bearer ${env.ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ start_date: '2026-11-28', end_date: '2026-11-28' })
  });
  assert.equal((await worker.fetch(request, env, {})).status, 201);
});

test('V75 recovery refreshes an unpublished calendar instead of recording an empty date', async () => {
  const { env } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const waiting = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl: async () => new Response(JSON.stringify({
    date: DATE, tracks: [], games: { V75: [{ status: 'scheduled', races: [] }] }
  }), { headers: { 'content-type': 'application/json' } }) });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.reason, 'official_calendar_not_published');
  assert.equal(waiting.processed_dates, 0);
  assert.equal(waiting.calendar_source_record_id, null);
  const completed = await finish(env, job.id, fetcher([], { unavailableXlabs: true }), '2099-01-03T12:10:00Z');
  assert.equal(completed.processed_rounds, 1);
});

test('V75 recovery reacquires incomplete final payout facts on its next retry', async () => {
  const { env, db } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const requests = [];
  const completeFetch = fetcher(requests, { unavailableXlabs: true });
  const partialFetch = async url => {
    if (new URL(url).pathname.includes('/games/')) {
      const partial = game();
      delete partial.pools.V75.result.payouts['5'];
      return new Response(JSON.stringify(partial), { headers: { 'content-type': 'application/json' } });
    }
    return completeFetch(url);
  };
  await stepV75Backfill(env, job.id, { now: NOW, fetchImpl: partialFetch });
  const waiting = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl: partialFetch });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.reason, 'official_final_details_pending');
  assert.equal(waiting.refresh_game, 1);
  const complete = await finish(env, job.id, completeFetch, '2099-01-03T12:10:00Z');
  assert.equal(complete.processed_rounds, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_records WHERE external_id=?").get(`game:${GAME}`).n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_rounds').get().n, 1);
});

test('V75 recovery reloads the phase after acquiring a lease', async () => {
  const { env, db } = createTestEnv();
  const job = await startV75Backfill(env, DATE, DATE, { now: NOW });
  const originalPrepare = env.DB.prepare.bind(env.DB);
  let raced = false;
  env.DB.prepare = sql => {
    const statement = originalPrepare(sql);
    if (sql.includes('UPDATE v75_backfill_jobs SET lease_token=?') && !raced) {
      const run = statement.run.bind(statement);
      statement.run = async () => {
        raced = true;
        // Simulate another request committing the empty-date discovery between
        // this request's first read and its lease acquisition.
        db.prepare("UPDATE v75_backfill_jobs SET phase='advance' WHERE id=?").run(job.id);
        return run();
      };
    }
    return statement;
  };
  const completed = await stepV75Backfill(env, job.id, { now: NOW, fetchImpl: async () => assert.fail('stale calendar phase executed') });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.processed_dates, 1);
});
