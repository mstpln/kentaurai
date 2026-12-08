import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker-v079.js';
import { authorizeV75BackfillRequest, v75BackfillAuthSummary, v75BackfillWorkflowState } from '../src/v75-backfill-auth.js';
import { createTestEnv } from './helpers/d1.js';

const TOKEN = 'ab'.repeat(32);
const SHA = 'c'.repeat(40);
const START = '2026-11-28';
const END = '2026-12-08';
const NOW = Date.parse('2026-12-08T12:00:00.000Z');
const PREFIX = 'https://synthetic.example/v1/v75/backfill/';

function capability(now = NOW, changes = {}) {
  return { token: TOKEN, issued_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 30 * 60_000).toISOString(),
    start_date: START, end_date: END, deployment_sha: SHA, ...changes };
}

function environment(value = capability()) {
  return { ADMIN_TOKEN: 'synthetic-existing-admin', KENTAURAI_DEPLOY_SHA: SHA,
    V75_BACKFILL_CAPABILITY: JSON.stringify(value) };
}

function request(path = 'auth-check', method = 'GET', body = null, token = TOKEN) {
  return new Request(path.startsWith('https:') ? path : PREFIX + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body == null ? {} : { 'content-type': 'application/json' }) },
    ...(body == null ? {} : { body: JSON.stringify(body) })
  });
}

function privateEnv() {
  const context = createTestEnv();
  Object.assign(context.env, environment(capability(Date.now())));
  return context;
}

test('temporary V75 authorization exposes only the closed range and deployed SHA summary', async () => {
  const env = environment();
  const authorized = await authorizeV75BackfillRequest(request(), env, { now: NOW });
  assert.equal(authorized.kind, 'temporary');
  assert.deepEqual(v75BackfillAuthSummary(authorized), {
    ok: true, scope: 'v75_backfill', startDate: START, endDate: END, deploymentSha: SHA
  });
  assert.equal(JSON.stringify(authorized).includes(TOKEN), false);
  delete env.ADMIN_TOKEN;
  assert.equal((await authorizeV75BackfillRequest(request(), env, { now: NOW })).kind, 'temporary');
});

test('temporary V75 authorization rejects malformed, expired, future and overlong capabilities', async () => {
  const invalid = [
    null, [], {}, capability(NOW, { extra: 'unexpected' }),
    capability(NOW, { token: 'not-random-hex' }), capability(NOW, { token: TOKEN.toUpperCase() }),
    capability(NOW, { issued_at: '2026-12-08T11:59:59Z' }),
    capability(NOW, { issued_at: new Date(NOW + 1).toISOString() }),
    capability(NOW, { expires_at: new Date(NOW).toISOString() }),
    capability(NOW, { expires_at: new Date(NOW - 2000).toISOString() }),
    capability(NOW, { expires_at: new Date(NOW - 1000 + 60 * 60_000 + 1).toISOString() }),
    capability(NOW, { issued_at: new Date(NOW - 2 * 60 * 60_000).toISOString() }),
    capability(NOW, { deployment_sha: 'd'.repeat(40) }), capability(NOW, { deployment_sha: 'not-a-sha' })
  ];
  for (const value of invalid) {
    const result = await authorizeV75BackfillRequest(request(), environment(value), { now: NOW });
    assert.equal(result.status, 401, JSON.stringify(value));
    assert.deepEqual(await result.json(), { error: 'unauthorized' });
  }
  for (const raw of ['{broken', ' '.repeat(2049), 'null']) {
    const result = await authorizeV75BackfillRequest(request(), { ...environment(), V75_BACKFILL_CAPABILITY: raw }, { now: NOW });
    assert.equal(result.status, 401);
  }
  const missingSha = { ...environment(), KENTAURAI_DEPLOY_SHA: undefined };
  assert.equal((await authorizeV75BackfillRequest(request(), missingSha, { now: NOW })).status, 401);
  assert.equal((await authorizeV75BackfillRequest(request('auth-check', 'GET', null, 'wrong'), environment(), { now: NOW })).status, 401);
});

