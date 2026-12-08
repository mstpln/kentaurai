import test from 'node:test';
import assert from 'node:assert/strict';
import { stableId } from '../src/ids.js';
import { V75_BACKFILL_VERSION } from '../src/import/v75-backfill.js';
import { createTestEnv } from './helpers/d1.js';
import {
  V75_RECOVERY_DIAGNOSTIC_SQL, V75_DIAGNOSTIC_MAX_FAMILY_ROWS,
  V75_DIAGNOSTIC_MAX_RESPONSE_BYTES, V75_DIAGNOSTIC_MAX_ROWS_READ,
  createV75RecoveryDiagnosticClient, diagnoseV75Recovery,
  sanitizeV75RecoveryDiagnostic, formatV75RecoveryDiagnostic
} from '../scripts/diagnose-v75-recovery.mjs';

const START = '2026-11-28', END = '2026-12-08';
const NOW = new Date('2026-12-08T12:00:00.000Z');
const RANGE = { startDate: START, endDate: END };
const SECRET_MARKER = 'SYNTHETIC_PRIVATE_VALUE_NOT_FOR_OUTPUT';
const CONFIG = {
  CLOUDFLARE_API_TOKEN: 'synthetic-diagnostic-token', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  D1_DATABASE_ID: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', V75_START_DATE: START, V75_END_DATE: END
};
const jobId = (start = START, end = END) => stableId('backfill', V75_BACKFILL_VERSION, start, end);
const params = (start = START, end = END) => [jobId(start, end), start, end];
const json = (body, options = {}) => new Response(JSON.stringify(body), {
  status: 200, ...options, headers: { 'content-type': 'application/json', ...options.headers }
});
const envelope = (row, changes = {}) => ({ success: true,
  result: [{ success: true, results: [row], meta: { rows_read: 120, rows_written: 0, changes: 0, changed_db: false }, ...changes }] });

function fixture() {
  const context = createTestEnv(), { db } = context;
  for (const id of ['synthetic-current-source', 'synthetic-other-source']) {
    db.prepare(`INSERT INTO source_records(id,source_type,fetched_at,raw_object_key,quality_status)
      VALUES(?,'official_provider','2026-12-08T10:00:00.000Z',?,'normalized_verified_subset')`).run(id, SECRET_MARKER);
  }
  db.prepare(`INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,phase,status,
    game_source_record_id,last_error,next_check_at,consecutive_errors,processed_dates,processed_rounds)
    VALUES(?,?,?,?,'snapshots','running','synthetic-current-source',?,'2026-12-08T12:05:00.000Z',1,3,0)`)
    .run(jobId(), START, END, END, 'official snapshot source representation count mismatch: horse_profile ' + SECRET_MARKER);
  db.prepare(`INSERT INTO official_snapshot_source_sync(source_record_id,status,horse_profile_count,
    horse_stat_count,horse_record_count,person_stat_count,skipped_unmapped_count,error_message)
    VALUES('synthetic-current-source','failed',2,1,1,2,0,?)`).run('official observation write was ignored or conflicted ' + SECRET_MARKER);
  for (const id of ['synthetic-horse-a', 'synthetic-horse-b', 'synthetic-horse-other']) {
    db.prepare('INSERT INTO horses(id,canonical_name) VALUES(?,?)').run(id, 'Synthetic diagnostic horse');
  }
  db.prepare(`INSERT INTO horse_profile_snapshots(id,horse_id,observed_at,age_years,source_record_id)
    VALUES('synthetic-profile-direct','synthetic-horse-a','2026-12-08',4,'synthetic-current-source'),
      ('synthetic-profile-borrowed','synthetic-horse-b','2026-12-01',5,'synthetic-other-source'),
      ('synthetic-profile-other','synthetic-horse-other','2026-12-08',6,'synthetic-other-source')`).run();
  db.prepare(`INSERT INTO horse_stat_snapshots(id,horse_id,observed_at,snapshot_scope,source_record_id)
    VALUES('synthetic-stat','synthetic-horse-a','2026-12-08','life','synthetic-current-source')`).run();
  db.prepare(`INSERT INTO horse_record_snapshots(id,horse_id,observed_at,record_scope,source_record_id)
    VALUES('synthetic-record','synthetic-horse-a','2026-12-08','current','synthetic-current-source')`).run();
  db.prepare(`INSERT INTO person_stat_snapshots(id,person_type,person_id,observed_at,stat_year,source_record_id)
    VALUES('synthetic-person-stat','driver','synthetic-driver','2026-12-08',2026,'synthetic-current-source')`).run();
  db.prepare(`INSERT INTO official_snapshot_observations
    (source_record_id,snapshot_family,entity_key,scope_key,observed_at,snapshot_id,factual_changed)
    VALUES('synthetic-current-source','horse_profile','synthetic-horse-a','profile','2026-12-08','synthetic-profile-direct',1),
      ('synthetic-current-source','horse_profile','synthetic-horse-b','profile','2026-12-08','synthetic-profile-borrowed',0),
      ('synthetic-other-source','horse_profile','synthetic-horse-other','profile','2026-12-08','synthetic-profile-other',1),
      ('synthetic-current-source','horse_record','synthetic-horse-a','current:0','2026-12-08','synthetic-record',1)`).run();
  return context;
}

