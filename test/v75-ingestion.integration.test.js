import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { buildGameUrl, captureGame, captureRace } from '../src/provider/official.js';
import {
  activeGameIdsFromCalendar, supportedGameIdsFromCalendar,
  captureUpcomingOfficialGames, normalizeNextPendingOfficialGame,
  selectPendingOfficialGameSource
} from '../src/import/official-live-scheduled.js';
import { validateOfficialGamePayload, normalizeOfficialGame } from '../src/import/official-live.js';
import { normalizeCapturedOfficialGameSequential } from '../src/import/official-live-sequential.js';
import { verifyCapturedOfficialNormalization } from '../src/routes/official-verification.js';
import { ensureRecentDailyXlabsJobs, ensureXlabsDailyDateJob, runXlabsBackfillStep } from '../src/import/xlabs-backfill.js';
import { historicalGameTypesForRace } from '../src/import/official-historical-backfill.js';
import { normalizeCapturedOfficialRace } from '../src/import/official-historical-race.js';
import { loadMarketDeadlineV3, loadVerifiedMarketRowsV3 } from '../src/analysis-market-pack-v3.js';
import { listUpcomingGames } from '../src/routes/upcoming-games.js';

const DATE = '2099-06-19';
const PREVIOUS_DAY = '2099-06-18';

function syntheticGame(type = 'V75', date = DATE) {
  const id = `${type}_${date}_99_5`;
  return {
    id, type, status: 'bettable',
    pools: { [type]: { id, betType: type, status: 'bettable', turnover: 500000, timestamp: `${date} 08:00:00` } },
    races: Array.from({ length: ['V75','GS75'].includes(type) ? 7 : 8 }, (_, index) => {
      const number = index + 5;
      const raceId = `${date}_99_${number}`;
      return {
        id: raceId, date, number, distance: 2140, startMethod: 'auto', sport: 'trot',
        scheduledStartTime: `${date}T15:${String(index * 5).padStart(2, '0')}:00`,
        track: { id: 99, name: 'Synthetic V75 Park', countryCode: 'SE' },
        starts: [1, 2].map(startNumber => ({
          id: `${raceId}_${startNumber}`, number: startNumber, postPosition: startNumber, distance: 2140,
          horse: {
            id: 990000 + number * 10 + startNumber, name: `Synthetic Horse ${number}-${startNumber}`,
            trainer: { id: 980000 + number * 10 + startNumber, firstName: 'Synthetic', lastName: `Trainer ${number}-${startNumber}` },
            shoes: { reported: true, front: { hasShoe: true }, back: { hasShoe: true } },
            sulky: { reported: true, type: { code: 'VA', text: 'Vanlig' } }
          },
          driver: { id: 970000 + number * 10 + startNumber, firstName: 'Synthetic', lastName: `Driver ${number}-${startNumber}` },
          pools: { [type]: { betDistribution: startNumber === 1 ? 6000 : 4000 }, vinnare: { odds: 250 }, plats: { minOdds: 110, maxOdds: 140 } }
        }))
      };
    })
  };
}

function calendarFor(games, date = DATE) {
  return {
    date,
    tracks: [{ id:99, sport:'trot', races:games.flatMap(game=>game.races.map(race=>({id:race.id})))
      .filter((race,index,all)=>all.findIndex(item=>item.id===race.id)===index) }],
    games: Object.fromEntries(games.map(game => [game.type, [{ id: game.id, status: game.status, races: game.races.map(race => race.id) }]]))
  };
}