test('temporary V75 authorization requires a real supported bounded range', async () => {
  for (const dates of [
    { start_date: '2026-11-27' }, { start_date: '2026-11-31' },
    { start_date: '2026-12-09' }, { end_date: '2026-12-09' },
    { end_date: '2026-11-27' }, { end_date: '2026-12-08T00:00:00Z' }
  ]) {
    assert.equal((await authorizeV75BackfillRequest(request(), environment(capability(NOW, dates)), { now: NOW })).status, 401);
  }
  const later = Date.parse('2028-01-01T00:00:00.000Z');
  assert.equal((await authorizeV75BackfillRequest(request(), environment(capability(later, {
    start_date: START, end_date: '2027-12-01'
  })), { now: later })).status, 401);
});

test('temporary V75 authorization allows only the exact five route and method pairs', async () => {
  const env = environment();
  env.DB = { prepare: () => ({ bind: () => ({ first: async () => ({ start_date: START, end_date: END }) }) }) };
  for (const [path, method, body] of [
    ['auth-check', 'GET', null], ['status?job_id=synthetic-job', 'GET', null],
    ['report?job_id=synthetic-job', 'GET', null],
    ['start', 'POST', { start_date: START, end_date: END }],
    ['step', 'POST', { job_id: 'synthetic-job' }]
  ]) {
    assert.equal((await authorizeV75BackfillRequest(request(path, method, body), env, { now: NOW })).kind, 'temporary');
  }
  for (const [path, method] of [
    ['auth-check', 'POST'], ['start', 'GET'], ['step', 'GET'], ['status', 'POST'],
    ['report', 'POST'], ['status', 'DELETE'], ['auth-check/extra', 'GET'],
    ['../other', 'GET'], ['https://synthetic.example/v1/historical/backfill/status', 'GET'],
    ['https://synthetic.example/v1/storage-cleanup/auth-check', 'GET'],
    ['https://synthetic.example/v1/provider/capture', 'POST']
  ]) {
    assert.equal((await authorizeV75BackfillRequest(request(path, method), env, { now: NOW })).status, 401, `${method} ${path}`);
  }
});

test('temporary V75 request bodies and job lookup failures are rejected without private errors', async () => {
  const env = environment();
  for (const body of [[], { start_date: START, end_date: END, resume: 'yes' },
    { start_date: START, end_date: END, unexpected: true }]) {
    assert.equal((await authorizeV75BackfillRequest(request('start', 'POST', body), env, { now: NOW })).status, 400);
  }
  const malformed = new Request(PREFIX + 'start', { method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: '{private-invalid-json' });
  assert.deepEqual(await (await authorizeV75BackfillRequest(malformed, env, { now: NOW })).json(), { error: 'v75_backfill_request_invalid' });
  const oversized = request('start', 'POST', { text: 'x'.repeat(4097) });
  assert.equal((await authorizeV75BackfillRequest(oversized, env, { now: NOW })).status, 400);
  env.DB = { prepare: () => { throw new Error('PRIVATE_DATABASE_DETAILS'); } };
  const failed = await authorizeV75BackfillRequest(request('status?job_id=synthetic-job'), env, { now: NOW });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: 'v75_backfill_authorization_unavailable' });
});

test('deployed Worker chain accepts scoped start/status and returns the exact auth-check contract', async () => {
  const { env, db, objects } = privateEnv();
  const auth = await worker.fetch(request(), env, {});
  assert.equal(auth.status, 200);
  assert.deepEqual(await auth.json(), { ok: true, scope: 'v75_backfill', startDate: START, endDate: END, deploymentSha: SHA });
  const started = await worker.fetch(request('start', 'POST', { start_date: START, end_date: END }), env, {});
  assert.equal(started.status, 201);
  const job = await started.json();
  assert.equal(job.start_date, START);
  assert.equal(job.end_date, END);
  assert.equal(db.prepare('SELECT count(*) n FROM v75_backfill_jobs').get().n, 1);
  assert.equal(objects.size, 0, 'starting a job does not claim data recovery');
  const status = await worker.fetch(request(`status?job_id=${job.id}`), env, {});
  assert.equal(status.status, 200);
  assert.equal((await status.json()).id, job.id);
  const report = await worker.fetch(request(`report?job_id=${job.id}`), env, {});
  assert.equal(report.status, 200);
  const coverage = await report.json();
  assert.equal(coverage.version, 'v75-backfill-report-v1');
  assert.equal(coverage.discoveryComplete, false);
  assert.equal(coverage.rawFactsReturned, false);
  assert.equal(coverage.sourceIdsReturned, false);
  db.prepare("UPDATE v75_backfill_jobs SET status='completed' WHERE id=?").run(job.id);
  const completed = await worker.fetch(request('step', 'POST', { job_id: job.id }), env, {});
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).status, 'completed');
  env.V75_BACKFILL_CAPABILITY = '{}';
  const revoked = await worker.fetch(request(), env, {});
  assert.equal(revoked.status, 401);
  assert.deepEqual(await revoked.json(), { error: 'unauthorized' });
});

