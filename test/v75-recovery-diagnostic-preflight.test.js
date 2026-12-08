import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verifyV75DiagnosticRelease } from '../scripts/v75-recovery-diagnostic-preflight.mjs';

const ACCOUNT = 'a'.repeat(32), SHA = 'b'.repeat(40);
const TOKEN = 'SYNTHETIC_PRIVATE_CF_TOKEN', PRIVATE = 'SYNTHETIC_PRIVATE_RESPONSE';
const BASE = 'https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT;
const URLS = [BASE + '/workers/subdomain', BASE + '/workers/scripts/kentaurai-api/subdomain',
  'https://kentaurai-api.synthetic-tenant.workers.dev/health'];
const INPUT = { accountId: ACCOUNT, apiToken: TOKEN, releasedSha: SHA };
const BODIES = [{ success: true, result: { subdomain: 'synthetic-tenant' } },
  { success: true, result: { enabled: true } },
  { ok: true, service: 'kentaurai-api', deploymentSha: SHA }];
const json = (body, options = {}) => new Response(JSON.stringify(body), {
  headers: { 'content-type': 'application/json' }, ...options
});

function mock(calls, replacements = {}) {
  return async (url, options) => {
    calls.push({ url, options });
    const index = URLS.indexOf(url);
    assert.ok(index >= 0, 'only the three fixed read paths are permitted');
    return replacements[index] ? replacements[index]() : json(BODIES[index]);
  };
}

test('diagnostic preflight performs exactly three GETs and never forwards Cloudflare auth to health', async () => {
  const calls = [];
  assert.deepEqual(await verifyV75DiagnosticRelease({ ...INPUT, fetchImpl: mock(calls) }),
    { ok: true, deploymentSha: SHA });
  assert.deepEqual(calls.map(call => call.url), URLS);
  for (const { options } of calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted, false);
    assert.equal(options.body, undefined);
  }
  assert.equal(calls[0].options.headers.authorization, 'Bearer ' + TOKEN);
  assert.equal(calls[1].options.headers.authorization, 'Bearer ' + TOKEN);
  assert.deepEqual(calls[2].options.headers, { accept: 'application/json' });
  assert.ok(calls.every(call => !/\/versions|\/deployments|\/secrets|\/d1\//.test(call.url)));
});

test('invalid configuration fails before any network request', async () => {
  for (const invalid of [{ accountId: '../other' }, { accountId: ACCOUNT + '\n' },
    { accountId: 'A'.repeat(32) }, { apiToken: '' }, { apiToken: '  ' },
    { releasedSha: 'main' }, { releasedSha: SHA + '\n' }, { releasedSha: 'B'.repeat(40) }]) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT, ...invalid, fetchImpl: mock(calls) }),
      { message: 'v75_diagnostic_configuration_invalid' });
    assert.equal(calls.length, 0);
  }
});

test('hostile subdomains cannot redirect credentials or health requests to another origin', async () => {
  for (const subdomain of ['https://attacker.invalid', 'tenant.attacker.invalid', 'tenant@attacker',
    'tenant/other', 'tenant?next=evil', 'tenant#evil', 'tenant\n', 'tenant\r\n',
    '-tenant', 'tenant-', 'x'.repeat(64), '', null, 'ténant']) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT, fetchImpl: mock(calls, {
      0: () => json({ success: true, result: { subdomain } })
    }) }), { message: 'v75_diagnostic_subdomain_invalid' });
    assert.equal(calls.length, 1);
  }
});