function response(payload) {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

async function captureV75(env) {
  const game = syntheticGame();
  const calls = [];
  const result = await captureUpcomingOfficialGames(env, `${PREVIOUS_DAY}T05:15:00Z`, {
    includeToday: false, daysAhead: 1,
    fetchImpl: async url => {
      calls.push(url);
      if (url.endsWith(`/calendar/day/${DATE}`)) return response(calendarFor([game]));
      if (url.endsWith(`/games/${game.id}`)) return response(game);
      throw new Error('unexpected synthetic provider request');
    }
  });
  return { game, result, calls };
}

async function completePending(env) {
  let result;
  for (let attempt = 0; attempt < 4; attempt++) {
    result = await normalizeNextPendingOfficialGame(env, { maxSteps: 12 });
    if (result.status === 'completed_source') return result;
  }
  assert.fail('synthetic game did not normalize within its bounded entry count');
}

test('V75 official IDs enforce the relaunch date without narrowing ordinary race-history membership', () => {
  assert.match(buildGameUrl({}, 'V75_2026-11-28_99_5'), /\/games\/V75_2026-11-28_99_5$/);
  assert.throws(() => buildGameUrl({}, 'V75_2026-11-27_99_5'), /on or after 2026-11-28/);
  assert.throws(() => buildGameUrl({}, 'V75_2099-02-30_99_5'), /valid calendar date/);
  assert.throws(() => buildGameUrl({}, 'V75_undated'), /valid round date/);
  assert.match(buildGameUrl({}, 'V85_2026-09-06_99_5'), /V85_2026-09-06/);
  const old = syntheticGame('V75', '2025-01-04');
  assert.deepEqual(historicalGameTypesForRace(calendarFor([old], '2025-01-04'), old.races[0].id), ['V75']);
});

test('active discovery selects seven-leg V75 and eight-leg V86 while explicit history retains V85', () => {
  const games = ['V75', 'V85', 'V86'].map(type => syntheticGame(type));
  const calendar = calendarFor(games);
  assert.deepEqual(activeGameIdsFromCalendar(calendar, DATE), [games[0].id, games[2].id]);
  assert.deepEqual(supportedGameIdsFromCalendar(calendar, DATE), games.map(game => game.id));
  const duplicate = structuredClone(calendar);
  duplicate.games.V75[0].races[6] = duplicate.games.V75[0].races[0];
  assert.throws(() => activeGameIdsFromCalendar(duplicate, DATE), /seven unique same-date/);
  for (const type of ['V75', 'V86']) {
    const incomplete = structuredClone(calendar);
    incomplete.games[type][0].races.pop();
    assert.throws(() => activeGameIdsFromCalendar(incomplete, DATE), /exactly/);
  }
  const placeholder = { date: DATE, games: { V75: [{ status: 'scheduled', races: [] }] } };
  assert.deepEqual(activeGameIdsFromCalendar(placeholder, DATE), []);
});

test('automatic capture never requests a paused V85 game from a mixed calendar', async () => {
  const { env, db } = createTestEnv();
  const games = ['V75', 'V85', 'V86'].map(type => syntheticGame(type));
  const calls = [];
  const result = await captureUpcomingOfficialGames(env, `${PREVIOUS_DAY}T05:15:00Z`, {
    includeToday: false, daysAhead: 1,
    fetchImpl: async url => {
      calls.push(url);
      if (url.includes('/calendar/day/')) return response(calendarFor(games));
      const game = games.find(item => url.endsWith(`/games/${item.id}`));
      assert.ok(game && game.type !== 'V85');
      return response(game);
    }
  });
  assert.deepEqual(result.capturedGameIds, [games[0].id, games[2].id]);
  assert.equal(result.failureCount, 0);
  assert.equal(calls.length, 3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM source_records WHERE external_id LIKE 'game:V85_%'").get().n, 0);
});

test('V75 capture normalizes seven actual races into legs 1–7 with private provenance and idempotent retries', async () => {
  const { env, db, objects } = createTestEnv();
  const { game, result, calls } = await captureV75(env);
  assert.deepEqual(result.capturedGameIds, [game.id]);
  assert.equal(calls.length, 2);
  const source = db.prepare('SELECT * FROM source_records WHERE external_id=?').get(`game:${game.id}`);
  assert.equal(source.quality_status, 'captured_unmapped');
  assert.deepEqual(JSON.parse(objects.get(source.raw_object_key).body), game);
  assert.equal((await selectPendingOfficialGameSource(env)).id, source.id);

  const final = await completePending(env);
  assert.equal(final.status, 'completed_source');
  assert.equal(final.normalized.raceCount, 7);
  const legs = db.prepare('SELECT gl.leg_number,r.race_number FROM game_legs gl JOIN races r ON r.id=gl.race_id WHERE gl.game_round_id=? ORDER BY gl.leg_number').all(game.id);
  assert.deepEqual(legs.map(row => [row.leg_number, row.race_number]), [[1,5],[2,6],[3,7],[4,8],[5,9],[6,10],[7,11]]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM betting_snapshots WHERE game_round_id=?').get(game.id).n, 14);
  assert.equal(db.prepare('SELECT bet_percent FROM betting_snapshots WHERE game_round_id=? ORDER BY bet_percent DESC LIMIT 1').get(game.id).bet_percent, 60);
  const verification = await verifyCapturedOfficialNormalization(env, source.id);
  assert.equal(verification.ok, true, JSON.stringify(verification.checks.filter(check => !check.pass)));
  assert.equal(verification.checks.find(check => check.id === 'round.leg_count').expected, 7);
  const replay = await normalizeCapturedOfficialGameSequential(env, source.id, 0);
  assert.equal(replay.done, true);
  assert.equal(replay.reused, true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM race_entries').get().n, 14);
  assert.equal(await selectPendingOfficialGameSource(env), null);
});

test('V75 raw validation rejects legacy dates, incorrect leg counts and ID/date disagreements before normalized writes', async () => {
  assert.equal(validateOfficialGamePayload(syntheticGame()).legCount, 7);
  assert.equal(validateOfficialGamePayload(syntheticGame('V85')).legCount, 8);
  assert.equal(validateOfficialGamePayload(syntheticGame('V86')).legCount, 8);
  for (const count of [6, 8]) {
    const game = syntheticGame();
    game.races = count === 6 ? game.races.slice(0, 6) : [...game.races, structuredClone(game.races[0])];
    assert.throws(() => validateOfficialGamePayload(game), /exactly seven races/);
  }
  assert.throws(() => validateOfficialGamePayload(syntheticGame('V75', '2026-11-27')), /on or after 2026-11-28/);
  const wrongDate = syntheticGame();
  wrongDate.id = wrongDate.id.replace(DATE, '2099-06-20');
  const { env, db } = createTestEnv();
  await assert.rejects(normalizeOfficialGame(env, wrongDate, { sourceRecordId: 'not-written' }), /does not match its race date/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM game_rounds').get().n, 0);
});

test('automatic pending selection ignores paused V85 and separately owned V75 recovery/final captures', async () => {
  const { env, db } = createTestEnv();
  const id = syntheticGame().id;
  const insert = db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status,metadata_json) VALUES (?,'official_provider',?,?,'captured_unmapped',?)");
  insert.run('synthetic-v85', `game:V85_${DATE}_99_5`, `${DATE}T08:03:00Z`, '{}');
  insert.run('synthetic-v75-automatic', `game:${id}`, `${DATE}T08:00:00Z`, '{}');
  insert.run('synthetic-v75-backfill', `game:${id}`, `${DATE}T08:01:00Z`, '{"normalizationOwner":"v75_backfill"}');
  insert.run('synthetic-v75-final', `game:${id}`, `${DATE}T08:02:00Z`, '{"normalizationOwner":"post_race_settlement_final"}');
  assert.equal((await selectPendingOfficialGameSource(env)).id, 'synthetic-v75-automatic');
  db.prepare("DELETE FROM source_records WHERE id='synthetic-v75-automatic'").run();
  assert.equal(await selectPendingOfficialGameSource(env), null);
});

test('daily V75 X-Labs waits for its seven-leg normalization then reopens the same completed zero-race job', async () => {
  const { env, db } = createTestEnv();
  await captureV75(env);
  const first = await ensureXlabsDailyDateJob(env, DATE);
  const waiting = await runXlabsBackfillStep(env, first.id, { now: '2099-06-20T05:15:00Z' });
  assert.equal(waiting.status, 'waiting_for_official_live');
  assert.equal(waiting.reason, 'game_normalization_pending');
  assert.equal(waiting.pendingGameCount, 1);
  assert.equal(waiting.noScheduledGame, undefined);

  db.prepare("UPDATE xlabs_backfill_jobs SET status='completed',next_date=?,processed_races=0,lease_token=NULL,lease_until=NULL WHERE id=?").run(PREVIOUS_DAY, first.id);
  await completePending(env);
  const reopened = await ensureXlabsDailyDateJob(env, DATE);
  assert.equal(reopened.id, first.id);
  assert.equal(reopened.scope, 'daily_v85_v86');
  assert.equal(reopened.status, 'running');
  assert.equal(reopened.next_date, DATE);
  assert.equal(reopened.next_race_index, 0);
  let requests = 0;
  const step = await runXlabsBackfillStep(env, reopened.id, {
    now: '2099-06-20T05:15:00Z',
    fetchImpl: async () => { requests++; return new Response('', { status: 404 }); }
  });
  assert.equal(requests, 1, 'eligible V75 reaches the X-Labs provider');
  assert.equal(step.noScheduledGame, undefined);
  assert.equal(step.unavailableDate, DATE, 'verified provider absence stays distinct from a missing game');
});

test('direct historical V85 capture remains available outside active discovery', async () => {
  const { env, db } = createTestEnv();
  const game = syntheticGame('V85');
  const captured = await captureGame(env, game.id, { fetchImpl: async () => response(game) });
  assert.equal(captured.identity, game.id);
  for (let cursor = 0; cursor < 16; cursor++) await normalizeCapturedOfficialGameSequential(env, captured.sourceRecordId, cursor);
  const final = await normalizeCapturedOfficialGameSequential(env, captured.sourceRecordId, 16);
  assert.equal(final.done, true);
  assert.equal(final.raceCount, 8);
  assert.equal(db.prepare('SELECT scheduled_start_at FROM game_rounds WHERE id=?').get(game.id).scheduled_start_at, game.races[0].scheduledStartTime);
});

test('explicit old-date X-Labs recovery does not expire an unmet official prerequisite', async () => {
  const { env, db } = createTestEnv();
  const job = await ensureXlabsDailyDateJob(env, DATE);
  const result = await runXlabsBackfillStep(env, job.id, {
    now: '2100-01-03T05:15:00Z', allowPrerequisiteExpiry: false
  });
  assert.equal(result.status, 'waiting_for_official_live');
  assert.equal(result.reason, 'calendar_missing');
  assert.equal(result.done, false);
  assert.equal(result.prerequisiteExpired, undefined);
  const stored = db.prepare('SELECT status,processed_dates,processed_races FROM xlabs_backfill_jobs WHERE id=?').get(job.id);
  assert.equal(stored.status, 'running');
  assert.equal(stored.processed_dates, 0);
  assert.equal(stored.processed_races, 0);
});

test('explicit daily X-Labs resume preserves the failed race checkpoint and stable scope', async () => {
  const { env, db } = createTestEnv();
  const first = await ensureXlabsDailyDateJob(env, DATE);
  db.prepare(`UPDATE xlabs_backfill_jobs SET status='failed',next_race_index=3,processed_races=3,
    consecutive_errors=3,last_error='synthetic failure',retry_after='2100-01-01T00:00:00Z',
    lease_token='expired-lease',lease_until='2000-01-01T00:00:00Z' WHERE id=?`).run(first.id);
  const resumed = await ensureXlabsDailyDateJob(env, DATE, { resume: true });
  assert.equal(resumed.id, first.id);
  assert.equal(resumed.scope, 'daily_v85_v86');
  assert.equal(resumed.status, 'running');
  assert.equal(resumed.next_date, DATE);
  assert.equal(resumed.next_race_index, 3);
  assert.equal(resumed.processed_races, 3);
  assert.equal(resumed.consecutive_errors, 0);
  assert.equal(resumed.last_error, null);
  assert.equal(resumed.retry_after, null);
  assert.equal(resumed.lease_until, null);
  assert.equal(db.prepare('SELECT lease_token FROM xlabs_backfill_jobs WHERE id=?').get(first.id).lease_token, null);
});

test('daily X-Labs ensure and explicit resume preserve running checkpoints and every live lease', async () => {
  const { env, db } = createTestEnv();
  await captureV75(env);
  await completePending(env);
  const first = await ensureXlabsDailyDateJob(env, DATE);
  for (const status of ['running', 'failed', 'completed']) {
    db.prepare(`UPDATE xlabs_backfill_jobs SET status=?,next_race_index=3,processed_races=3,
      consecutive_errors=3,last_error='synthetic failure',retry_after='2100-01-01T00:00:00Z',
      lease_token='active-lease',lease_until='2100-01-01T00:00:00Z' WHERE id=?`).run(status, first.id);
    const before = db.prepare('SELECT * FROM xlabs_backfill_jobs WHERE id=?').get(first.id);
    await ensureXlabsDailyDateJob(env, DATE);
    await ensureXlabsDailyDateJob(env, DATE, { resume: true });
    assert.deepEqual(db.prepare('SELECT * FROM xlabs_backfill_jobs WHERE id=?').get(first.id), before, status);
  }
  db.prepare("UPDATE xlabs_backfill_jobs SET status='running',lease_token=NULL,lease_until=NULL WHERE id=?").run(first.id);
  const before = db.prepare('SELECT * FROM xlabs_backfill_jobs WHERE id=?').get(first.id);
  await ensureXlabsDailyDateJob(env, DATE, { resume: true });
  assert.deepEqual(db.prepare('SELECT * FROM xlabs_backfill_jobs WHERE id=?').get(first.id), before);
});

test('a normalized saved V75 can collect X-Labs before its results settle', async () => {
  const { env, db } = createTestEnv();
  const { game } = await captureV75(env);
  await completePending(env);
  db.prepare("INSERT INTO systems (id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at) VALUES ('synthetic-saved-v75',?,'main',240,400,3,?)").run(game.id, `${PREVIOUS_DAY}T10:00:00Z`);
  const job = await ensureXlabsDailyDateJob(env, DATE);
  let requests = 0;
  const result = await runXlabsBackfillStep(env, job.id, {
    now: '2099-06-20T05:15:00Z',
    fetchImpl: async () => { requests++; return new Response('', { status: 404 }); }
  });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_results').get().n, 0);
  assert.equal(requests, 1, 'verified active race identities are sufficient for telemetry acquisition');
  assert.equal(result.unavailableDate, DATE);
  assert.equal(result.done, true);
});

test('an old zero-progress daily job becomes eligible for bounded continuation only after V75 normalization', async () => {
  const { env } = createTestEnv();
  await captureV75(env);
  const daily = await ensureXlabsDailyDateJob(env, DATE);
  const now = '2099-06-24T05:15:00Z';
  assert.deepEqual((await ensureRecentDailyXlabsJobs(env, now)).continuationJobs, []);
  await completePending(env);
  const result = await ensureRecentDailyXlabsJobs(env, now);
  assert.deepEqual(result.continuationJobs.map(job => job.id), [daily.id]);
  assert.equal(result.continuationJobs[0].processed_races, 0);
});

test('a normalized saved V75 does not hide another active game missing from the same date', async () => {
  const { env, db, objects } = createTestEnv();
  const { game } = await captureV75(env);
  await completePending(env);
  db.prepare("INSERT INTO systems (id,game_round_id,system_type,budget_sek,row_count,spike_count,created_at) VALUES ('synthetic-saved-v75',?,'main',240,400,3,?)").run(game.id, `${PREVIOUS_DAY}T10:00:00Z`);
  const calendarKey = 'synthetic/mixed-calendar.json';
  objects.set(calendarKey, { body: JSON.stringify(calendarFor([game, syntheticGame('V86')])), options: {} });
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,raw_object_key,quality_status) VALUES ('synthetic-mixed-calendar','official_provider',?,? ,?,'captured_unmapped')").run(`calendar:${DATE}`, '2099-06-20T05:00:00Z', calendarKey);
  const job = await ensureXlabsDailyDateJob(env, DATE);
  const result = await runXlabsBackfillStep(env, job.id, {
    now: '2100-01-03T05:15:00Z', allowPrerequisiteExpiry: false,
    fetchImpl: async () => assert.fail('telemetry acquisition must wait for all active games')
  });
  assert.equal(result.status, 'waiting_for_official_live');
  assert.equal(result.reason, 'game_normalization_pending');
  assert.equal(result.gameCount, 2);
  assert.equal(result.pendingGameCount, 1);
  assert.equal(result.done, false);
});

for (const mode of ['full', 'chunked']) {
  for (const [date, utcHour] of [['2026-12-05', '14'], ['2027-06-05', '13']]) {
    test(`V75 ${mode} normalization uses Stockholm time in ${date} and excludes post-start market facts`, async () => {
      const { env, db, objects } = createTestEnv();
      const game = syntheticGame('V75', date);
      for (const race of game.races) race.startTime = race.scheduledStartTime.replace(/:00$/, ':30');
      const captured = await captureGame(env, game.id, { fetchImpl: async () => response(game) });
      const beforeStart = `${date}T${String(Number(utcHour) - 1).padStart(2, '0')}:59:00Z`;
      const start = `${date}T${utcHour}:00:00.000Z`;
      db.prepare('UPDATE source_records SET fetched_at=? WHERE id=?').run(beforeStart, captured.sourceRecordId);
      if (mode === 'full') await normalizeOfficialGame(env, game, { sourceRecordId: captured.sourceRecordId });
      else {
        let progress;
        for (let cursor = 0; cursor <= 14; cursor++) progress = await normalizeCapturedOfficialGameSequential(env, captured.sourceRecordId, cursor);
        assert.equal(progress.done, true);
      }
      assert.equal(db.prepare('SELECT scheduled_start_at FROM game_rounds WHERE id=?').get(game.id).scheduled_start_at, start);
      const races = db.prepare('SELECT scheduled_start_at FROM races ORDER BY race_number').all();
      assert.deepEqual(races.map(row => row.scheduled_start_at), game.races.map((race, index) => `${date}T${utcHour}:${String(index * 5).padStart(2, '0')}:00.000Z`));
      const observation = db.prepare("SELECT fields_json FROM normalized_observations WHERE source_record_id=? AND entity_type='race' AND entity_id=?").get(captured.sourceRecordId, game.races[0].id);
      assert.equal(JSON.parse(observation.fields_json).scheduledStartAt, game.races[0].scheduledStartTime);
      assert.equal(JSON.parse(observation.fields_json).startTime, game.races[0].startTime);
      const roundObservation = db.prepare("SELECT fields_json FROM normalized_observations WHERE source_record_id=? AND entity_type='game_round'").get(captured.sourceRecordId);
      assert.equal(JSON.parse(roundObservation.fields_json).scheduledStartAt, game.races[0].scheduledStartTime);
      assert.deepEqual(JSON.parse(objects.get(captured.rawObjectKey).body), game);
      assert.equal((await verifyCapturedOfficialNormalization(env, captured.sourceRecordId)).ok, true);

      const lateAt = `${date}T${utcHour}:15:00Z`;
      const entry = db.prepare('SELECT id FROM race_entries WHERE race_id=? ORDER BY start_number LIMIT 1').get(game.races[0].id);
      db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('synthetic-late-market','official_provider',?,?,'normalized_verified_subset')").run(`game:${game.id}`, lateAt);
      db.prepare("INSERT INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES ('synthetic-late-bet',?,1,?,?,99,1,'synthetic-late-market')").run(game.id, entry.id, lateAt);
      const deadline = await loadMarketDeadlineV3(env, game.id, lateAt);
      assert.equal(deadline.cutoff, start);
      const market = await loadVerifiedMarketRowsV3(env, game.id, deadline.cutoff);
      assert.equal(market.betting.length, 14);
      assert.ok(market.betting.every(row => row.captured_at === beforeStart));
      assert.equal((await listUpcomingGames(env, { asOfDate: date, asOfNow: beforeStart })).items.length, 1);
      assert.equal((await listUpcomingGames(env, { asOfDate: date, asOfNow: start })).items.length, 0);

      const finalRace = structuredClone(game.races[0]);
      finalRace.status = 'results';
      for (const entry of finalRace.starts) entry.result = { place: entry.number, finishOrder: entry.number };
      const finalSource = await captureRace(env, finalRace.id, { fetchImpl: async () => response(finalRace) });
      await normalizeCapturedOfficialRace(env, finalSource.sourceRecordId);
      assert.equal(db.prepare('SELECT scheduled_start_at FROM races WHERE id=?').get(finalRace.id).scheduled_start_at, start,
        'ordinary result imports must preserve the V75 canonical time convention');
    });
  }
}

test('V85/V86 canonical and observed time strings remain unchanged by the V75 conversion', async () => {
  for (const type of ['V85', 'V86']) {
    const { env, db } = createTestEnv();
    const game = syntheticGame(type);
    const captured = await captureGame(env, game.id, { fetchImpl: async () => response(game) });
    await normalizeOfficialGame(env, game, { sourceRecordId: captured.sourceRecordId });
    assert.equal(db.prepare('SELECT scheduled_start_at FROM game_rounds WHERE id=?').get(game.id).scheduled_start_at, game.races[0].scheduledStartTime);
    assert.equal(db.prepare('SELECT scheduled_start_at FROM races WHERE id=?').get(game.races[0].id).scheduled_start_at, game.races[0].scheduledStartTime);
  }
});

test('a newly ambiguous V75 first-leg time clears the canonical time without changing its raw observation', async () => {
  const { env, db } = createTestEnv();
  const game = syntheticGame('V75', '2027-10-31');
  const first = await captureGame(env, game.id, { fetchImpl: async () => response(game) });
  await normalizeOfficialGame(env, game, { sourceRecordId: first.sourceRecordId });
  assert.equal(db.prepare('SELECT scheduled_start_at FROM game_rounds WHERE id=?').get(game.id).scheduled_start_at, '2027-10-31T14:00:00.000Z');
  game.races[0].scheduledStartTime = '2027-10-31T02:30:00';
  const second = await captureGame(env, game.id, { fetchImpl: async () => response(game) });
  await normalizeOfficialGame(env, game, { sourceRecordId: second.sourceRecordId });
  assert.equal(db.prepare('SELECT scheduled_start_at FROM game_rounds WHERE id=?').get(game.id).scheduled_start_at, null);
  assert.equal(db.prepare('SELECT scheduled_start_at FROM races WHERE id=?').get(game.races[0].id).scheduled_start_at, null);
  const raw = db.prepare("SELECT fields_json FROM normalized_observations WHERE source_record_id=? AND entity_type='race' AND entity_id=?").get(second.sourceRecordId, game.races[0].id);
  assert.equal(JSON.parse(raw.fields_json).scheduledStartAt, '2027-10-31T02:30:00');
});

test('full-size upcoming V75 keeps earlier checkpoint across a refreshed game capture and reaches Spel', async () => {
  const {env,db}=createTestEnv();
  const game=syntheticGame();
  for (const race of game.races) {
    const original=race.starts[0];
    race.starts=Array.from({length:15},(_,index)=>{
      const number=index+1;
      return {
        ...structuredClone(original),
        id:`${race.id}_${number}`,number,postPosition:number,
        horse:{...original.horse,id:990000+race.number*100+number,name:`Synthetic ${race.number}/${number}`},
        driver:{...original.driver,id:970000+race.number*100+number},
        pools:{...original.pools,V75:{betDistribution:number===15?676:666}}
      };
    });
  }
  const original=await captureGame(env,game.id,{fetchImpl:async()=>response(game)});
  db.prepare("UPDATE source_records SET fetched_at='2099-06-17T05:15:00Z' WHERE id=?")
    .run(original.sourceRecordId);
  for(let i=0;i<2;i++) await normalizeNextPendingOfficialGame(env,{maxSteps:12});
  const checkpoint=db.prepare('SELECT next_cursor FROM official_live_normalization_state WHERE source_record_id=?')
    .get(original.sourceRecordId);
  assert.equal(checkpoint.next_cursor,24);
  assert.equal((await listUpcomingGames(env,{asOfDate:PREVIOUS_DAY,asOfNow:`${PREVIOUS_DAY}T06:00:00Z`})).items.length,0);

  const changed=structuredClone(game);
  changed.pools.V75.turnover+=100;
  changed.pools.V75.timestamp='2099-06-18 07:00:00';
  const refreshed=await captureGame(env,game.id,{fetchImpl:async()=>response(changed)});
  assert.notEqual(refreshed.sourceRecordId,original.sourceRecordId);
  db.prepare("UPDATE source_records SET fetched_at='2099-06-18T05:15:00Z' WHERE id=?")
    .run(refreshed.sourceRecordId);
  assert.equal((await selectPendingOfficialGameSource(env)).id,original.sourceRecordId,
    'new ATG capture must not abandon the mapped 24 starts from the prior morning');

  let complete=null;
  for(let i=0;i<12;i++){
    const progress=await normalizeNextPendingOfficialGame(env,{maxSteps:12});
    if(progress.status==='completed_source'){complete=progress;break}
  }
  assert.ok(complete,'full-size V75 finishes from its original source');
  assert.equal(complete.sourceRecordId,original.sourceRecordId);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_legs WHERE game_round_id=?').get(game.id).n,7);
  const upcoming=await listUpcomingGames(env,{gameType:'V75',asOfDate:PREVIOUS_DAY,asOfNow:`${PREVIOUS_DAY}T06:00:00Z`});
  assert.equal(upcoming.items.length,1);
  assert.equal(upcoming.items[0].legCount,7);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries').get().n,105);
  assert.equal((await selectPendingOfficialGameSource(env)).id,refreshed.sourceRecordId);
  let latestComplete=false;
  for(let i=0;i<12;i++){
    const progress=await normalizeNextPendingOfficialGame(env,{maxSteps:12});
    if(progress.status==='completed_source'&&progress.sourceRecordId===refreshed.sourceRecordId){
      latestComplete=true;
      break;
    }
  }
  assert.equal(latestComplete,true,'the fresh official pool snapshot still catches up after the older source');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries').get().n,105,
    'reprocessing the newer official source cannot duplicate canonical entries');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_rounds WHERE id=?').get(game.id).n,1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_legs WHERE game_round_id=?').get(game.id).n,7);
  assert.equal((await selectPendingOfficialGameSource(env)),null,'no pending duplicate game capture remains');
});


