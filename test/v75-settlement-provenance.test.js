import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { normalizeOfficialGame } from '../src/import/official-live.js';
import { persistFinalGameResult } from '../src/game-final-result-v1.js';
import { ensurePostRaceSettlementJobs, getPostRaceSettlementJob, runNextPostRaceSettlement } from '../src/post-race-settlement-v1.js';

const DATE = '2099-06-03';
const NOW = '2099-06-04T12:00:00.000Z';
const SOURCE = 'synthetic-verified-final-game';

function finalGame(gameType = 'V75') {
  const gameId = `${gameType}_${DATE}_77_5`;
  const legCount = gameType === 'V75' ? 7 : 8;
  return {
    id: gameId, status: 'results',
    pools: { [gameType]: { result: { payouts: {
      ...(gameType === 'V75' ? {} : { 8: { payout: 1000000, systems: 2 } }),
      7: { payout: 100000, systems: 20 }, 6: { payout: 2000, systems: 100 },
      ...(gameType === 'V86' ? {} : { 5: { payout: null, jackpot: true } })
    } } } },
    races: Array.from({ length: legCount }, (_, index) => {
      const number = index + 5;
      const id = `${DATE}_77_${number}`;
      return {
        id, date: DATE, number, distance: 2140, startMethod: 'auto', sport: 'trot', status: 'results',
        scheduledStartTime: `${DATE}T15:00:00Z`,
        track: { id: 77, name: 'Synthetic provenance track', countryCode: 'NO' },
        starts: [1, 2, 3].map(startNumber => ({
          id: `${id}_${startNumber}`, number: startNumber, postPosition: startNumber, distance: 2140,
          scratched: startNumber === 3,
          horse: { id: 770000 + number * 10 + startNumber, name: `Synthetic provenance horse ${number}-${startNumber}` },
          pools: { [gameType]: { betDistribution: startNumber === 1 ? 6000 : startNumber === 2 ? 4000 : 0 } },
          ...(startNumber === 3 ? {} : { result: {
            place: startNumber, finishOrder: startNumber, prizeMoney: 1000,
            kmTime: { minutes: 1, seconds: 13, tenths: startNumber }, finalOdds: 2
          } })
        }))
      };
    })
  };
}

