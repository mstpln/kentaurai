import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveV75WorkflowInputs, makeV75RecoveryCapability, MAX_V75_CONTINUATIONS } from '../scripts/v75-recovery-workflow-config.mjs';
import { verifyV75ProductionWorker, putV75RecoveryCapability } from '../scripts/v75-recovery-worker-check.mjs';
import { runProductionV75Recovery, sanitizeV75RecoveryReport, verifyV75TokenRevoked } from '../scripts/run-production-v75-recovery.mjs';

const SHA = 'a'.repeat(40), TOKEN = 'b'.repeat(64), CF_TOKEN = 'synthetic-cloudflare-token';
const NOW = new Date('2026-12-08T12:00:00.000Z');
const ORIGIN = 'https://kentaurai-api.synthetic.workers.dev';
const RANGE = { startDate: '2026-11-28', endDate: '2026-12-08' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const state = changes => ({ id: 'synthetic-job', status: 'running', phase: 'calendar',
  start_date: RANGE.startDate, end_date: RANGE.endDate, next_date: RANGE.endDate,
  next_game_index: 0, normalize_cursor: 0, start_points_cursor: 0, snapshot_cursor: 0, processed_dates: 0, processed_rounds: 0,
  consecutive_errors: 0, next_check_at: null, last_error: 'PRIVATE_NOT_FOR_LOGS', ...changes });
const expected = { rounds: 1, races: 7, legLinks: 7, entries: 14, activeResults: 14, closingMarket: 14, payouts: 3 };
const zero = Object.fromEntries(Object.keys(expected).map(key => [key, 0]));
const report = changes => ({
  version: 'v75-backfill-report-v1', rawFactsReturned: false, sourceIdsReturned: false,
  discoveryComplete: true, baselineCoverageKnown: true, additionsExclusiveToJob: false,
  baselineCount: 1, processedCount: 1, processedWithoutBaseline: 0,
  expected: { ...expected }, before: { ...zero }, current: { ...expected },
  addedDuringRecovery: { ...expected }, remaining: { ...zero },
  xlabs: { expectedEntries: 14, expectedRaces: 7, entriesWithMeasurements: 12, racesWithMeasurements: 6,
    entriesWithoutMeasurementsInDb: 2, racesWithoutMeasurementsInDb: 1,
    verifiedUnavailableEntries: null, verifiedUnavailableRaces: null,
    beforeEntriesWithMeasurements: 2, beforeRacesWithMeasurements: 1,
    addedEntriesWithMeasurements: 10, addedRacesWithMeasurements: 5 },
  baselineTimeRange: { first: NOW.toISOString(), last: NOW.toISOString() },
  private: 'PRIVATE_NOT_FOR_LOGS', ...changes
});

test('workflow dates are real, supported, bounded and resolved once in Stockholm', () => {
  const resolved = resolveV75WorkflowInputs({ now: new Date('2026-12-08T23:15:00Z') });
  assert.equal(resolved.endDate, '2026-12-09');
  assert.equal(resolved.startDate, '2026-11-28');
  for (const change of [
    { startDate: '2026-11-27' }, { endDate: '2026-12-09' }, { endDate: '2026-11-27' },
    { startDate: '2026-11-31' }, { startDate: '2026-11-28\nmalicious=true' },
    { endDate: '2028-01-01', now: new Date('2028-01-02T00:00:00Z') },
    { attempt: '-1' }, { attempt: '01' }, { attempt: String(MAX_V75_CONTINUATIONS + 1) },
    { attempt: '1', resumeFailed: 'true' }, { resumeFailed: '1' }
  ]) assert.throws(() => resolveV75WorkflowInputs({ ...RANGE, now: NOW, ...change }));
  assert.equal(resolveV75WorkflowInputs({ ...RANGE, now: NOW, resumeFailed: 'true' }).resumeFailed, true);
});

test('generated temporary capability has an exact range, release binding and fixed expiry', () => {
  const capability = makeV75RecoveryCapability({ ...RANGE, deploymentSha: SHA, now: NOW,
    random: size => Buffer.alloc(size, 0xab) });
  assert.equal(capability.token, 'ab'.repeat(32));
  assert.equal(capability.start_date, RANGE.startDate);
  assert.equal(capability.end_date, RANGE.endDate);
  assert.equal(capability.deployment_sha, SHA);
  assert.equal(Date.parse(capability.expires_at) - Date.parse(capability.issued_at), 30 * 60_000);
  assert.throws(() => makeV75RecoveryCapability({ ...RANGE, deploymentSha: 'main', now: NOW }));
});

function cloudflareMock(calls, { active = 'synthetic-version', latest = active, percentage = 100,
  versions = null, healthSha = SHA, strategy = 'percentage', writeFailure = null } = {}) {
  return async (url, options) => {
    calls.push({ url, options });
    const path = new URL(url).pathname;
    if (path === '/health') return json({ ok: true, service: 'kentaurai-api', deploymentSha: healthSha });
    if (path.endsWith('/workers/subdomain')) return json({ success: true, result: { subdomain: 'synthetic' } });
    if (path.endsWith('/subdomain')) return json({ success: true, result: { enabled: true } });
    if (path.endsWith('/deployments')) return json({ success: true, result: { deployments: [{ strategy,
      versions: versions || [{ version_id: active, percentage }] }] } });
    if (path.endsWith('/versions')) return json({ success: true, result: { items: [{ id: latest }] } });
    if (path.endsWith('/secrets') && options.method === 'PUT') {
      if (writeFailure) return json({ success: false, errors: [{ message: 'PRIVATE_NOT_FOR_LOGS' }] }, writeFailure);
      return json({ success: true, result: { name: 'V75_BACKFILL_CAPABILITY', type: 'secret_text' } });
    }
    assert.fail('Unexpected production operation: ' + path);
  };
}
const cfInput = { accountId: 'c'.repeat(32), apiToken: CF_TOKEN, deploymentSha: SHA };

test('production preflight checks exact health and active/latest version without exposing credentials', async () => {
  const calls = [];
  assert.deepEqual(await verifyV75ProductionWorker({ ...cfInput, fetchImpl: cloudflareMock(calls) }),
    { workerUrl: ORIGIN, deploymentSha: SHA });
  assert.ok(calls.every(call => call.options.redirect === 'manual'));
  assert.equal(calls.find(call => call.url.endsWith('/health')).options.headers, undefined);
  for (const call of calls.filter(call => new URL(call.url).host === 'api.cloudflare.com')) {
    assert.equal(call.options.headers.authorization, 'Bearer ' + CF_TOKEN);
    assert.equal(call.options.method, undefined, 'preflight must be read only');
  }
});

test('inactive versions, gradual deployments and wrong SHA prevent all capability writes', async () => {
  for (const drift of [{ latest: 'inactive-version' }, { percentage: 50 }, { healthSha: 'd'.repeat(40) },
    { strategy: 'unknown' }, { versions: [{ version_id: 'v1', percentage: 50 }, { version_id: 'v2', percentage: 50 }] }]) {
    const calls = [];
    await assert.rejects(putV75RecoveryCapability({ ...cfInput, capability: { token: TOKEN, deployment_sha: SHA },
      fetchImpl: cloudflareMock(calls, drift) }));
    assert.equal(calls.filter(call => call.options.method === 'PUT').length, 0);
  }
});

test('install and revoke change only the dedicated capability, with no deploy/create/delete fallback', async () => {
  const capability = makeV75RecoveryCapability({ ...RANGE, deploymentSha: SHA, now: NOW });
  for (const value of [capability, null]) {
    const calls = [];
    await putV75RecoveryCapability({ ...cfInput, capability: value, fetchImpl: cloudflareMock(calls) });
    const writes = calls.filter(call => call.options.method);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].options.method, 'PUT');
    const body = JSON.parse(writes[0].options.body);
    assert.deepEqual(body, { name: 'V75_BACKFILL_CAPABILITY', type: 'secret_text', text: JSON.stringify(value || {}) });
    assert.ok(calls.slice(0, -1).some(call => call.url.includes('/deployments?')));
  }
  const calls = [];
  await assert.rejects(putV75RecoveryCapability({ ...cfInput, capability,
    fetchImpl: cloudflareMock(calls, { writeFailure: 400 }) }), error => {
    assert.doesNotMatch(error.message, /PRIVATE_NOT_FOR_LOGS|synthetic-cloudflare-token/);
    return true;
  });
  assert.equal(calls.filter(call => call.options.method).length, 1, 'a rejected write has no fallback');
});

