import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { markOfficialRaceSourceGap } from '../src/import/official-source-gap.js';
import { captureRetryPlan, captureRetryScope, retryVerifiedGames, morningFailureReason, morningFailureCounts, morningStageError, morningPartWithPreviousAttempt } from '../src/morning-recovery.js';

const migration = readFileSync(new URL('../migrations/0068_historical_source_provenance_recovery.sql', import.meta.url), 'utf8');
const trigger = migration.match(/CREATE TRIGGER historical_recovery_epoch_source_records_update[\s\S]*?\nEND;/)?.[0];
assert.ok(trigger);

function fixture({ active = true, ignoreWrite = false, corruptWrite = false, metadata } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE source_records(id TEXT PRIMARY KEY, source_type TEXT, quality_status TEXT, metadata_json TEXT);
    CREATE TABLE historical_recovery_epoch(singleton INTEGER PRIMARY KEY, revision INTEGER);
    INSERT INTO historical_recovery_epoch VALUES(1,0);
    CREATE TABLE historical_recovery_runs(phase TEXT);
    ${trigger}
    INSERT INTO source_records VALUES('synthetic-source','official_provider','captured_unmapped','{"preserved":true}');`);
  if (active) db.exec("INSERT INTO historical_recovery_runs VALUES('inventory')");
  const observed = [];
  const env = { DB: { prepare(sql) { return { bind(...args) { return {
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async run() {
      const before = db.prepare('SELECT total_changes() n').get().n;
      if (!ignoreWrite) db.prepare(sql).run(...(corruptWrite ? [args[0], '{}', args[2]] : args));
      const changes = db.prepare('SELECT total_changes() n').get().n - before;
      observed.push(changes);
      return { success: true, meta: metadata === undefined ? { changes } : metadata };
    }
  }; } }; } } };
  return { db, env, observed };
}

test('source gap verification accepts D1 trigger-inclusive changes and preserves exact facts', async () => {
  for (const active of [false, true]) {
    const f = fixture({ active });
    const gap = { code:'sport_declaration_conflict', raceIndex:2 };
    for (let i=0; i<2; i++) {
      const result = await markOfficialRaceSourceGap(f.env, 'synthetic-source', gap);
      assert.equal(result.qualityStatus, 'captured_source_gap');
      assert.deepEqual(result.gap, gap);
      const actual = f.db.prepare('SELECT quality_status,metadata_json FROM source_records').get();
      assert.equal(actual.quality_status, 'captured_source_gap');
      assert.deepEqual(JSON.parse(actual.metadata_json), { preserved:true, normalizationStatus:'source_gap', sourceGap:gap });
    }
    assert.deepEqual(f.observed, active ? [2,2] : [1,1]);
    assert.equal(f.db.prepare('SELECT revision FROM historical_recovery_epoch').get().revision, active ? 2 : 0);
    f.db.close();
  }
});

test('nonstandard metadata requires an exact persisted row; ignored or conflicting writes fail closed', async () => {
  for (const metadata of [{}, {changes:0}, {changes:3}, {changes:null}]) {
    const f = fixture({metadata});
    await markOfficialRaceSourceGap(f.env, 'synthetic-source', {code:'missing_starts_array'});
    f.db.close();
  }
  for (const fault of [{ignoreWrite:true}, {corruptWrite:true}]) {
    const f = fixture({...fault, metadata:{changes:2}});
    await assert.rejects(markOfficialRaceSourceGap(f.env, 'synthetic-source', {code:'missing_starts_array'}), /source gap status was not persisted/);
    await assert.rejects(markOfficialRaceSourceGap(f.env, 'synthetic-missing', {code:'missing_starts_array'}), /source record was not found/);
    f.db.close();
  }
});

const dates = ['2099-01-01','2099-01-02','2099-01-03'];
const a = `GS75_${dates[0]}_synthetic-a`, b = `V75_${dates[0]}_synthetic-b`;
test('recovery scope retries failed games or failed calendar dates, never successful games on a good date', () => {
  const plan = captureRetryPlan([{date:dates[0],gameId:a},{date:dates[0],gameId:a},{date:dates[1],gameId:`V86_${dates[1]}_synthetic`},{date:dates[1]}]);
  assert.deepEqual(plan, [{date:dates[0],gameIds:[a]}, {date:dates[1],gameIds:null}]);
  const scope = captureRetryScope(dates, plan);
  assert.deepEqual([...scope.keys()], dates.slice(0,2));
  assert.deepEqual(retryVerifiedGames([{id:a},{id:b}],scope.get(dates[0])), {games:[{id:a}],unresolved:[]});
  assert.deepEqual(retryVerifiedGames([{id:b}], scope.get(dates[0])), {games:[],unresolved:[a]});
  assert.equal(scope.get(dates[1]), null);
  assert.deepEqual([...captureRetryScope(dates).keys()], dates);
  for (const invalid of [null, [], [{date:'2099-02-01',gameIds:null}], [{date:dates[0],gameIds:[`V85_${dates[0]}_synthetic`]}], [{date:dates[0],gameIds:[a,a]}]]) {
    assert.throws(() => captureRetryScope(dates, invalid), /invalid morning capture retry/);
  }
});

test('failure categories and preceding attempt survive recovery without leaking raw details', () => {
  const reasons = [Error('official source gap status was not persisted'), Error('official sport check requires trotting races'), Error('official game races differ from verified calendar'), Error('synthetic unrecognized detail')].map(morningFailureReason);
  assert.deepEqual(morningFailureCounts(reasons), {source_gap_status_not_persisted:1,sport_declaration_conflict:1,sport_validation:1,unclassified:1});
  const failureCounts = {sport_validation:1};
  const error = morningStageError('1 scheduled live capture operation(s) failed', {failureCounts, captureRetryPlan:[{date:dates[0],gameIds:[a]}]});
  assert.equal(Object.keys(error).includes('morningDetails'), false);
  assert.deepEqual(error.morningDetails.failureCounts,failureCounts);
  const part = morningPartWithPreviousAttempt({name:'live_capture_morning',ok:true}, {ok:false,error:error.message, cost:{rowsRead:2}, failureCounts, captureRetryPlan:error.morningDetails.captureRetryPlan});
  assert.equal(part.ok,true);
  assert.equal(part.previousAttempt.ok,false);
  assert.deepEqual(part.previousAttempt.cost,{rowsRead:2});
  assert.deepEqual(part.previousAttempt.failureCounts,failureCounts);
  assert.equal(JSON.stringify(part).includes(a), false);
});