async function seed(gameType = 'V75') {
  const context = createTestEnv();
  const { env, db } = context;
  const game = finalGame(gameType);
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES(?,'official_provider',?,'2099-06-04T11:00:00Z','captured_unmapped')`).run(SOURCE, `game:${game.id}`);
  await normalizeOfficialGame(env, game, { sourceRecordId: SOURCE });
  await persistFinalGameResult(env, game, { sourceRecordId: SOURCE, capturedAt: '2099-06-04T11:00:00Z' });
  db.prepare('UPDATE race_entries SET scratched=CASE WHEN start_number=3 THEN 1 ELSE 0 END').run();
  for (const entry of db.prepare('SELECT id,start_number FROM race_entries WHERE scratched=0').all()) {
    db.prepare(`INSERT INTO race_results(race_entry_id,placing,result_status,source_record_id)
      VALUES(?,?,'official',?)`).run(entry.id, entry.start_number, SOURCE);
  }
  return { ...context, game };
}

function addSettlementJob(db, gameId, status = 'pending') {
  db.prepare(`INSERT INTO post_race_settlement_jobs
    (id,game_round_id,status,settled_legs,next_check_at,started_at,completed_at)
    VALUES('synthetic-provenance-settlement',?,?,7,?,?,?)`)
    .run(gameId, status, NOW, NOW, status === 'completed' ? NOW : null);
}

const invalidResults = [
  { name: 'reference result', resultStatus: 'reference', source: SOURCE, placing: 1 },
  { name: 'official label without a source', resultStatus: 'official', source: null },
  { name: 'unnormalized official source', resultStatus: 'official', quality: 'captured_unmapped', external: 'same-game' },
  { name: 'different round source', resultStatus: 'official', quality: 'normalized_verified_subset', external: `game:V75_${DATE}_88_5` },
  { name: 'different race source', resultStatus: 'official', quality: 'normalized_verified_subset', external: `race:${DATE}_77_6` },
  { name: 'non-official source', resultStatus: 'official', sourceType: 'reference_json', quality: 'normalized_verified_subset', external: 'same-game' }
];

for (const invalid of invalidResults) {
  test(`V75 reopens and repairs a completed job with ${invalid.name}`, async () => {
    const { env, db, game } = await seed();
    let sourceId = invalid.source;
    if (invalid.external) {
      sourceId = 'synthetic-unverified-result-source';
      db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
        VALUES(?,?,?,'2099-06-04T11:01:00Z',?)`).run(sourceId, invalid.sourceType || 'official_provider',
        invalid.external === 'same-game' ? `game:${game.id}` : invalid.external, invalid.quality);
    }
    // Keep the factual winner verified while corrupting a non-winner's old row.
    // A reference placing=1 must not create an artificial ambiguous winner.
    const entry = db.prepare('SELECT id FROM race_entries WHERE race_id=? AND start_number=2').get(game.races[0].id);
    db.prepare('UPDATE race_results SET result_status=?,source_record_id=?,placing=? WHERE race_entry_id=?')
      .run(invalid.resultStatus, sourceId, invalid.placing || 2, entry.id);
    addSettlementJob(db, game.id, 'completed');

    const eligible = await ensurePostRaceSettlementJobs(env, NOW, { roundId: game.id });
    assert.equal(eligible.eligible, 1);
    assert.equal((await getPostRaceSettlementJob(env, game.id)).status, 'pending');
    const requested = [];
    const result = await runNextPostRaceSettlement(env, {
      roundId: game.id, now: NOW,
      fetchImpl: async url => {
        const raceId = new URL(url).pathname.split('/').at(-1);
        requested.push(raceId);
        assert.equal(raceId, game.races[0].id, 'repair fetches the exact affected official race');
        return new Response(JSON.stringify(game.races[0]), { headers: { 'content-type': 'application/json' } });
      }
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.settledLegs, 7);
    assert.deepEqual(requested, [game.races[0].id]);
    const repaired = db.prepare(`SELECT rr.placing,rr.result_status,sr.source_type,sr.external_id,sr.quality_status
      FROM race_results rr JOIN source_records sr ON sr.id=rr.source_record_id WHERE rr.race_entry_id=?`).get(entry.id);
    assert.deepEqual({ ...repaired }, {
      placing: 2, result_status: 'official', source_type: 'official_provider',
      external_id: `race:${game.races[0].id}`, quality_status: 'normalized_verified_subset'
    });
    assert.equal((await ensurePostRaceSettlementJobs(env, NOW, { roundId: game.id })).eligible, 0);
  });
}

test('V75 does not accept a scratched official winner when the active winner lacks verified provenance', async () => {
  const { env, db, game } = await seed();
  const raceId = game.races[0].id;
  const active = db.prepare('SELECT id FROM race_entries WHERE race_id=? AND start_number=1').get(raceId);
  const scratch = db.prepare('SELECT id FROM race_entries WHERE race_id=? AND start_number=3').get(raceId);
  db.prepare("UPDATE race_results SET result_status='reference',source_record_id=NULL WHERE race_entry_id=?").run(active.id);
  db.prepare(`INSERT INTO race_results(race_entry_id,placing,result_status,source_record_id)
    VALUES(?,1,'official',?)`).run(scratch.id, SOURCE);
  const requests = [];
  const result = await runNextPostRaceSettlement(env, {
    roundId: game.id, now: NOW,
    fetchImpl: async url => {
      requests.push(new URL(url).pathname.split('/').at(-1));
      return new Response(JSON.stringify(game.races[0]), { headers: { 'content-type': 'application/json' } });
    }
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.settledLegs, 7);
  assert.deepEqual(requests, [raceId]);
  assert.equal((await ensurePostRaceSettlementJobs(env, NOW, { roundId: game.id })).eligible, 0,
    'a leftover scratched placing=1 never makes a verified V75 race ambiguous');
});

for (const gameType of ['V85', 'V86']) {
  test(`${gameType} retains historical settlement behavior for existing result rows`, async () => {
    const { env, db, game } = await seed(gameType);
    db.prepare("UPDATE race_results SET result_status='reference',source_record_id=NULL").run();
    assert.equal((await ensurePostRaceSettlementJobs(env, NOW, { roundId: game.id })).eligible, 0);
    addSettlementJob(db, game.id);
    const result = await runNextPostRaceSettlement(env, {
      roundId: game.id, now: NOW, fetchImpl: async () => assert.fail('historical results must not be refetched by this V75-only change')
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.settledLegs, 8);
  });
}