test('V75 five days early imports verified startlists without a game pool, then enriches market idempotently', async () => {
  const {env,db}=createTestEnv();
  const early=syntheticGame('V75');
  early.status='upcoming';
  delete early.pools;
  for(const race of early.races)for(const start of race.starts)delete start.pools.V75;

  assert.equal(validateOfficialGamePayload(early).pool,null);
  assert.equal(validateOfficialGamePayload({...syntheticGame('V86'),pools:null}).pool,null);
  assert.equal(validateOfficialGamePayload({...syntheticGame('GS75'),pools:{}}).pool,null);

  const observed=[];
  const captured=await captureUpcomingOfficialGames(env,PREVIOUS_DAY+'T05:15:00Z',{
    includeToday:false,daysAhead:1,
    fetchImpl:async url=>{
      observed.push(url);
      if(url.endsWith('/calendar/day/'+DATE))return response(calendarFor([early]));
      if(url.endsWith('/games/'+early.id))return response(early);
      throw new Error('unexpected synthetic provider request');
    }
  });
  assert.equal(captured.failureCount,0);
  assert.deepEqual(captured.capturedGameIds,[early.id]);
  assert.equal(observed.length,2,'no extra ATG calls for missing pool');
  const first=await completePending(env);
  assert.equal(first.status,'completed_source');
  assert.equal(first.normalized.raceCount,7);
  assert.equal(first.normalized.entryCount,14);
  assert.equal(first.normalized.bettingSnapshotCount,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_legs WHERE game_round_id=?').get(early.id).n,7);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries').get().n,14);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM betting_snapshots WHERE game_round_id=?').get(early.id).n,0);
  const earlySource=db.prepare('SELECT quality_status FROM source_records WHERE external_id=?').get('game:'+early.id);
  assert.equal(earlySource.quality_status,'normalized_verified_subset');
  const earlyRounds=await listUpcomingGames(env,{gameType:'V75',asOfDate:PREVIOUS_DAY,asOfNow:PREVIOUS_DAY+'T06:00:00Z'});
  assert.equal(earlyRounds.items.length,1);

  const published=syntheticGame('V75');
  const refreshed=await captureGame(env,published.id,{
    fetchImpl:async()=>response(published),
    verifiedCalendarRaceIds:published.races.map(race=>race.id)
  });
  assert.equal(refreshed.reused,false);
  const second=await completePending(env);
  assert.equal(second.status,'completed_source');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_rounds WHERE id=?').get(early.id).n,1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_entries').get().n,14,'identical runners must not duplicate');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM betting_snapshots WHERE game_round_id=?').get(early.id).n,14);
  assert.equal(db.prepare('SELECT MAX(bet_percent) AS pct FROM betting_snapshots WHERE game_round_id=?').get(early.id).pct,60);
  assert.equal((await normalizeNextPendingOfficialGame(env)).status,'idle');
});