function readRow(db, start = START, end = END) {
  return db.prepare(V75_RECOVERY_DIAGNOSTIC_SQL).get(...params(start, end));
}
function report(row) {
  return sanitizeV75RecoveryDiagnostic(row, RANGE, { requests: 1, rowsRead: 120 });
}

test('one parameterized read-only SQL statement classifies errors and counts only the current source', () => {
  const { db } = fixture();
  const before = db.prepare('SELECT total_changes() n').get().n;
  db.exec('PRAGMA query_only=ON');
  const row = readRow(db), result = report(row);
  assert.equal(db.prepare('SELECT total_changes() n').get().n, before);
  assert.equal(result.jobFound, true);
  assert.equal(result.jobStatus, 'running');
  assert.equal(result.phase, 'snapshots');
  assert.equal(result.jobReportedError, 'snapshot_count_horse_profile');
  assert.equal(result.snapshotReportedError, 'snapshot_observation_conflict');
  assert.equal(result.snapshotSyncStatus, 'failed');
  assert.deepEqual(result.snapshotFamilies.horse_profile, {
    recordedAtLastAttempt: 2, directSnapshots: 1, observations: 2, borrowedSnapshots: 1,
    representedSnapshots: 2, countsCapped: false, recordedCountComparison: 'match'
  });
  assert.equal(result.snapshotFamilies.horse_record.representedSnapshots, 1, 'own observations do not double-count snapshots');
  assert.equal(result.snapshotFamilies.person_stat.recordedCountComparison, 'different');
  assert.equal(result.counters.processedRounds, 0);
  const output = JSON.stringify(result) + formatV75RecoveryDiagnostic(result);
  assert.doesNotMatch(output, /SYNTHETIC_PRIVATE|synthetic-current-source|synthetic-horse|synthetic-profile|game_source_record_id|last_error|error_message|raw_object_key/);
  assert.match(output, /not expected total facts or missing\/recovered race counts/);
  const plan = db.prepare('EXPLAIN QUERY PLAN ' + V75_RECOVERY_DIAGNOSTIC_SQL).all(...params());
  const details = plan.map(value => value.detail).join('\n');
  for (const table of ['horse_profile_snapshots', 'horse_stat_snapshots', 'horse_record_snapshots', 'person_stat_snapshots']) {
    assert.match(details, new RegExp('SEARCH ' + table + ' USING INDEX idx_' + table + '_source_record'));
  }
  assert.match(details, /SEARCH official_snapshot_observations USING (?:COVERING )?INDEX [^\n]+source_record_id=\?/);
  assert.doesNotMatch(details, /SCAN (?:v75_backfill_jobs|source_records|official_snapshot_observations|horse_profile_snapshots|horse_stat_snapshots|horse_record_snapshots|person_stat_snapshots)\b/);
  db.close();
});