function runnerMock(calls, { steps = [state({ status: 'completed', processed_dates: 11, processed_rounds: 1 })],
  scope = {}, coverage = report(), failStep = false, lookup = state({ phase: 'normalize', normalize_cursor: 8 }),
  initial = state() } = {}) {
  let index = 0;
  return async (url, options) => {
    const action = new URL(url).pathname.split('/').at(-1);
    calls.push({ action, url, options });
    if (action === 'auth-check') return json({ ok: true, scope: 'v75_backfill', ...RANGE, deploymentSha: SHA, ...scope });
    if (action === 'start') return json(initial);
    if (action === 'step') {
      if (failStep) throw new Error('PRIVATE_NOT_FOR_LOGS ' + TOKEN);
      return json(steps[Math.min(index++, steps.length - 1)]);
    }
    if (action === 'status') return json(lookup);
    if (action === 'report') return json(coverage);
    assert.fail('Unexpected recovery action');
  };
}
const runInput = { workerUrl: ORIGIN, token: TOKEN, deploymentSha: SHA, ...RANGE, now: () => NOW.getTime(), sleep: async () => {} };

test('production runner verifies scope twice, recovers through the API and prints only aggregate coverage', async () => {
  const calls = [], progress = [], summaries = [];
  const result = await runProductionV75Recovery({ ...runInput, fetchImpl: runnerMock(calls),
    emit: value => progress.push(value), summarize: value => summaries.push(value) });
  assert.deepEqual(calls.map(call => call.action), ['auth-check', 'auth-check', 'start', 'step', 'report']);
  assert.equal(result.complete, true);
  assert.equal(result.shouldContinue, false);
  assert.equal(result.failed, false);
  assert.match(summaries[0], /\| Races \| 7 \| 0 \| 7 \| 7 \| 7 \| 0 \|/);
  assert.match(summaries[0], /X-Labs: entries with measurements \| 14 \| 2 \| 12 \| 12 \| 10 \| 2/);
  assert.match(summaries[0], /not that every horse or race has recoverable telemetry/);
  assert.doesNotMatch(JSON.stringify({ progress, summaries, result }), /PRIVATE_NOT_FOR_LOGS|synthetic-job|bbbbbbbb/);
});

