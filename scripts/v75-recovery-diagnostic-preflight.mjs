import { pathToFileURL } from 'node:url';

const WORKER_NAME = 'kentaurai-api';
const MAX_RESPONSE_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const SAFE_ERRORS = new Set([
  'v75_diagnostic_configuration_invalid',
  'v75_diagnostic_transport_unavailable',
  'v75_diagnostic_http_rejected',
  'v75_diagnostic_content_type_invalid',
  'v75_diagnostic_response_too_large',
  'v75_diagnostic_invalid_response',
  'v75_diagnostic_cloudflare_rejected',
  'v75_diagnostic_subdomain_invalid',
  'v75_diagnostic_workers_dev_disabled',
  'v75_diagnostic_deployed_sha_mismatch'
]);

function fail(code) { throw new Error(code); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function exactHex(value, length) {
  return typeof value === 'string' && value.length === length && /^[a-f0-9]+$/.test(value);
}

async function boundedJson(url, headers, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers, redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch { fail('v75_diagnostic_transport_unavailable'); }
  if (response.status !== 200) fail('v75_diagnostic_http_rejected');
  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') fail('v75_diagnostic_content_type_invalid');
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength)
    || !Number.isSafeInteger(Number(declaredLength)))) fail('v75_diagnostic_invalid_response');
  if (declaredLength !== null && Number(declaredLength) > MAX_RESPONSE_BYTES) {
    fail('v75_diagnostic_response_too_large');
  }
  if (!response.body) fail('v75_diagnostic_invalid_response');
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0, finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { finished = true; break; }
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) fail('v75_diagnostic_response_too_large');
      if (value.byteLength) chunks.push(value);
    }
  } catch (error) {
    if (error?.message === 'v75_diagnostic_response_too_large') throw error;
    fail('v75_diagnostic_invalid_response');
  } finally {
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try {
    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch { fail('v75_diagnostic_invalid_response'); }
}

export async function verifyV75DiagnosticRelease({ accountId, apiToken, releasedSha, fetchImpl = fetch } = {}) {
  if (!exactHex(accountId, 32) || typeof apiToken !== 'string' || !apiToken.trim()
    || !exactHex(releasedSha, 40)) fail('v75_diagnostic_configuration_invalid');
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + accountId;
  const headers = { authorization: 'Bearer ' + apiToken, accept: 'application/json' };
  async function cloudflare(path) {
    const body = await boundedJson(base + path, headers, fetchImpl);
    if (!object(body) || body.success !== true || !object(body.result)) {
      fail('v75_diagnostic_cloudflare_rejected');
    }
    return body.result;
  }
  const account = await cloudflare('/workers/subdomain');
  const subdomain = account.subdomain;
  if (typeof subdomain !== 'string' || subdomain !== subdomain.trim()
    || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
    fail('v75_diagnostic_subdomain_invalid');
  }
  const worker = await cloudflare('/workers/scripts/' + WORKER_NAME + '/subdomain');
  if (worker.enabled !== true) fail('v75_diagnostic_workers_dev_disabled');
  // Diagnostics do not promote a Worker. A newer inactive upload is allowed;
  // the public health endpoint must identify the last successful release.
  const health = await boundedJson('https://' + WORKER_NAME + '.' + subdomain + '.workers.dev/health',
    { accept: 'application/json' }, fetchImpl);
  if (!object(health) || health.ok !== true || health.service !== WORKER_NAME
    || health.deploymentSha !== releasedSha) fail('v75_diagnostic_deployed_sha_mismatch');
  return { ok: true, deploymentSha: releasedSha };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyV75DiagnosticRelease({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
      apiToken: process.env.CLOUDFLARE_API_TOKEN, releasedSha: process.env.RELEASED_SHA });
    console.log('Verified the released Worker for read-only V75 diagnostics.');
  } catch (error) {
    const code = SAFE_ERRORS.has(error?.message) ? error.message : 'v75_diagnostic_preflight_failed';
    console.error('V75 diagnostic preflight failed: ' + code + '. No data query was attempted.');
    process.exitCode = 1;
  }
}
