import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../src/index.js';
import { createAppSessionCookie } from '../src/app-auth.js';
import { importReferenceRound, validateReferenceRound } from '../src/import/reference-round-safe.js';
import { validateReferenceRound as validateBase } from '../src/import/reference-round.js';
import { stableId } from '../src/ids.js';
import { createTestEnv } from './helpers/d1.js';
import { buildReferenceRound, buildV75ReferenceRound } from './helpers/reference-fixture.js';

test('seven-leg V75 reference import preserves raw content, full-stake arithmetic and idempotent identity', async () => {
  const { env, db, objects } = createTestEnv();
  const payload = buildV75ReferenceRound();
  payload.analysis_snapshot.alternative_systems = [{ ...structuredClone(payload.analysis_snapshot.chosen_main_system), label: 'Synthetic alternative' }];
  const original = JSON.stringify(payload);
  const first = await importReferenceRound(env, payload);
  const second = await importReferenceRound(env, structuredClone(payload));
  assert.equal(first.summary.raceCount, 7);
  assert.equal(first.summary.gameType, 'V75');
  assert.equal(first.referenceExportId, stableId('refexport', payload.round.round_id, 'kentaurai-reference-v1', payload.round.captured_at));
  assert.equal(second.reused, true);
  assert.equal(objects.size, 1);
  assert.equal(JSON.stringify(payload), original);
  assert.equal(db.prepare('SELECT content_hash FROM source_records').get().content_hash, createHash('sha256').update(original).digest('hex'));
  assert.equal(db.prepare('SELECT count(*) n FROM game_legs').get().n, 7);
  const systems = db.prepare('SELECT row_count, line_price_sek, budget_sek, spike_count FROM systems').all();
  assert.equal(systems.length, 2);
  for (const system of systems) assert.deepEqual({ ...system }, { row_count: 16, line_price_sek: 0.6, budget_sek: 10, spike_count: 3 });
  assert.equal(db.prepare('SELECT count(*) n FROM system_selections WHERE is_spike=1').get().n, 6);
});

for (const [name, validate] of [['safe', validateReferenceRound], ['base', validateBase]]) {
  test(`${name} reference validator requires valid V75 date, seven legs, three singletons and full stake`, () => {
    const mutate = (change, error) => {
      const payload = buildV75ReferenceRound();
      change(payload);
      assert.throws(() => validate(payload), error);
    };
    assert.ok(validate(buildV75ReferenceRound()));
    mutate(p => { p.round.date = '2026-11-27'; }, /supported from 2026-11-28/);
    mutate(p => { p.round.date = '2026-11-31'; }, /supported from/);
    mutate(p => { p.races[0].race.date = '2026-11-27'; }, /dates must match/);
    mutate(p => { p.races.push(structuredClone(p.races[6])); }, /seven legs/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.rows = 8; }, /rows/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.spikes.pop(); }, /exactly three spikes/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.legs[3].selected_horses.pop(); p.analysis_snapshot.chosen_main_system.rows = 8; }, /three singleton spike legs/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.cost_sek = 8; }, /0.60 SEK/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.line_price_sek = 0.5; }, /must be 0.60/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.stake_fraction = 0.5; }, /unsupported_system_stake_fraction/);
    mutate(p => { p.analysis_snapshot.chosen_main_system.bet_mode = 'v7'; }, /unsupported_system_bet_mode/);
    mutate(p => { p.round.boost = true; }, /unsupported_system_addon/);
    const fallback = buildV75ReferenceRound();
    delete fallback.analysis_snapshot.chosen_main_system.cost_sek;
    fallback.analysis_snapshot.chosen_main_system.budget_sek = 9.6;
    assert.ok(validate(fallback));
  });
}

test('legacy eight-leg reference exports retain original payload hashes, system IDs and recorded price', async () => {
  for (const gameType of ['V85', 'V86']) {
    const { env, db } = createTestEnv();
    const payload = buildReferenceRound();
    payload.round.game_type = gameType;
    const original = JSON.stringify(payload);
    const result = await importReferenceRound(env, payload);
    assert.equal(result.summary.raceCount, 8);
    assert.equal(db.prepare('SELECT content_hash FROM source_records').get().content_hash, createHash('sha256').update(original).digest('hex'));
    assert.deepEqual({ ...db.prepare('SELECT id, row_count, line_price_sek FROM systems').get() }, {
      id: stableId('system', 'synthetic-round', 'main', 'Synthetic main', payload.analysis_snapshot.captured_at), row_count: 1, line_price_sek: 1
    });
    assert.equal(JSON.stringify(payload), original);
  }
});

test('active private app and admin reference import routes accept seven-leg V75 exports', async () => {
  for (const route of ['/app/api/import/reference-round', '/v1/import/reference-round']) {
    const { env, db } = createTestEnv();
    env.APP_PASSWORD = 'synthetic-app-password-with-high-entropy';
    env.ADMIN_TOKEN = 'synthetic-reference-admin-token';
    const headers = { 'content-type': 'application/json' };
    if (route.startsWith('/app')) headers.cookie = (await createAppSessionCookie(env)).split(';')[0];
    else headers.authorization = `Bearer ${env.ADMIN_TOKEN}`;
    const response = await worker.fetch(new Request(`https://example.test${route}`, { method: 'POST', headers, body: JSON.stringify(buildV75ReferenceRound()) }), env);
    assert.equal(response.status, 201, await response.clone().text());
    assert.equal((await response.json()).summary.raceCount, 7);
    assert.equal(db.prepare('SELECT game_type FROM game_rounds').get().game_type, 'V75');
  }
});