test('wrong authorized scope prevents every recovery mutation', async () => {
  const calls = [];
  await assert.rejects(runProductionV75Recovery({ ...runInput,
    fetchImpl: runnerMock(calls, { scope: { endDate: '2026-12-07' } }) }), /scope_invalid/);
  assert.deepEqual(calls.map(call => call.action), ['auth-check']);
});

test('healthy bounded progress may continue, while waiting and failed jobs require attention', async () => {
  const partial = report({ discoveryComplete: false });
  const progressing = await runProductionV75Recovery({ ...runInput, maxSteps: 1,
    fetchImpl: runnerMock([], { steps: [state({ phase: 'normalize', normalize_cursor: 8 })], coverage: partial }) });
  assert.equal(progressing.shouldContinue, true);
  assert.equal(progressing.complete, false);
  for (const value of [state({ status: 'waiting', next_check_at: '2026-12-08T12:05:00.000Z' }),
    state({ status: 'busy' }), state({ status: 'failed', consecutive_errors: 3 })]) {
    const calls = [];
    const paused = await runProductionV75Recovery({ ...runInput, fetchImpl: runnerMock(calls, { steps: [value], coverage: partial }) });
    assert.equal(paused.shouldContinue, false);
    assert.equal(paused.complete, false);
    assert.equal(paused.failed, value.status === 'failed');
    assert.equal(calls.filter(call => call.action === 'step').length, 1);
  }
});