test('exact range scope and missing job/source/sync remain distinct from zero', () => {
  const { db } = fixture();
  const absent = report(readRow(db, START, START));
  assert.equal(absent.jobFound, false);
  assert.equal(absent.jobStatus, null);
  assert.equal(absent.jobReportedError, 'unavailable');
  assert.equal(absent.sourceState, 'no_job');
  assert.equal(absent.snapshotSyncStatus, 'unavailable');
  assert.equal(absent.counters.processedRounds, null);
  assert.equal(absent.snapshotFamilies.horse_profile.representedSnapshots, null);
  assert.equal(db.prepare(V75_RECOVERY_DIAGNOSTIC_SQL).get(jobId(), START, START).job_found, 0,
    'matching an ID alone cannot bypass the declared range');

  db.prepare('UPDATE v75_backfill_jobs SET game_source_record_id=NULL WHERE id=?').run(jobId());
  const noSource = report(readRow(db));
  assert.equal(noSource.jobFound, true);
  assert.equal(noSource.sourceState, 'no_current_source');
  assert.equal(noSource.snapshotFamilies.horse_profile.directSnapshots, null);

  db.prepare("UPDATE v75_backfill_jobs SET game_source_record_id='synthetic-current-source' WHERE id=?").run(jobId());
  db.prepare("DELETE FROM official_snapshot_source_sync WHERE source_record_id='synthetic-current-source'").run();
  const noSync = report(readRow(db));
  assert.equal(noSync.sourceFound, true);
  assert.equal(noSync.snapshotSyncStatus, 'missing');
  assert.equal(noSync.snapshotReportedError, 'unavailable');
  assert.equal(noSync.snapshotFamilies.horse_profile.recordedAtLastAttempt, null);
  assert.equal(noSync.snapshotFamilies.horse_profile.representedSnapshots, 2);
  assert.equal(noSync.snapshotFamilies.horse_profile.recordedCountComparison, 'unknown');
  db.close();
});

test('private saved errors are classified inside SQL into closed reported categories', () => {
  const { db } = fixture();
  const cases = [
    [null, 'none_recorded'], ['', 'none_recorded'],
    ['official snapshot write was ignored or conflicted', 'snapshot_identity_conflict'],
    ['official observation write was ignored or conflicted', 'snapshot_observation_conflict'],
    ...['horse_profile', 'horse_stat', 'horse_record', 'person_stat'].map(family =>
      ['official snapshot source representation count mismatch: ' + family, 'snapshot_count_' + family]),
    ['official snapshot source representation count mismatch: unexpected', 'snapshot_count_unknown'],
    ['official snapshot insert outcome is unknown', 'snapshot_write_unverified'],
    ['official observation insert outcome is unknown', 'snapshot_write_unverified'],
    ['horse.age must be an integer between 0 and 9007199254740991 when present', 'parser_invalid_fact'],
    ['driver.statistics.years must be an object when present', 'parser_invalid_fact'],
    ['official source contains conflicting driver annual statistics values for a private identity', 'parser_invalid_fact'],
    ['captured raw object is not valid JSON: private content', 'parser_invalid_fact'],
    ['captured raw object was not found', 'raw_unavailable'],
    ['source record is not a normalized official raw capture', 'source_not_normalized'],
    ['D1_ERROR: UNIQUE constraint failed: private_details', 'db_constraint'],
    ['D1_ERROR: SQLITE_BUSY database is locked', 'db_busy'],
    ['D1_ERROR: database is overloaded', 'db_busy'],
    ['D1_ERROR: query timed out', 'db_timeout'],
    ['Too many API requests by single Worker invocation', 'db_quota'],
    ["Your account has exceeded D1's free tier daily row read limit", 'db_quota'],
    ['D1_ERROR: other private response', 'db_other'],
    ['unrecognized private error', 'unknown']
  ];
  for (const [message, expected] of cases) {
    const privateText = message == null || message === '' ? message
      : message + '\n' + SECRET_MARKER + '\n::error:: https://synthetic.invalid/private-token';
    db.prepare('UPDATE v75_backfill_jobs SET last_error=? WHERE id=?').run(privateText, jobId());
    db.prepare("UPDATE official_snapshot_source_sync SET error_message=? WHERE source_record_id='synthetic-current-source'").run(privateText);
    const row = readRow(db);
    assert.equal(row.job_reported_error, expected, message);
    assert.equal(row.snapshot_reported_error, expected, message);
    assert.doesNotMatch(JSON.stringify(row), /SYNTHETIC_PRIVATE|private-token|::error::|private_details/,
      'raw errors must never be part of the D1 response, even before client sanitization');
    assert.doesNotMatch(JSON.stringify(report(row)), /SYNTHETIC_PRIVATE|private-token|::error::/);
  }
  db.close();
});

