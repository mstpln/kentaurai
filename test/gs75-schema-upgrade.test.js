import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migrations=new URL('../migrations/',import.meta.url);

test('GS75 D1 forward migration preserves V75/V85/V86 payouts, systems, statistics and foreign keys',()=>{
  const db=new DatabaseSync(':memory:');
  const files=readdirSync(migrations).filter(name=>name.endsWith('.sql') && name<'0077').sort();
  for(const name of files)db.exec(readFileSync(new URL(name,migrations),'utf8'));
  db.exec(`INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status)
    VALUES('gs75_upgrade_source','official_provider','synthetic:gs75-upgrade',
      '2026-12-01T10:00:00Z','normalized_verified_subset');
    INSERT INTO horses(id,canonical_name) VALUES('gs75_upgrade_horse','Synthetic preservation horse');`);
  for(const type of ['V75','V85','V86']){
    const round='gs75_preexisting_'+type;
    db.prepare('INSERT INTO game_rounds(id,game_type,round_date) VALUES(?,?,?)').run(round,type,'2026-12-01');
    db.prepare(`INSERT INTO game_round_final_results(game_round_id,game_type,source_record_id,captured_at,status,
      payouts_json,highest_payout_sek,created_at,updated_at)
      VALUES (?,?,'gs75_upgrade_source','2026-12-01T21:00:00Z','results',
        '{"7":{"payoutSek":125.75}}',125.75,'preserved-created','preserved-updated')`).run(round,type);
    db.prepare(`INSERT INTO travdata_manual_systems(id,game_round_id,game_type,system_name,
      selections_json,row_count,stake_sek,created_at,updated_at,settlement_state)
      VALUES(?,?,?,'Synthetic preserved','[[1],[1],[1],[1,2],[1,2],[1,2],[1,2]]',16,16,
      'preserved-created','preserved-updated','settled')`)
      .run('gs75_preexisting_ticket_'+type,round,type);
    db.prepare(`INSERT INTO external_horse_stat_snapshots
      (id,horse_id,game_round_id,context_type,context_label,starts,wins,observed_at,source_record_id,created_at)
      VALUES(?,'gs75_upgrade_horse',?,?,?,10,3,'2026-12-01T12:00:00Z',
      'gs75_upgrade_source','preserved-created')`)
      .run('gs75_preexisting_stat_'+type,round,type.toLowerCase(),type);
  }
  const tables=['game_round_final_results','travdata_manual_systems','external_horse_stat_snapshots'];
  const oldRows=tables.map(t=>db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all());
  db.exec('BEGIN');
  db.exec(readFileSync(new URL('0077_gs75_game_support.sql',migrations),'utf8'));
  db.exec('COMMIT');
  assert.deepEqual(tables.map(t=>db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()),oldRows);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  const indexes=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(row=>row.name));
  for(const name of ['idx_game_round_final_results_source','idx_game_round_final_results_payout',
    'idx_external_horse_stats_horse_context_time','idx_external_horse_stats_round',
    'idx_travdata_manual_systems_round','idx_travdata_manual_systems_unsettled',
    'idx_source_records_live_game_pending'])assert.ok(indexes.has(name),name);
  db.prepare("INSERT INTO game_rounds(id,game_type,round_date) VALUES('gs75_new_round','GS75','2026-12-06')").run();
  db.prepare(`INSERT INTO game_round_final_results
    (game_round_id,game_type,source_record_id,captured_at,status,payouts_json)
    VALUES('gs75_new_round','GS75','gs75_upgrade_source','2026-12-06T22:00:00Z','results','{}')`).run();
  db.prepare(`INSERT INTO travdata_manual_systems
    (id,game_round_id,game_type,system_name,selections_json,row_count,stake_sek,created_at,updated_at)
    VALUES('gs75_new_ticket','gs75_new_round','GS75','Synthetic',
      '[[1],[1],[1],[1,2],[1,2],[1,2],[1,2]]',16,16,'now','now')`).run();
  db.prepare(`INSERT INTO external_horse_stat_snapshots
    (id,horse_id,game_round_id,context_type,context_label,observed_at,source_record_id)
    VALUES('gs75_new_stat','gs75_upgrade_horse','gs75_new_round','gs75','GS75','now','gs75_upgrade_source')`).run();
  assert.throws(()=>db.prepare("UPDATE game_round_final_results SET game_type='V99' WHERE game_round_id='gs75_new_round'").run(),/CHECK/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  db.close();
});
