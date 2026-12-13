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
  assert.deepEqual(ACTIVE_GAME_TYPES, ['V75','V86','GS75']);
  assert.equal(getGameLegCount('V75'), 7);
  assert.equal(getGameLegCount('GS75'), 7);
  assert.equal(GAME_TYPE_CONFIG.GS75.linePriceSek, 1);
  assert.deepEqual(GAME_TYPE_CONFIG.GS75.payoutTiers, [7, 6, 5]);
  assert.equal(getGameLegCount('V85'), 8);
  assert.equal(GAME_TYPE_CONFIG.V85.linePriceSek, 0.5);
  assert.equal(isSupportedGameDate('V75', '2026-11-27'), false);
  assert.equal(isSupportedGameDate('V75', '2026-11-28'), true);
  assert.equal(isSupportedGameDate('V75', '2027-02-31'), false);
  assert.equal(isSupportedGameDate('V75', null), false);
  assert.equal(getGameLegCount('V99'), null);
  assert.throws(() => gameLegCountSql('gr.game_type; DROP TABLE game_rounds'), /column identifier/);
});

test('snapshot checkpoint migration preserves a paused job and its already persisted facts', () => {
  const db = oldDatabase();
  for (const name of ['0072_v75_game_support.sql', '0073_v75_backfill_jobs.sql', '0074_v75_backfill_reporting.sql']) {
    db.exec(readFileSync(new URL(name, migrationDir), 'utf8'));
  }
  db.exec(`INSERT INTO source_records(id,source_type,external_id,fetched_at,raw_object_key,quality_status)
    VALUES('synthetic-paused-source','official_provider','game:synthetic-v75','2026-12-08T10:00:00Z',
      'synthetic-private-raw-key','normalized_verified_subset');
    INSERT INTO horses(id,canonical_name) VALUES('synthetic-paused-horse','Synthetic paused horse');
    INSERT INTO horse_profile_snapshots(id,horse_id,observed_at,age_years,source_record_id)
      VALUES('synthetic-paused-profile','synthetic-paused-horse','2026-12-08T10:00:00Z',5,'synthetic-paused-source');
    INSERT INTO official_snapshot_source_sync(source_record_id,status,horse_profile_count,error_message)
      VALUES('synthetic-paused-source','failed',0,'official snapshot insert outcome is unknown');
    INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,phase,status,game_source_record_id,
      normalize_cursor,last_error,next_check_at,consecutive_errors,processed_dates,reporting_version)
      VALUES('synthetic-paused-job','2026-11-28','2026-12-08','2026-12-05','snapshots','running',
        'synthetic-paused-source',95,'official snapshot insert outcome is unknown','2026-12-08T10:05:00Z',1,3,
        'v75-backfill-report-v1');`);
  const beforeJob = db.prepare('SELECT * FROM v75_backfill_jobs').get();
  const tables = ['source_records', 'horses', 'horse_profile_snapshots', 'official_snapshot_source_sync'];
  const facts = tables.map(table => db.prepare(`SELECT * FROM ${table}`).all());
  db.exec(readFileSync(new URL('0075_v75_snapshot_checkpoints.sql', migrationDir), 'utf8'));
  const { snapshot_cursor, snapshot_counts_json, ...afterJob } = db.prepare('SELECT * FROM v75_backfill_jobs').get();
  assert.deepEqual(afterJob, { ...beforeJob });
  assert.equal(snapshot_cursor, 0);
  assert.deepEqual(JSON.parse(snapshot_counts_json), {
    horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0, skippedUnmapped: 0
  });
  assert.deepEqual(tables.map(table => db.prepare(`SELECT * FROM ${table}`).all()), facts);
  assert.throws(() => db.prepare('UPDATE v75_backfill_jobs SET snapshot_cursor=-1').run(), /CHECK/);
  assert.throws(() => db.prepare('UPDATE v75_backfill_jobs SET snapshot_cursor=0.5').run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE v75_backfill_jobs SET snapshot_counts_json='invalid'").run(), /CHECK/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('Start Points page migration preserves an interrupted V75 job and existing observations', () => {
  const db = oldDatabase();
  for (const name of ['0072_v75_game_support.sql', '0073_v75_backfill_jobs.sql',
    '0074_v75_backfill_reporting.sql', '0075_v75_snapshot_checkpoints.sql']) {
    db.exec(readFileSync(new URL(name, migrationDir), 'utf8'));
  }
  db.exec(`INSERT INTO source_records(id,source_type,external_id,fetched_at,raw_object_key,quality_status)
    VALUES('source-sp','official_provider','game:synthetic','2026-12-08T10:00:00Z',
      'synthetic-only','normalized_verified_subset');
    INSERT INTO horses(id,canonical_name) VALUES('horse-sp','Synthetic Start Points horse');
    INSERT INTO horse_start_points(id,horse_id,points,observed_at,source_record_id)
      VALUES('sp-existing','horse-sp',900,'2026-12-08T10:00:00Z','source-sp');
    INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,phase,status,game_source_record_id,
      normalize_cursor,snapshot_cursor)
      VALUES('job-sp','2026-11-28','2026-12-08','2026-12-05','start_points','running','source-sp',90,8);`);
  const original = db.prepare('SELECT * FROM v75_backfill_jobs').get();
  const existing = db.prepare('SELECT * FROM horse_start_points').all();
  db.exec(readFileSync(new URL('0076_v75_start_points_checkpoints.sql', migrationDir), 'utf8'));
  const { start_points_cursor, ...job } = db.prepare('SELECT * FROM v75_backfill_jobs').get();
  assert.deepEqual(job, { ...original });
  assert.equal(start_points_cursor, 0);
  assert.deepEqual(db.prepare('SELECT * FROM horse_start_points').all(), existing);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.throws(() => db.prepare('UPDATE v75_backfill_jobs SET start_points_cursor=-1').run(), /CHECK/);
  assert.throws(() => db.prepare('UPDATE v75_backfill_jobs SET start_points_cursor=0.5').run(), /CHECK/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='index' AND name='idx_horse_start_points_source'").get().n, 1);
  db.close();
});