test('family caps produce explicit unknown totals rather than exact sentinel counts', () => {
  const { db } = fixture();
  const count = V75_DIAGNOSTIC_MAX_FAMILY_ROWS + 1;
  db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?)
    INSERT INTO horses(id,canonical_name) SELECT 'synthetic-cap-horse-'||i,'Synthetic cap horse' FROM n`).run(count);
  db.prepare(`INSERT INTO horse_profile_snapshots(id,horse_id,observed_at,source_record_id)
    SELECT 'synthetic-cap-profile-'||id,id,'2026-12-08','synthetic-current-source'
    FROM horses WHERE id LIKE 'synthetic-cap-horse-%'`).run();
  db.prepare(`INSERT INTO official_snapshot_observations
    (source_record_id,snapshot_family,entity_key,scope_key,observed_at,snapshot_id,factual_changed)
    SELECT 'synthetic-current-source','horse_profile',horse_id,'profile','2026-12-08',id,1
    FROM horse_profile_snapshots WHERE id LIKE 'synthetic-cap-profile-%'`).run();
  const row = readRow(db), result = report(row);
  assert.equal(row.horse_profile_direct, count);
  assert.equal(row.horse_profile_observations, count);
  assert.equal(result.snapshotFamilies.horse_profile.countsCapped, true);
  assert.equal(result.snapshotFamilies.horse_profile.directSnapshots, null);
  assert.equal(result.snapshotFamilies.horse_profile.observations, null);
  assert.equal(result.snapshotFamilies.horse_profile.borrowedSnapshots, null);
  assert.equal(result.snapshotFamilies.horse_profile.representedSnapshots, null);
  assert.equal(result.snapshotFamilies.horse_profile.recordedCountComparison, 'unknown');
  assert.equal(result.snapshotFamilies.horse_stat.countsCapped, false);
  db.close();
});

test('diagnostic client sends exactly one fixed SELECT with bound scope and zero writes', async () => {
  const { db } = fixture();
  db.exec('PRAGMA query_only=ON');
  const calls = [];
  const client = createV75RecoveryDiagnosticClient(CONFIG, { now: NOW,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/' + CONFIG.CLOUDFLARE_ACCOUNT_ID
        + '/d1/database/' + CONFIG.D1_DATABASE_ID + '/query');
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'manual');
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(options.headers.authorization, 'Bearer ' + CONFIG.CLOUDFLARE_API_TOKEN);
      const body = JSON.parse(options.body);
      assert.equal(body.sql, V75_RECOVERY_DIAGNOSTIC_SQL);
      assert.deepEqual(body.params, params());
      assert.equal(Object.keys(body).length, 2);
      assert.ok(!body.sql.includes(START), 'dates must be bound, not interpolated');
      const row = db.prepare(body.sql).get(...body.params);
      return json(envelope(row));
    }
  });
  const output = await client.read();
  assert.equal(output.cost.requests, 1);
  assert.equal(output.cost.rowsWritten, 0);
  assert.equal(output.readOnly, true);
  assert.equal(output.privateIdsReturned, false);
  await assert.rejects(client.read(), /request_budget_exhausted/);
  assert.equal(calls.length, 1);
  db.close();
});

test('configuration and scope reject injection before any request; blank end date uses Stockholm today', async () => {
  const invalid = [
    { CLOUDFLARE_ACCOUNT_ID: 'bad/path' }, { D1_DATABASE_ID: 'not-a-uuid' },
    { CLOUDFLARE_ACCOUNT_ID: CONFIG.CLOUDFLARE_ACCOUNT_ID + '\n' }, { D1_DATABASE_ID: CONFIG.D1_DATABASE_ID + '\n' },
    { CLOUDFLARE_API_TOKEN: '' }, { CLOUDFLARE_API_TOKEN: 'value\nheader' },
    { V75_START_DATE: '2026-11-27' }, { V75_END_DATE: '2026-12-09' },
    { V75_START_DATE: '2026-11-31' }, { V75_END_DATE: '2026-11-27' },
    { V75_START_DATE: "2026-11-28'; DROP TABLE horses" }
  ];
  let requests = 0;
  for (const change of invalid) {
    await assert.rejects(diagnoseV75Recovery({ ...CONFIG, ...change }, { now: NOW,
      fetchImpl: async () => { requests++; throw new Error(SECRET_MARKER); } }), /configuration_invalid/);
  }
  assert.equal(requests, 0);
  const { db } = fixture();
  const output = await diagnoseV75Recovery({ ...CONFIG, V75_START_DATE: undefined, V75_END_DATE: '' }, {
    now: new Date('2026-12-08T23:15:00.000Z'), fetchImpl: async (_url, options) => {
      const request = JSON.parse(options.body);
      assert.deepEqual(request.params.slice(1), [START, '2026-12-09']);
      return json(envelope(db.prepare(request.sql).get(...request.params)));
    }
  });
  assert.equal(output.endDate, '2026-12-09');
  assert.equal(output.jobFound, false);
  db.close();
});

test('transport, redirects and HTTP errors never retry or expose response bodies', async () => {
  for (const status of [301, 302, 307, 400, 401, 403, 429, 500, 503]) {
    let calls = 0;
    const client = createV75RecoveryDiagnosticClient(CONFIG, { now: NOW,
      fetchImpl: async () => { calls++; return json({ private: SECRET_MARKER }, { status }); }
    });
    await assert.rejects(client.read(), error => {
      assert.equal(error.message, 'v75_recovery_diagnostic_http_rejected');
      return true;
    });
    await assert.rejects(client.read(), /request_budget_exhausted/);
    assert.equal(calls, 1);
  }
  await assert.rejects(diagnoseV75Recovery(CONFIG, { now: NOW,
    fetchImpl: async () => { throw new Error(SECRET_MARKER + CONFIG.CLOUDFLARE_API_TOKEN); }
  }), error => error.message === 'v75_recovery_diagnostic_transport_unavailable');
});

test('response byte bounds, D1 failure and write/read budget checks fail closed', async () => {
  const { db } = fixture();
  const row = readRow(db);
  const cases = [
    [() => json({}, { headers: { 'content-length': String(V75_DIAGNOSTIC_MAX_RESPONSE_BYTES + 1) } }), 'response_too_large'],
    [() => new Response(' '.repeat(V75_DIAGNOSTIC_MAX_RESPONSE_BYTES + 1), { headers: { 'content-type': 'application/json' } }), 'response_too_large'],
    [() => new Response('{broken ' + SECRET_MARKER, { headers: { 'content-type': 'application/json' } }), 'response_invalid'],
    [() => json(envelope(row), { headers: { 'content-type': 'text/html' } }), 'response_invalid'],
    [() => json({ success: false, errors: [{ message: SECRET_MARKER }] }), 'query_failed'],
    [() => json({ success: true, result: [] }), 'query_failed'],
    [() => json(envelope(row, { meta: { rows_read: 1, rows_written: 1 } })), 'write_detected'],
    [() => json(envelope(row, { meta: { rows_read: 1, rows_written: 0, changed_db: true } })), 'write_detected'],
    [() => json(envelope(row, { meta: { rows_read: 1, rows_written: 0, changes: 1 } })), 'write_detected'],
    [() => json(envelope(row, { meta: { rows_read: V75_DIAGNOSTIC_MAX_ROWS_READ + 1, rows_written: 0 } })), 'read_budget_exceeded'],
    [() => json(envelope(row, { meta: { rows_read: SECRET_MARKER, rows_written: 0 } })), 'read_budget_exceeded'],
    [() => json(envelope(row, { results: [row, row] })), 'diagnostic_shape_invalid'],
    [() => json(envelope({ ...row, private_error: SECRET_MARKER })), 'diagnostic_shape_invalid']
  ];
  for (const [response, code] of cases) {
    let calls = 0;
    await assert.rejects(diagnoseV75Recovery(CONFIG, { now: NOW,
      fetchImpl: async () => { calls++; return response(); }
    }), error => {
      assert.equal(error.message, 'v75_recovery_diagnostic_' + code);
      assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE/);
      return true;
    });
    assert.equal(calls, 1);
  }
  db.close();
});

test('response sanitization rejects untrusted categories, nested facts and malformed timestamps', () => {
  const { db } = fixture();
  const row = readRow(db);
  for (const change of [
    { job_reported_error: SECRET_MARKER }, { snapshot_reported_error: { raw: SECRET_MARKER } },
    { job_status: SECRET_MARKER }, { phase: SECRET_MARKER }, { source_state: SECRET_MARKER },
    { sync_status: SECRET_MARKER }, { next_check_at: '2026-12-08T12:05:00' },
    { next_check_at: '2026-12-08T12:05:00.000Z\n' + SECRET_MARKER },
    { horse_profile_recorded: { raw: SECRET_MARKER } }, { horse_profile_direct: -1 },
    { horse_profile_borrowed: row.horse_profile_observations + 1 }, { job_found: 2 },
    { source_found: 0 }, { sync_found: 0 }, { processed_dates: 367 }
  ]) assert.throws(() => report({ ...row, ...change }), /diagnostic_shape_invalid/);
  db.prepare('UPDATE v75_backfill_jobs SET next_check_at=? WHERE id=?').run(SECRET_MARKER, jobId());
  assert.equal(report(readRow(db)).nextCheckAt, null, 'invalid stored time never crosses SQL as arbitrary text');
  db.close();
});