test('missing pre-race starter arrays are safely deferred without poisoning later V75/V86/GS75 imports',async()=>{
  for(const missing of [null,[]]){
    const {env,db}=createTestEnv();
    const game=syntheticGame('V75');
    game.status='upcoming';
    delete game.pools;
    if(missing===null)delete game.races[3].starts;
    else game.races[3].starts=[];
    const calls=[];
    const captured=await captureUpcomingOfficialGames(env,PREVIOUS_DAY+'T05:15:00Z',{
      includeToday:false,daysAhead:1,
      fetchImpl:async url=>{
        calls.push(url);
        if(url.endsWith('/calendar/day/'+DATE))return response(calendarFor([game]));
        if(url.endsWith('/games/'+game.id))return response(game);
        throw new Error('unexpected synthetic provider request');
      }
    });
    assert.equal(captured.failureCount,0);
    assert.equal(calls.length,2);
    const skipped=await normalizeNextPendingOfficialGame(env);
    assert.equal(skipped.status,'source_gap');
    assert.equal(skipped.sourceGap.gap.code,'startlist_unavailable');
    const source=db.prepare('SELECT quality_status,metadata_json FROM source_records WHERE external_id=?').get('game:'+game.id);
    assert.equal(source.quality_status,'captured_source_gap');
    assert.equal(JSON.parse(source.metadata_json).sourceGap.raceIndex,3);
    for(const table of ['game_rounds','game_legs','races','race_entries','horses']){
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,0,table);
    }
    assert.equal((await normalizeNextPendingOfficialGame(env)).status,'idle');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM import_runs WHERE source_type='official_live_normalize_auto' AND status='failed'").get().n,0);
  }
});