test('temporary start, step and status return only progress while admin retains private provenance', async () => {
  const { env, db, objects } = privateEnv();
  const initial = await worker.fetch(request('start', 'POST', { start_date: START, end_date: END }), env, {});
  const job = await initial.json();
  db.prepare("INSERT INTO source_records(id,source_type,fetched_at) VALUES('synthetic-private-source','official_provider',?)")
    .run(new Date(NOW).toISOString());
  db.prepare(`INSERT INTO xlabs_backfill_jobs(id,start_date,end_date,next_date,status)
    VALUES('synthetic-private-xlabs',?,?,?,'completed')`).run(START, END, END);
  db.prepare(`UPDATE v75_backfill_jobs SET status='completed',
    calendar_source_record_id='synthetic-private-source',game_source_record_id='synthetic-private-source',
    game_ids_json='["synthetic-private-game"]',xlabs_job_id='synthetic-private-xlabs',
    last_error='SYNTHETIC_PRIVATE_PROVIDER_ERROR',lease_token='synthetic-private-lease',lease_until=?
    WHERE id=?`).run(new Date(NOW + 60_000).toISOString(), job.id);
  const allowed = ['id', 'version', 'status', 'phase', 'start_date', 'end_date', 'next_date',
    'next_game_index', 'normalize_cursor', 'snapshot_cursor', 'processed_dates', 'processed_rounds', 'reused_rounds',
    'consecutive_errors', 'next_check_at', 'done'].sort();
  for (const [path, method, body, expectedStatus] of [
    ['start', 'POST', { start_date: START, end_date: END }, 201],
    ['step', 'POST', { job_id: job.id }, 200],
    [`status?job_id=${job.id}`, 'GET', null, 200]
  ]) {
    const temporary = await worker.fetch(request(path, method, body), env, {});
    assert.equal(temporary.status, expectedStatus, path);
    const visible = await temporary.json();
    assert.deepEqual(Object.keys(visible).sort(), allowed);
    assert.equal(visible.id, job.id);
    assert.equal(visible.status, 'completed');
    assert.equal(visible.done, true);
    assert.doesNotMatch(JSON.stringify(visible), /synthetic-private|SYNTHETIC_PRIVATE_PROVIDER_ERROR/);
    assert.ok(Object.values(visible).every(value => value === null || typeof value !== 'object'));

    const admin = await worker.fetch(request(path, method, body, env.ADMIN_TOKEN), env, {});
    assert.equal(admin.status, expectedStatus, path);
    const privateState = await admin.json();
    assert.equal(privateState.calendar_source_record_id, 'synthetic-private-source');
    assert.equal(privateState.game_source_record_id, 'synthetic-private-source');
    assert.equal(privateState.game_ids_json, '["synthetic-private-game"]');
    assert.equal(privateState.xlabs_job_id, 'synthetic-private-xlabs');
    assert.equal(privateState.last_error, 'SYNTHETIC_PRIVATE_PROVIDER_ERROR');
    assert.equal(privateState.lease_until, new Date(NOW + 60_000).toISOString());
    assert.deepEqual(v75BackfillWorkflowState(privateState), visible);
  }
  assert.equal(objects.size, 0, 'completed checkpoints require no provider capture');
});

test('workflow state rejects nested values even under an allowed field name', () => {
  const safe = { id: 'synthetic-job', version: 'v75-backfill-v1', status: 'running', phase: 'calendar',
    start_date: START, end_date: END, next_date: END, next_game_index: 0, normalize_cursor: 0, snapshot_cursor: 0,
    processed_dates: 0, processed_rounds: 0, reused_rounds: 0, consecutive_errors: 0,
    next_check_at: null, done: false };
  for (const key of Object.keys(safe)) {
    assert.throws(() => v75BackfillWorkflowState({ ...safe, [key]: { private: 'SYNTHETIC_PRIVATE_SOURCE' } }),
      /workflow state is unavailable/);
  }
  assert.deepEqual(v75BackfillWorkflowState({ ...safe, new_private_field: { raw: 'SYNTHETIC_PRIVATE_SOURCE' } }), safe);
});

