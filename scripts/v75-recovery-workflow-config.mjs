import { appendFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { V75_RELAUNCH_DATE } from '../src/game-types.js';

export const MAX_V75_CONTINUATIONS = 8;

function isoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('v75_workflow_invalid_date');
  }
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error('v75_workflow_invalid_date');
  }
  return value;
}

export function resolveV75WorkflowInputs({ startDate = V75_RELAUNCH_DATE, endDate = '',
  resumeFailed = 'false', attempt = '0', now = new Date() } = {}) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(now);
  const start = isoDate(startDate);
  const end = isoDate(endDate || today);
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  if (start < V75_RELAUNCH_DATE || end > today || days < 1 || days > 366) {
    throw new Error('v75_workflow_invalid_range');
  }
  if (!['true', 'false'].includes(resumeFailed) || !/^(?:0|[1-9]\d?)$/.test(attempt)
    || Number(attempt) > MAX_V75_CONTINUATIONS) {
    throw new Error('v75_workflow_invalid_continuation');
  }
  // A continuation can finish healthy work, but cannot authorize another retry
  // of a failed job. That requires an inspected, fresh manual dispatch.
  if (Number(attempt) > 0 && resumeFailed === 'true') {
    throw new Error('v75_workflow_failed_resume_must_be_manual');
  }
  return { startDate: start, endDate: end, resumeFailed: resumeFailed === 'true',
    attempt: Number(attempt), days };
}

export function makeV75RecoveryCapability({ startDate, endDate, deploymentSha,
  now = new Date(), random = randomBytes } = {}) {
  const range = resolveV75WorkflowInputs({ startDate, endDate, now });
  if (!/^[a-f0-9]{40}$/.test(deploymentSha || '')) throw new Error('v75_workflow_invalid_sha');
  const issued = new Date(now);
  return {
    token: random(32).toString('hex'), issued_at: issued.toISOString(),
    expires_at: new Date(issued.getTime() + 30 * 60_000).toISOString(),
    start_date: range.startDate, end_date: range.endDate, deployment_sha: deploymentSha
  };
}

export function writeV75WorkflowConfiguration(phase, env = process.env) {
  if (!env.GITHUB_OUTPUT) throw new Error('v75_workflow_missing_output');
  const input = resolveV75WorkflowInputs({ startDate: env.V75_START_DATE,
    endDate: env.V75_END_DATE, resumeFailed: env.V75_RESUME_FAILED || 'false',
    attempt: env.V75_ATTEMPT || '0' });
  if (phase === 'inputs') {
    appendFileSync(env.GITHUB_OUTPUT, [
      'start_date=' + input.startDate, 'end_date=' + input.endDate,
      'resume_failed=' + input.resumeFailed, 'attempt=' + input.attempt
    ].join('\n') + '\n');
    return;
  }
  if (phase !== 'credential' || !env.RUNNER_TEMP) throw new Error('v75_workflow_invalid_phase');
  const capability = makeV75RecoveryCapability({ ...input, deploymentSha: env.GITHUB_SHA });
  // Mask before making the token available to any subsequent step. The JSON
  // is passed to the scoped Cloudflare helper through a private temporary file,
  // never through a command argument or public workflow artifact.
  process.stdout.write('::add-mask::' + capability.token + '\n');
  const file = join(env.RUNNER_TEMP, 'v75-recovery-capability.json');
  writeFileSync(file, JSON.stringify(capability), { mode: 0o600 });
  appendFileSync(env.GITHUB_OUTPUT, 'token=' + capability.token + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { writeV75WorkflowConfiguration(process.argv[2]); }
  catch { console.error('V75 workflow inputs or credential configuration were rejected.'); process.exitCode = 1; }
}