test('redirects and other non-200 responses fail closed without following locations or returning bodies', async () => {
  for (const status of [201, 301, 302, 307, 308, 401, 403, 429, 500]) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT, fetchImpl: mock(calls, {
      0: () => new Response(PRIVATE + TOKEN, { status,
        headers: { location: 'https://attacker.invalid/' + TOKEN, 'content-type': 'application/json' } })
    }) }), error => {
      assert.equal(error.message, 'v75_diagnostic_http_rejected');
      assert.doesNotMatch(error.stack, /SYNTHETIC_PRIVATE/);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('malformed, non-JSON and oversized responses fail before later requests', async () => {
  const cases = [
    [() => new Response(PRIVATE, { headers: { 'content-type': 'text/html' } }), 'content_type_invalid'],
    [() => new Response(PRIVATE, { headers: { 'content-type': 'application/json' } }), 'invalid_response'],
    [() => new Response(Uint8Array.of(0xff), { headers: { 'content-type': 'application/json' } }), 'invalid_response'],
    [() => json(BODIES[0], { headers: { 'content-type': 'application/json', 'content-length': '65537' } }), 'response_too_large'],
    [() => json(BODIES[0], { headers: { 'content-type': 'application/json', 'content-length': '-1' } }), 'invalid_response'],
    [() => json({ ...BODIES[0], private: PRIVATE.repeat(4000) }, {
      headers: { 'content-type': 'application/json', 'content-length': '1' }
    }), 'response_too_large']
  ];
  for (const [response, suffix] of cases) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT, fetchImpl: mock(calls, { 0: response }) }),
      { message: 'v75_diagnostic_' + suffix });
    assert.equal(calls.length, 1);
  }
});

test('transport and stream failures discard provider text and credentials', async () => {
  for (const fetchImpl of [async () => { throw new Error(PRIVATE + TOKEN); }, async () =>
    new Response(new ReadableStream({ start(controller) { controller.error(new Error(PRIVATE + TOKEN)); } }),
      { headers: { 'content-type': 'application/json' } })]) {
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT, fetchImpl }), error => {
      assert.match(error.message, /^v75_diagnostic_(transport_unavailable|invalid_response)$/);
      assert.doesNotMatch(error.stack, /SYNTHETIC_PRIVATE/);
      return true;
    });
  }
});

test('Cloudflare envelopes and Worker enabled state must meet the exact expected contract', async () => {
  for (const body of [null, [], { success: 'true', result: {} },
    { success: false, errors: [{ message: PRIVATE + TOKEN }] }, { success: true, result: [] }]) {
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT,
      fetchImpl: mock([], { 0: () => json(body) }) }), { message: 'v75_diagnostic_cloudflare_rejected' });
  }
  for (const enabled of [false, 'true', 1, null]) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT,
      fetchImpl: mock(calls, { 1: () => json({ success: true, result: { enabled } }) }) }),
    { message: 'v75_diagnostic_workers_dev_disabled' });
    assert.equal(calls.length, 2);
  }
});

test('wrong released SHA or health identity stops preflight without any D1 operation', async () => {
  for (const change of [{ deploymentSha: 'c'.repeat(40) }, { deploymentSha: undefined },
    { service: 'other-worker' }, { ok: 'true' }]) {
    const calls = [];
    await assert.rejects(verifyV75DiagnosticRelease({ ...INPUT,
      fetchImpl: mock(calls, { 2: () => json({ ...BODIES[2], ...change, private: PRIVATE + TOKEN }) }) }),
    { message: 'v75_diagnostic_deployed_sha_mismatch' });
    assert.deepEqual(calls.map(call => call.url), URLS);
  }
});

test('CLI reports only allowlisted diagnostics when rejected configuration contains private text', () => {
  const result = spawnSync(process.execPath, ['--no-warnings', 'scripts/v75-recovery-diagnostic-preflight.mjs'], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env,
      CLOUDFLARE_ACCOUNT_ID: PRIVATE, CLOUDFLARE_API_TOKEN: TOKEN, RELEASED_SHA: SHA }
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr,
    'V75 diagnostic preflight failed: v75_diagnostic_configuration_invalid. No data query was attempted.\n');
  assert.doesNotMatch(result.stdout + result.stderr, /SYNTHETIC_PRIVATE/);
});