test('missing pools are not fabricated, and malformed published pool data or gallop are rejected',()=>{
  const base=syntheticGame('V75');
  for(const bad of [{pools:[]},{pools:'unknown'},{pools:{V75:[]}}, {pools:{V75:'synthetic invalid'}}]){
    assert.throws(()=>validateOfficialGamePayload({...base,...bad}),/game\.pools.*must be an object/);
  }
  const race=structuredClone(base);
  delete race.pools;
  race.races[0].sport='gallop';
  assert.throws(()=>validateOfficialGamePayload(race),/requires trotting races/);
});


test('unexpected non-object ATG pools are preserved as a typed source gap, not retried until the failure cap',async()=>{
  for(const badPool of [[],{V75:[]}]){
    const {env,db}=createTestEnv();
    const game=syntheticGame('V75');
    game.status='upcoming';
    game.pools=badPool;
    const captured=await captureUpcomingOfficialGames(env,PREVIOUS_DAY+'T05:15:00Z',{
      includeToday:false,daysAhead:1,
      fetchImpl:async url=>{
        if(url.endsWith('/calendar/day/'+DATE))return response(calendarFor([game]));
        if(url.endsWith('/games/'+game.id))return response(game);
        throw new Error('unexpected synthetic provider request');
      }
    });
    assert.equal(captured.failureCount,0);
    const skipped=await normalizeNextPendingOfficialGame(env);
    assert.equal(skipped.status,'source_gap');
    assert.equal(skipped.sourceGap.gap.code,'game_pool_unverified');
    const source=db.prepare('SELECT quality_status,metadata_json FROM source_records WHERE external_id=?').get('game:'+game.id);
    assert.equal(source.quality_status,'captured_source_gap');
    assert.equal(JSON.parse(source.metadata_json).sourceGap.code,'game_pool_unverified');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_rounds').get().n,0);
    assert.equal((await normalizeNextPendingOfficialGame(env)).status,'idle');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM import_runs WHERE source_type='official_live_normalize_auto' AND status='failed'").get().n,0);
  }
});