test('deployed Worker chain rejects mismatched range before writes and checks persisted job scope', async () => {
  const { env, db, objects, d1Metrics } = privateEnv();
  let response = await worker.fetch(request('start', 'POST', { start_date: START, end_date: START }), env, {});
  assert.equal(response.status, 403);
  assert.equal(db.prepare('SELECT count(*) n FROM v75_backfill_jobs').get().n, 0);
  assert.equal(d1Metrics.runs, 0);
  db.prepare("INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,status) VALUES('outside-scope',?,?,?,'completed')").run(START, START, START);
  for (const [path, method, body] of [
    ['status?job_id=outside-scope', 'GET', null], ['report?job_id=outside-scope', 'GET', null],
    ['step', 'POST', { job_id: 'outside-scope' }], ['status?job_id=not-present', 'GET', null]
  ]) {
    response = await worker.fetch(request(path, method, body), env, {});
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'v75_backfill_scope_mismatch' });
  }
  assert.equal(d1Metrics.runs, 0);
  assert.equal(objects.size, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM import_runs').get().n, 0);
});

test('temporary capability cannot access generic administration, storage or historical recovery', async () => {
  const { env, d1Metrics } = privateEnv();
  for (const [path, method, body] of [
    ['/v1/provider/capture', 'POST', { kind: 'calendar', date: START }],
    ['/v1/historical/backfill/start', 'POST', { start_date: START, end_date: END }],
    ['/v1/xlabs/backfill/start', 'POST', { start_date: START, end_date: END }],
    ['/v1/storage-cleanup/auth-check', 'GET', null], ['/v1/rounds/not-present', 'GET', null],
    ['/v1/v75/backfill/auth-check/extra', 'GET', null]
  ]) {
    const response = await worker.fetch(request(`https://synthetic.example${path}`, method, body), env, {});
    assert.equal(response.status, 401, path);
  }
  assert.equal(d1Metrics.runs, 0);
});

test('existing permanent admin remains valid with absent or malformed temporary capability', async () => {
  const { env, db } = privateEnv();
  env.V75_BACKFILL_CAPABILITY = '{malformed';
  const auth = await worker.fetch(request('auth-check', 'GET', null, env.ADMIN_TOKEN), env, {});
  assert.equal(auth.status, 200);
  assert.deepEqual(await auth.json(), { ok: true, scope: 'v75_backfill', startDate: null, endDate: null, deploymentSha: null });
  const started = await worker.fetch(request('start', 'POST', { start_date: START, end_date: START }, env.ADMIN_TOKEN), env, {});
  assert.equal(started.status, 201);
  assert.equal(db.prepare('SELECT end_date FROM v75_backfill_jobs').get().end_date, START);
  delete env.V75_BACKFILL_CAPABILITY;
  const unrelated = await worker.fetch(request('https://synthetic.example/v1/rounds/not-present', 'GET', null, env.ADMIN_TOKEN), env, {});
  assert.equal(unrelated.status, 404);
});

test('scoped step still observes usage safety and report errors never expose private details', async () => {
  const { env, db } = privateEnv();
  db.prepare("INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date) VALUES('synthetic-job',?,?,?)").run(START, END, END);
  env.WORKLOAD_GUARD_ENABLED = '1';
  const paused = await worker.fetch(request('step', 'POST', { job_id: 'synthetic-job' }), env, {});
  assert.equal(paused.status, 429);
  assert.equal((await paused.json()).error, 'manual_expansion_paused_for_usage_safety');
  assert.equal(db.prepare("SELECT phase FROM v75_backfill_jobs WHERE id='synthetic-job'").get().phase, 'calendar');
  env.DB = { prepare: sql => {
    if (sql.startsWith('SELECT start_date,end_date')) return { bind: () => ({ first: async () => ({ start_date: START, end_date: END }) }) };
    throw new Error('PRIVATE_REPORT_BODY_AND_TOKEN_' + TOKEN);
  } };
  const failed = await worker.fetch(request('report?job_id=synthetic-job'), env, {});
  assert.equal(failed.status, 409);
  assert.deepEqual(await failed.json(), { error: 'v75_backfill_report_unavailable' });
});
