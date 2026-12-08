import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKER_NAME = 'kentaurai-api';

async function safeJson(url, options, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
  } catch { throw new Error('v75_worker_check_transport_unavailable'); }
  if (response.status !== 200) throw new Error('v75_worker_check_http_rejected');
  try { return await response.json(); }
  catch { throw new Error('v75_worker_check_invalid_response'); }
}

export async function verifyV75ProductionWorker({ accountId, apiToken, deploymentSha,
  expectedWorkerUrl = null, fetchImpl = fetch } = {}) {
  if (!/^[a-f0-9]{32}$/.test(accountId || '') || typeof apiToken !== 'string' || !apiToken
    || !/^[a-f0-9]{40}$/.test(deploymentSha || '')) {
    throw new Error('v75_worker_check_configuration_invalid');
  }
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + accountId;
  const headers = { authorization: 'Bearer ' + apiToken, accept: 'application/json' };
  async function cloudflare(path) {
    const body = await safeJson(base + path, { headers }, fetchImpl);
    if (body?.success !== true || !body.result) throw new Error('v75_worker_check_cloudflare_rejected');
    return body.result;
  }
  const subdomain = await cloudflare('/workers/subdomain');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain.subdomain || '')) {
    throw new Error('v75_worker_check_subdomain_invalid');
  }
  const enabled = await cloudflare('/workers/scripts/' + WORKER_NAME + '/subdomain');
  if (enabled.enabled !== true) throw new Error('v75_worker_check_workers_dev_disabled');
  const workerUrl = 'https://' + WORKER_NAME + '.' + subdomain.subdomain + '.workers.dev';
  if (expectedWorkerUrl && expectedWorkerUrl !== workerUrl) throw new Error('v75_worker_check_origin_changed');
  const health = await safeJson(workerUrl + '/health', {}, fetchImpl);
  if (health?.ok !== true || health.service !== WORKER_NAME || health.deploymentSha !== deploymentSha) {
    throw new Error('v75_worker_check_deployed_sha_mismatch');
  }
  // Secret writes deploy a new version. Refuse an inactive latest upload or
  // gradual deployment before either installation or revocation; the legacy
  // secret-put API also refuses an undeployed latest version server-side.
  const deployments = await cloudflare('/workers/scripts/' + WORKER_NAME + '/deployments?page=1&per_page=1');
  const versions = await cloudflare('/workers/scripts/' + WORKER_NAME + '/versions?page=1&per_page=1');
  const deployment = deployments.deployments?.[0];
  const active = deployment?.versions;
  const latest = versions.items?.[0]?.id;
  if (deployment?.strategy !== 'percentage' || !Array.isArray(active) || active.length !== 1 || active[0].percentage !== 100
    || typeof latest !== 'string' || !latest || active[0].version_id !== latest) {
    throw new Error('v75_worker_check_active_latest_mismatch');
  }
  return { workerUrl, deploymentSha };
}

export async function putV75RecoveryCapability({ capability = null, ...options } = {}) {
  if (capability !== null && (capability.deployment_sha !== options.deploymentSha
    || !/^[a-f0-9]{64}$/.test(capability.token || ''))) {
    throw new Error('v75_worker_check_capability_invalid');
  }
  const verified = await verifyV75ProductionWorker(options);
  // Use the ordinary guarded PUT, never versions/latest or deployment APIs.
  // The legacy API refuses an undeployed latest version server-side. Calling
  // it directly also avoids the CLI's missing-Worker creation fallback.
  // An empty object revokes the token without the uncertain base selection of
  // a DELETE. The binding remains inert; no valid credential is retained.
  const response = await safeJson(
    'https://api.cloudflare.com/client/v4/accounts/' + options.accountId
      + '/workers/scripts/' + WORKER_NAME + '/secrets',
    { method: 'PUT', headers: { authorization: 'Bearer ' + options.apiToken,
      'content-type': 'application/json' }, body: JSON.stringify({
      name: 'V75_BACKFILL_CAPABILITY', type: 'secret_text', text: JSON.stringify(capability || {})
    }) }, options.fetchImpl || fetch
  );
  if (response?.success !== true || response.result?.name !== 'V75_BACKFILL_CAPABILITY'
    || response.result?.type !== 'secret_text') throw new Error('v75_worker_check_secret_put_unverified');
  return verified;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = {
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN,
      deploymentSha: process.env.GITHUB_SHA, expectedWorkerUrl: process.env.WORKER_URL || null
    };
    const phase = process.argv[2] || 'verify';
    if (!['verify', 'install', 'revoke'].includes(phase)) throw new Error('v75_worker_check_invalid_phase');
    let result;
    if (phase === 'verify') result = await verifyV75ProductionWorker(options);
    else {
      let capability = null;
      if (phase === 'install') {
        if (!process.env.RUNNER_TEMP) throw new Error('v75_worker_check_temporary_file_missing');
        const content = readFileSync(join(process.env.RUNNER_TEMP, 'v75-recovery-capability.json'), 'utf8');
        if (content.length > 2048) throw new Error('v75_worker_check_capability_invalid');
        capability = JSON.parse(content);
      }
      result = await putV75RecoveryCapability({ ...options, capability });
    }
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'worker_url=' + result.workerUrl + '\n');
    console.log(phase === 'verify' ? 'Verified the released Worker SHA and a single active latest version.'
      : phase === 'install' ? 'Installed the temporary V75 recovery capability.'
        : 'Revoked the temporary V75 recovery capability.');
  } catch {
    console.error('Production Worker or credential verification failed. No deployment fallback was attempted. Check the released SHA and active version; any installed capability expires after 30 minutes.');
    process.exitCode = 1;
  }
}
