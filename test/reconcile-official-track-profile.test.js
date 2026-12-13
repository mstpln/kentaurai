import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReconciliationSql } from '../scripts/reconcile-official-track-profile.mjs';
import { OFFICIAL_CORRECTIONS } from '../src/track-official-corrections.js';
import { createTestEnv } from './helpers/d1.js';

const makeRows=()=>Object.keys(OFFICIAL_CORRECTIONS).map((name,index)=>({
  id:'synthetic-track-'+index, canonical_name:name,country_code:'SE'
}));

test('private reconciliation fails closed on incomplete or ambiguous track identities',()=>{
  const rows=makeRows();
  assert.throws(()=>generateReconciliationSql(rows.slice(1)),/expected track missing/);
  assert.throws(()=>generateReconciliationSql([...rows, {...rows[0],id:'duplicate'}]),/ambiguous track match/);
  const external={id:'synthetic-norwegian',canonical_name:'Romme',country_code:'NO'};
  assert.doesNotThrow(()=>generateReconciliationSql([...rows,external]));
});

test('D1-compatible idempotent reconciliation updates seven official fields and appends sourced observations',()=>{
  const rows=makeRows(),{sql,found}=generateReconciliationSql(rows);
  assert.equal(found.size,6);
  assert.equal((sql.match(/UPDATE tracks SET /g)||[]).length,7);
  assert.equal((sql.match(/INSERT OR IGNORE INTO track_profile_fact_observations/g)||[]).length,7);
  assert.doesNotMatch(sql,/BEGIN TRANSACTION|COMMIT;/);
  assert.match(sql,/UPDATE tracks SET/);
  assert.doesNotMatch(sql,/DELETE FROM|DROP TABLE|UPDATE track_profile_fact_observations/i);
  assert.match(sql,/verified','official_sport'/);
  const {db}=createTestEnv();
  for(const [name,index] of Object.keys(OFFICIAL_CORRECTIONS).map((v,i)=>[v,i])){
    db.prepare('INSERT INTO tracks(id,canonical_name,country_code,home_stretch_m,angled_mobile_wing) VALUES (?,?,?,?,?)')
      .run('synthetic-track-'+index,name,'SE',100,1);
  }
  db.exec(sql);
  const first=db.prepare('SELECT home_stretch_m FROM tracks WHERE canonical_name=?').get('hagmyren');
  assert.equal(first.home_stretch_m,170);
  assert.equal(db.prepare("SELECT angled_mobile_wing FROM tracks WHERE canonical_name='romme'").get().angled_mobile_wing,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM track_profile_fact_observations').get().n,7);
  db.exec(sql);
  assert.equal(db.prepare('SELECT count(*) AS n FROM track_profile_fact_observations').get().n,7,'repeated import remains idempotent');
  const stored=db.prepare('SELECT source_type,source_url,evidence_type,verified_at,status FROM track_profile_fact_observations LIMIT 1').get();
  assert.equal(stored.source_type,'official_sport');
  assert.equal(stored.evidence_type,'verified');
  assert.match(stored.source_url,/^https:\/\/www\.travsport\.se/);
});
