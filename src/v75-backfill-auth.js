import { requireAdmin } from './auth.js';
import { V75_RELAUNCH_DATE } from './game-types.js';
import { V75_BACKFILL_MAX_DAYS } from './import/v75-backfill.js';

const PREFIX = '/v1/v75/backfill/';
const MAX_AGE_MS = 60 * 60_000;
const MAX_BODY_BYTES = 4096;
const CAPABILITY_FIELDS = ['token', 'issued_at', 'expires_at', 'start_date', 'end_date', 'deployment_sha'];
const ALLOWED_ROUTES = new Set([
  `GET ${PREFIX}auth-check`, `GET ${PREFIX}status`, `GET ${PREFIX}report`,
  `POST ${PREFIX}start`, `POST ${PREFIX}step`
]);

function denied(error = 'unauthorized', status = 401) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

function isoInstant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
}

function isoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? parsed : null;
}

function readCapability(env, now) {
  const raw = env?.V75_BACKFILL_CAPABILITY;
  if (typeof raw !== 'string' || raw.length > 2048 || !Number.isSafeInteger(now)) return null;
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== CAPABILITY_FIELDS.length
    || CAPABILITY_FIELDS.some(key => !Object.hasOwn(value, key))) return null;
  if (typeof value.token !== 'string' || !/^[a-f0-9]{64}$/.test(value.token)
    || !/^[a-f0-9]{40}$/.test(value.deployment_sha || '')
    || value.deployment_sha !== env.KENTAURAI_DEPLOY_SHA) return null;

  const issued = isoInstant(value.issued_at), expires = isoInstant(value.expires_at);
  if (issued == null || expires == null || issued > now || expires <= now
    || expires <= issued || expires - issued > MAX_AGE_MS || now - issued > MAX_AGE_MS) return null;
  const start = isoDate(value.start_date), end = isoDate(value.end_date);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(now));
  if (start == null || end == null || value.start_date < V75_RELAUNCH_DATE
    || end < start || value.end_date > today || (end - start) / 86_400_000 + 1 > V75_BACKFILL_MAX_DAYS) return null;
  return value;
}

async function requestBody(request) {
  if (!String(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return null;
  const claimed = request.headers.get('content-length');
  if (claimed != null && (!/^\d+$/.test(claimed) || Number(claimed) > MAX_BODY_BYTES)) return null;
  try {
    const raw = await request.clone().text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return null;
    const body = JSON.parse(raw);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

/** A temporary capability grants only the declared V75 range, never generic admin access. */
export async function authorizeV75BackfillRequest(request, env, { now = Date.now() } = {}) {
  const adminDenied = requireAdmin(request, env);
  if (!adminDenied) return { kind: 'admin', startDate: null, endDate: null, deploymentSha: null };
  const url = new URL(request.url);
  const capability = readCapability(env, now);
  if (!capability || !ALLOWED_ROUTES.has(`${request.method} ${url.pathname}`)
    || request.headers.get('authorization') !== `Bearer ${capability.token}`) return denied();
  const authorization = { kind: 'temporary', startDate: capability.start_date,
    endDate: capability.end_date, deploymentSha: capability.deployment_sha };
  if (url.pathname === `${PREFIX}auth-check`) return authorization;

  let body = null;
  if (request.method === 'POST') {
    body = await requestBody(request);
    if (!body) return denied('v75_backfill_request_invalid', 400);
  }
  if (url.pathname === `${PREFIX}start`) {
    if (Object.keys(body).some(key => !['start_date', 'end_date', 'resume'].includes(key))
      || (body.resume != null && typeof body.resume !== 'boolean')) return denied('v75_backfill_request_invalid', 400);
    if (body.start_date !== authorization.startDate || body.end_date !== authorization.endDate) {
      return denied('v75_backfill_scope_mismatch', 403);
    }
    return { ...authorization, body };
  }

  if (body && Object.keys(body).some(key => key !== 'job_id')) return denied('v75_backfill_request_invalid', 400);
  const jobId = body?.job_id ?? url.searchParams.get('job_id');
  if (typeof jobId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(jobId)
    || (!body && url.searchParams.getAll('job_id').length !== 1)) return denied('v75_backfill_request_invalid', 400);
  let job;
  try {
    job = await env.DB.prepare('SELECT start_date,end_date FROM v75_backfill_jobs WHERE id=? LIMIT 1').bind(jobId).first();
  } catch { return denied('v75_backfill_authorization_unavailable', 503); }
  if (!job || job.start_date !== authorization.startDate || job.end_date !== authorization.endDate) {
    return denied('v75_backfill_scope_mismatch', 403);
  }
  return { ...authorization, body, jobId };
}

export function v75BackfillAuthSummary(authorization) {
  return { ok: true, scope: 'v75_backfill', startDate: authorization.startDate,
    endDate: authorization.endDate, deploymentSha: authorization.deploymentSha };
}

/** Only this closed progress contract may leave the Worker for the recovery workflow. */
export function v75BackfillWorkflowState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('V75 recovery workflow state is unavailable');
  }
  const visible = {};
  for (const key of ['id', 'version', 'status', 'phase', 'start_date', 'end_date', 'next_date']) {
    if (typeof state[key] !== 'string') throw new Error('V75 recovery workflow state is unavailable');
    visible[key] = state[key];
  }
  for (const key of ['next_game_index', 'normalize_cursor', 'snapshot_cursor', 'processed_dates', 'processed_rounds',
    'reused_rounds', 'consecutive_errors']) {
    if (!Number.isSafeInteger(state[key]) || state[key] < 0) {
      throw new Error('V75 recovery workflow state is unavailable');
    }
    visible[key] = state[key];
  }
  if ((state.next_check_at !== null && typeof state.next_check_at !== 'string')
    || typeof state.done !== 'boolean') throw new Error('V75 recovery workflow state is unavailable');
  visible.next_check_at = state.next_check_at;
  visible.done = state.done;
  return visible;
}