test('an uncertain POST is observed read-only and never replayed or auto-continued', async () => {
  const calls = [], summaries = [];
  const result = await runProductionV75Recovery({ ...runInput,
    fetchImpl: runnerMock(calls, { failStep: true, coverage: report({ discoveryComplete: false }) }),
    summarize: text => summaries.push(text) });
  assert.deepEqual(calls.map(call => call.action), ['auth-check', 'auth-check', 'start', 'step', 'status', 'report']);
  assert.equal(result.failed, true);
  assert.equal(result.shouldContinue, false);
  assert.match(summaries[0], /request outcome uncertain/);
  assert.doesNotMatch(summaries[0], /PRIVATE_NOT_FOR_LOGS|bbbbbbbb/);
});

test('accepted snapshot pages count as forward progress without exposing their private counts', async () => {
  const progress = [], calls = [];
  const result = await runProductionV75Recovery({ ...runInput, maxSteps: 1,
    fetchImpl: runnerMock(calls, {
      initial: state({ phase: 'snapshots', normalize_cursor: 95 }),
      steps: [state({ phase: 'snapshots', normalize_cursor: 95, snapshot_cursor: 8,
        snapshot_counts_json: 'PRIVATE_NOT_FOR_LOGS' })],
      coverage: report({ discoveryComplete: false })
    }), emit: value => progress.push(value) });
  assert.equal(result.shouldContinue, true);
  assert.equal(result.complete, false);
  assert.equal(progress[0].processedSnapshotFacts, 8);
  assert.equal(calls.filter(call => call.action === 'step').length, 1);
  assert.doesNotMatch(JSON.stringify({ result, progress }), /PRIVATE_NOT_FOR_LOGS|snapshot_counts_json/);
});

test('invalid snapshot progress stops continuation and cannot enter public logs', async () => {
  for (const cursor of [null, -1, 0.5, 1_000_001, 'PRIVATE_NOT_FOR_LOGS', { raw: 'PRIVATE_NOT_FOR_LOGS' }]) {
    const progress = [];
    const result = await runProductionV75Recovery({ ...runInput, maxSteps: 1,
      fetchImpl: runnerMock([], { initial: state({ phase: 'snapshots' }),
        steps: [state({ phase: 'snapshots', snapshot_cursor: cursor })],
        coverage: report({ discoveryComplete: false }) }), emit: value => progress.push(value) });
    assert.equal(result.failed, true);
    assert.equal(result.shouldContinue, false);
    assert.deepEqual(progress, []);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_NOT_FOR_LOGS/);
  }
});

