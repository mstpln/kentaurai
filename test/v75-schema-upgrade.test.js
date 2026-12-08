import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { GAME_TYPE_CONFIG, ACTIVE_GAME_TYPES, getGameLegCount, gameLegCountSql, isSupportedGameDate } from '../src/game-types.js';

const migrationDir = new URL('../migrations/', import.meta.url);
const upgrade = readFileSync(new URL('0072_v75_game_support.sql', migrationDir), 'utf8');

function oldDatabase() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(migrationDir).filter(name => name.endsWith('.sql') && name < '0072').sort()) {
    db.exec(readFileSync(new URL(name, migrationDir), 'utf8'));
  }
  return db;
}

test('V75 forward migration preserves populated V85/V86 rows, indexes and foreign keys', () => {
  const db = oldDatabase();
  db.exec(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('source_upgrade','official_provider','synthetic:upgrade','2026-09-01T10:00:00Z','normalized_verified_subset');
    INSERT INTO horses(id,canonical_name) VALUES('horse_upgrade','Synthetic migration horse');`);
  for (const type of ['V85', 'V86']) {
    db.prepare('INSERT INTO game_rounds(id,game_type,round_date) VALUES(?,?,?)').run(`round_${type}`, type, '2026-09-01');
    db.prepare(`INSERT INTO game_round_final_results(game_round_id,game_type,source_record_id,captured_at,status,
      payouts_json,highest_payout_sek,created_at,updated_at) VALUES(?,?,'source_upgrade','2026-09-01T22:00:00Z',
      'results','{"8":{"payoutSek":1234.56}}',1234.56,'old-created','old-updated')`).run(`round_${type}`, type);
    db.prepare(`INSERT INTO travdata_manual_systems(id,game_round_id,game_type,system_name,selections_json,row_count,
      stake_sek,created_at,updated_at,settlement_state,payout_sek,net_sek,correct_legs,deleted_at)
      VALUES(?,?,?,'Synthetic preserved system','[[1],[1],[1],[1,2],[1,2],[1,2],[1,2],[1,2]]',32,
      ?,'old-created','old-updated','settled',1234.56,1000,8,'old-tombstone')`)
      .run(`system_${type}`, `round_${type}`, type, type === 'V85' ? 16 : 8);
    db.prepare(`INSERT INTO external_horse_stat_snapshots(id,horse_id,game_round_id,context_type,context_label,
      starts,wins,observed_at,source_record_id,created_at) VALUES(?,'horse_upgrade',?,?,?,10,3,
      '2026-08-31T12:00:00Z','source_upgrade','old-created')`).run(`stat_${type}`, `round_${type}`, type.toLowerCase(), type);
  }
  const tables = ['game_round_final_results', 'travdata_manual_systems', 'external_horse_stat_snapshots'];
  const before = tables.map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
  db.exec('BEGIN');
  db.exec(upgrade);
  db.exec('COMMIT');
  assert.deepEqual(tables.map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()), before);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const indexes = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(row => row.name));
  for (const index of ['idx_game_round_final_results_source','idx_game_round_final_results_payout',
    'idx_external_horse_stats_horse_context_time','idx_external_horse_stats_round',
    'idx_travdata_manual_systems_round','idx_travdata_manual_systems_unsettled','idx_source_records_live_game_pending']) {
    assert.ok(indexes.has(index), index);
  }
  db.prepare("INSERT INTO game_rounds(id,game_type,round_date) VALUES('round_V75','V75','2026-11-28')").run();
  assert.doesNotThrow(() => db.prepare(`INSERT INTO game_round_final_results(game_round_id,game_type,source_record_id,
    captured_at,status,payouts_json) VALUES('round_V75','V75','source_upgrade','2026-11-28T22:00:00Z','results','{}')`).run());
  assert.doesNotThrow(() => db.prepare(`INSERT INTO travdata_manual_systems(id,game_round_id,game_type,system_name,
    selections_json,row_count,stake_sek,created_at,updated_at) VALUES('system_V75','round_V75','V75','Synthetic',
    '[[1],[1],[1],[1,2,3,4],[1,2,3,4],[1,2,3,4,5],[1,2,3,4,5]]',400,240,'now','now')`).run());
  assert.doesNotThrow(() => db.prepare(`INSERT INTO external_horse_stat_snapshots(id,horse_id,context_type,
    context_label,observed_at,source_record_id) VALUES('stat_V75','horse_upgrade','v75','V75','now','source_upgrade')`).run());
  assert.throws(() => db.prepare("UPDATE travdata_manual_systems SET game_type='V99' WHERE id='system_V75'").run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE game_round_final_results SET source_record_id='missing'").run(), /FOREIGN KEY/);
  db.close();
});

test('game rules keep active tracking separate from historical support and reject unsupported V75 dates', () => {
  assert.deepEqual(ACTIVE_GAME_TYPES, ['V75','V86']);
  assert.equal(getGameLegCount('V75'), 7);
  assert.equal(getGameLegCount('V85'), 8);
  assert.equal(GAME_TYPE_CONFIG.V85.linePriceSek, 0.5);
  assert.equal(isSupportedGameDate('V75', '2026-11-27'), false);
  assert.equal(isSupportedGameDate('V75', '2026-11-28'), true);
  assert.equal(isSupportedGameDate('V75', '2027-02-31'), false);
  assert.equal(isSupportedGameDate('V75', null), false);
  assert.equal(getGameLegCount('V99'), null);
  assert.throws(() => gameLegCountSql('gr.game_type; DROP TABLE game_rounds'), /column identifier/);
});