test('the Actions command fails a paused recovery and publishes only the safe aggregate report', () => {
  const directory = mkdtempSync(join(tmpdir(), 'synthetic-v75-cli-'));
  try {
    for (const completed of [false, true]) {
      const current = completed
        ? state({ status: 'completed', phase: 'advance', processed_dates: 11, processed_rounds: 1 })
        : state({ status: 'waiting', phase: 'snapshots', snapshot_cursor: 8 });
      const coverage = report({ discoveryComplete: completed });
      const preload = join(directory, 'fetch.mjs');
      const output = join(directory, `output-${completed}.txt`);
      const summary = join(directory, `summary-${completed}.md`);
      writeFileSync(preload, `const current = ${JSON.stringify(current)};
        const coverage = ${JSON.stringify(coverage)};
        globalThis.fetch = async (url) => {
          const action = new URL(url).pathname.split('/').at(-1);
          let body;
          if (action === 'auth-check') body = { ok: true, scope: 'v75_backfill',
            startDate: '${RANGE.startDate}', endDate: '${RANGE.endDate}', deploymentSha: '${SHA}' };
          else if (action === 'start') body = current;
          else if (action === 'report') body = coverage;
          else throw new Error('unexpected synthetic request');
          return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
        };`);
      const command = spawnSync(process.execPath,
        ['--import', preload, new URL('../scripts/run-production-v75-recovery.mjs', import.meta.url).pathname],
        { encoding: 'utf8', timeout: 10_000, env: { ...process.env,
          WORKER_URL: ORIGIN, V75_RECOVERY_TOKEN: TOKEN, GITHUB_SHA: SHA,
          V75_START_DATE: RANGE.startDate, V75_END_DATE: RANGE.endDate,
          V75_RESUME_FAILED: 'false', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary } });
      assert.equal(command.error, undefined);
      assert.equal(command.status, completed ? 0 : 1, command.stderr);
      const writtenSummary = readFileSync(summary, 'utf8');
      assert.ok(command.stdout.includes(writtenSummary));
      assert.match(writtenSummary, completed ? /Outcome: \*\*Complete\*\*/ : /Outcome: \*\*Paused/);
      assert.match(writtenSummary, /\| V75 rounds \|/);
      assert.equal(readFileSync(output, 'utf8'), `continue=false\ncomplete=${completed}\n`);
      assert.doesNotMatch(command.stdout + command.stderr + writtenSummary,
        /PRIVATE_NOT_FOR_LOGS|synthetic-job|bbbbbbbb/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('completed job is not reported complete while official facts are missing or reporting is unknown', async () => {
  for (const coverage of [report({ remaining: { ...zero, legLinks: 1 } }),
    report({ baselineCoverageKnown: false, remaining: Object.fromEntries(Object.keys(zero).map(key => [key, null])) })]) {
    const result = await runProductionV75Recovery({ ...runInput, fetchImpl: runnerMock([], { coverage }) });
    assert.equal(result.complete, false);
    assert.equal(result.failed, true);
    assert.equal(result.shouldContinue, false);
  }
});

test('reports enforce numeric fields and never copy untrusted extra content', () => {
  const clean = sanitizeV75RecoveryReport(report());
  assert.equal(Object.hasOwn(clean, 'private'), false);
  for (const change of [{ current: { ...expected, races: 'PRIVATE_NOT_FOR_LOGS' } },
    { sourceIdsReturned: true }, { remaining: { ...zero, entries: -1 } }]) {
    assert.throws(() => sanitizeV75RecoveryReport(report(change)));
  }
});

test('credential revocation requires two actual authorization denials and never follows a redirect', async () => {
  let calls = 0;
  assert.equal(await verifyV75TokenRevoked({ workerUrl: ORIGIN, token: TOKEN, sleep: async () => {},
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'manual');
      return json({}, ++calls === 1 ? 200 : 401);
    } }), true);
  assert.equal(calls, 3);
  await assert.rejects(verifyV75TokenRevoked({ workerUrl: ORIGIN, token: TOKEN, sleep: async () => {},
    fetchImpl: async () => json({}, 302) }), /revocation_unverified/);
});

test('manual production workflow gates exact released main, isolates credentials and always revokes', () => {
  const workflow = readFileSync(new URL('../.github/workflows/production-v75-recovery.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s*(push|pull_request|schedule):/m);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /group: kentaurai-production-operation/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /production-release-v060\.yml\/runs\?branch=main&status=success/);
  assert.ok(workflow.indexOf('npm run qa') < workflow.indexOf('secrets.CLOUDFLARE_API_TOKEN'));
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /always\(\).*steps\.install\.outcome != 'skipped'/);
  assert.match(workflow, /worker-check\.mjs revoke/);
  assert.match(workflow, /verify-revoked/);
  assert.match(workflow, /success\(\) && steps\.recover\.outputs\.continue == 'true'/);
  assert.match(workflow, /resume_failed=false -f attempt=/);
  assert.doesNotMatch(workflow, /ADMIN_TOKEN|APP_PASSWORD|secret list|upload-artifact|wrangler.*deploy|d1 execute|r2 object/);
  for (const match of workflow.matchAll(/uses: (\S+)/g)) assert.match(match[1], /@[a-f0-9]{40}$/);
});
