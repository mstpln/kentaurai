import { requireAdmin, requireStorageCleanupAdmin } from './auth.js';
import { archiveRawPayload } from './raw.js';
import { importEditorial } from './import/editorial.js';
import { legacyBackupCapability, getLegacyBackupStatus, beginLegacyBackup, pollLegacyBackup } from './legacy-cleanup-backup.js';
import { multipartBackupCapability, multipartDiagnosticCapability, inspectMultipartBackupState, inspectMultipartD1Metadata, safeMultipartStartError, privateMultipartBackup } from './legacy-multipart-backup.js';
import { importReferenceRound } from './import/reference-round-safe.js';
import { normalizeCapturedOfficialGameSequential } from './import/official-live-sequential.js';
import { startV75Backfill, stepV75Backfill, getV75Backfill } from './import/v75-backfill.js';
import { getV75BackfillReport } from './import/v75-backfill-report.js';
import { authorizeV75BackfillRequest, v75BackfillAuthSummary, v75BackfillWorkflowState } from './v75-backfill-auth.js';
import { captureUpcomingOfficialGames, normalizeNextPendingOfficialGame } from './import/official-live-scheduled.js';
import { syncOnePendingHorseStartPointSource } from './import/official-start-points.js';
import { inspectPrivateRawSnapshotEvidence } from './storage-raw-source-diagnostic.js';
import { inspectPrivateSnapshotReconciliationPage } from './storage-snapshot-reconciliation-reader.js';
import { inspectHistoricalRestorationPage } from './storage-historical-recovery-page.js';
import {
  startHistoricalRecoveryRun, historicalRecoveryStatus,
  stepHistoricalRecoveryInventory, startHistoricalRecoveryCloudBackup,
  pollHistoricalRecoveryCloudBackup,
  stepHistoricalRecoveryExecution, stepHistoricalRecoveryPostAudit
} from './storage-historical-recovery-run.js';
import { normalizeCapturedXlabsRace } from './import/xlabs-telemetry.js';
import {
  createXlabsPositionReconstructionJob,
  getXlabsPositionReconstructionJob,
  normalizeCapturedXlabsPositionReconstruction,
  runXlabsPositionReconstructionBatch,
  stepXlabsPositionReconstructionJob
} from './xlabs-position-reconstruction-v1.js';
import { ensureXlabsIntervalsForSource, runXlabsIntervalRepairBatch } from './import/xlabs-interval-repair.js';
import { normalizeCapturedOfficialRace } from './import/official-historical-race.js';
import { ensureDailyOfficialHistoryJobs, getHistoricalBackfill, runHistoricalBackfillBatch, runHistoricalBackfillStep, startHistoricalBackfill } from './import/official-historical-backfill.js';
import { ensureRecentDailyXlabsJobs, getXlabsBackfill, runXlabsBackfillBatch, runXlabsBackfillStep, startXlabsBackfill } from './import/xlabs-backfill.js';
import { captureCalendar, captureGame, captureRace } from './provider/official.js';
import { runPostRaceSettlementBatch } from './post-race-settlement-v1.js';
import { settleNextTravdataManualSystems } from './travdata-manual-settlement.js';
import { isBudgetedExpansion, manualExpansionBudgetDecision } from './manual-usage-gate.js';
import { getStatisticsDataBackfillStatus, runNextStatisticsDataBackfill } from './statistics-data-backfill-v1.js';
import { captureXlabsDate } from './provider/xlabs.js';
import { captureXlabsRaceJson } from './provider/xlabs-race.js';
import { captureReferencedXlabsScript, captureXlabsContextScripts, XLABS_SCRIPT_SELECTOR_VERSION } from './provider/xlabs-script.js';
import { getRound } from './routes/rounds.js';
import { createHypothesis } from './routes/learning.js';
import { verifyCapturedOfficialNormalization } from './routes/official-verification.js';
import { verifyCapturedXlabsNormalization } from './routes/xlabs-verification.js';
import { inspectCapturedXlabs } from './routes/xlabs-inspection.js';
import { inspectCapturedXlabsScript } from './routes/xlabs-script-inspection.js';
import { resolveCapturedXlabsRequestPath } from './routes/xlabs-path-resolution.js';
import { getEntityDetail, getEntitySummary, listEntities, searchEntities } from './routes/entities.js';
import { getEntityStartHistory } from './routes/entity-history.js';
import { getLinkedHorses } from './routes/entity-links.js';
import { toEntityAppView } from './routes/entity-view.js';
import { getGameHistoryDetail, listGameHistory } from './routes/games.js';
import { getGameHistorySummary } from './routes/game-summary.js';
import { appAuthConfigured, appPasswordMatches, createAppSessionCookie, hasValidAppSession } from './app-auth.js';
import { htmlResponse, redirectResponse, renderAppPage, renderLoginPage } from './app-page-history.js';
import { renderReferenceImportPage } from './app-reference-import.js';
import { applyRunSafetyResult, createRunSafetyState, exceedsCostSafety, observeD1Operation } from './cost-safety.js';
import {
  executeRawCleanupBatch,
  executeSnapshotCleanupBatch,
  planRawCleanupBatch,
  planSnapshotCleanupBatch
} from './storage-cleanup-executor.js';
import { checkpointStorageCleanupSession, startOrResumeStorageCleanupSession } from './storage-cleanup-session.js';
import {
  assertStorageCleanupAuthorization,
  applyStorageCleanupAuditPage,
  bindStorageCleanupIntegrityAudit,
  getStorageCleanupAuditRun,
  prepareStorageCleanupAuditStep,
  recordStorageCleanupAuditStartCost,
  settleStorageCleanupAuditPage,
  startOrResumeStorageCleanupAudit,
} from './storage-cleanup-audit.js';
import { getAutomationControl, getCloudflareUsage } from './settings-drift.js';
import { MORNING_STAGE_BUDGETS, MORNING_RUN_BUDGET, evaluateWorkloadPressure, morningStageDecision } from './morning-budget.js';
import { morningFailureReason, morningFailureCounts, morningStageError, morningPartWithPreviousAttempt } from './morning-recovery.js';

import { NORMALIZATION_CONTINUATION_CRON, runDailyLiveNormalization, withLiveNormalizationLease, recordMorningCapture, runMorningPromotions, readMorningNormalization } from './morning-normalization.js';

const LIVE_MORNING_CRON = '15 5 * * *';
const MORNING_RECOVERY_CRON = '45 5 * * *';
const RECOVERY_INACTIVE_MS = 12 * 60_000;
const RECOVERY_MIN_PRIMARY_AGE_MS = 18 * 60_000;
// Each Cron must leave room for the second 05:45 UTC continuation. Cloudflare
// enforces a finite scheduled-execution window; completing a source chunk and
// saving its checkpoint is safer than starting unbounded historical work.
const MORNING_CRON_WORK_WINDOW_MS = 8 * 60_000;
const DAILY_OFFICIAL_BATCH_RUNS = 3;
const DAILY_XLABS_BATCH_RUNS = 2;
const MAX_LOGIN_FORM_BYTES = 8 * 1024;
const MAX_REFERENCE_IMPORT_BYTES = 1024 * 1024;
const MAX_REFERENCE_MULTIPART_BYTES = MAX_REFERENCE_IMPORT_BYTES + 64 * 1024;

// A read-only GitHub workflow is not a sufficient execution boundary: both
// persistent admin and temporary audit credentials can reach Worker routes.
// Until a separately protected, reviewed execution mechanism exists, no
// HTTP request may start or advance a destructive cleanup session or execute
// a snapshot/raw cleanup batch.
const DISABLED_STORAGE_CLEANUP_MUTATION_PATHS = new Set([
  '/v1/storage-cleanup/session/start',
  '/v1/storage-cleanup/session/audit',
  '/v1/storage-cleanup/session/checkpoint',
  '/v1/storage-cleanup/snapshots/execute',
  '/v1/storage-cleanup/raw/execute'
]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

function combinedCost(...parts) {
  return parts.reduce((total, value) => ({
    rowsRead: total.rowsRead + Math.max(0, Number(value?.rowsRead || 0)),
    rowsWritten: total.rowsWritten + Math.max(0, Number(value?.rowsWritten || 0)),
    d1DurationMs: total.d1DurationMs + Math.max(0, Number(value?.d1DurationMs || 0)),
    durationMs: total.durationMs + Math.max(0, Number(value?.durationMs || 0))
  }), { rowsRead: 0, rowsWritten: 0, d1DurationMs: 0, durationMs: 0 });
}

async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('content-type must be application/json');
  return request.json();
}

async function readJsonLimited(request, maxBytes) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('content-type must be application/json');
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error('reference round payload exceeds 1 MB limit');
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('reference round payload exceeds 1 MB limit');
  return JSON.parse(text);
}

// The login endpoint is public. Read no more than a small bounded request
// before parsing URL-encoded or multipart credentials; do not buffer an
// attacker-supplied large form in request.formData().
// Per-Cloudflare-location request throttling reduces online guessing against
// this single-user password login. Cloudflare supplies cf-connecting-ip; an
// unavailable binding must not silently disable the production protection.
async function loginRateLimitDenied(request, env) {
  const limiter = env.APP_LOGIN_RATE_LIMITER;
  if (typeof limiter?.limit !== 'function') {
    if (env.PREVIEW_DATA_MODE === 'synthetic') return null;
    return htmlResponse(renderLoginPage({ error: true }), 503);
  }
  const suppliedIp = String(request.headers.get('cf-connecting-ip') || '').trim();
  const clientKey = suppliedIp.length <= 80 && /^[0-9a-fA-F.:]+$/.test(suppliedIp)
    ? suppliedIp : 'unknown-client';
  try {
    const decision = await limiter.limit({ key: 'kentaurai-login:' + clientKey });
    return decision?.success === true
      ? null
      : htmlResponse(renderLoginPage({ error: true }), 429);
  } catch {
    return htmlResponse(renderLoginPage({ error: true }), 503);
  }
}

async function readBoundedLoginForm(request) {
  const claimed = request.headers.get('content-length');
  if (claimed != null) {
    const length = Number(claimed);
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_LOGIN_FORM_BYTES) return null;
  }
  if (!request.body) return new FormData();

  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_LOGIN_FORM_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const parsed = new Request(request.url, {
    method: 'POST',
    headers: { 'content-type': request.headers.get('content-type') },
    body: bytes
  });
  return parsed.formData();
}

async function readReferenceRoundUpload(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('multipart/form-data')) throw new Error('reference round upload must use multipart/form-data');
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REFERENCE_MULTIPART_BYTES) throw new Error('reference round payload exceeds 1 MB limit');

  const form = await request.formData();
  const files = form.getAll('reference_round');
  if (files.length !== 1 || typeof files[0]?.text !== 'function') throw new Error('select exactly one reference round JSON file');
  const file = files[0];
  if (file.size > MAX_REFERENCE_IMPORT_BYTES) throw new Error('reference round payload exceeds 1 MB limit');
  const text = await file.text();
  if (new TextEncoder().encode(text).byteLength > MAX_REFERENCE_IMPORT_BYTES) throw new Error('reference round payload exceeds 1 MB limit');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('reference round file must contain valid JSON');
  }
}

async function handleProviderCapture(env, body) {
  const kind = String(body.kind || '').toLowerCase();
  if (kind === 'calendar') return captureCalendar(env, body.date);
  if (kind === 'game') return captureGame(env, body.game_id);
  if (kind === 'race') return captureRace(env, body.race_id);
  throw new Error('kind must be calendar, game or race');
}

async function handleAppApi(request, env, url) {
  if (!(await hasValidAppSession(request, env))) return json({ error: 'unauthorized' }, 401);
  const path = url.pathname;

  if (request.method === 'POST' && path === '/app/api/import/reference-round') {
    const payload = await readJsonLimited(request, MAX_REFERENCE_IMPORT_BYTES);
    return json(await importReferenceRound(env, payload), 201);
  }
  if (request.method === 'GET' && path === '/app/api/summary') return json(await getEntitySummary(env));
  if (request.method === 'GET' && path === '/app/api/search') return json(await searchEntities(env, url.searchParams.get('q'), url.searchParams.get('limit')));
  if (request.method === 'GET' && path === '/app/api/games/summary') return json(await getGameHistorySummary(env));
  if (request.method === 'GET' && path === '/app/api/games') {
    return json(await listGameHistory(env, {
      gameType: url.searchParams.get('type'),
      sort: url.searchParams.get('sort'),
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset')
    }));
  }

  const gameDetailMatch = path.match(/^\/app\/api\/games\/([^/]+)$/);
  if (request.method === 'GET' && gameDetailMatch) {
    const data = await getGameHistoryDetail(env, decodeURIComponent(gameDetailMatch[1]));
    return data ? json(data) : json({ error: 'not_found' }, 404);
  }

  const historyMatch = path.match(/^\/app\/api\/entities\/(horses|trainers|drivers)\/([^/]+)\/starts$/);
  if (request.method === 'GET' && historyMatch) {
    return json(await getEntityStartHistory(env, historyMatch[1], decodeURIComponent(historyMatch[2]), {
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset')
    }));
  }

  const linkedHorsesMatch = path.match(/^\/app\/api\/entities\/(trainers|drivers)\/([^/]+)\/horses$/);
  if (request.method === 'GET' && linkedHorsesMatch) {
    return json(await getLinkedHorses(env, linkedHorsesMatch[1], decodeURIComponent(linkedHorsesMatch[2]), {
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset')
    }));
  }

  const detailMatch = path.match(/^\/app\/api\/entities\/(horses|trainers|drivers)\/([^/]+)$/);
  if (request.method === 'GET' && detailMatch) {
    const full = url.searchParams.get('full') === '1';
    const data = await getEntityDetail(env, detailMatch[1], decodeURIComponent(detailMatch[2]), {
      includeStarts: false,
      includeObservation: full,
      includeStats: full,
      includeBreakdowns: full,
      includeCoverage: full
    });
    return data ? json(toEntityAppView(data)) : json({ error: 'not_found' }, 404);
  }

  const listMatch = path.match(/^\/app\/api\/entities\/(horses|trainers|drivers)$/);
  if (request.method === 'GET' && listMatch) {
    return json(await listEntities(env, listMatch[1], {
      q: url.searchParams.get('q'),
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset')
    }));
  }

  return json({ error: 'not_found' }, 404);
}

async function handleApp(request, env, url) {
  const path = url.pathname;
  if (!appAuthConfigured(env)) {
    if (path.startsWith('/app/api/')) return json({ error: 'service_unavailable' }, 503);
    return htmlResponse(renderLoginPage(), 503);
  }
  if (path.startsWith('/app/api/')) return handleAppApi(request, env, url);
  if (request.method === 'GET' && path === '/app/login') {
    if (await hasValidAppSession(request, env)) return redirectResponse('/app');
    return htmlResponse(renderLoginPage({ error: url.searchParams.get('error') === '1' }));
  }
  if (request.method === 'POST' && path === '/app/login') {
    const rateLimitDenied = await loginRateLimitDenied(request, env);
    if (rateLimitDenied) return rateLimitDenied;
    const type = request.headers.get('content-type') || '';
    if (!type.includes('application/x-www-form-urlencoded') && !type.includes('multipart/form-data')) return htmlResponse(renderLoginPage({ error: true }), 400);
    const form = await readBoundedLoginForm(request);
    if (!form) return htmlResponse(renderLoginPage({ error: true }), 413);
    if (!appPasswordMatches(env, form.get('password'))) return redirectResponse('/app/login?error=1');
    return redirectResponse('/app', { 'set-cookie': await createAppSessionCookie(env) });
  }
  if (path === '/app/import/reference-round') {
    if (!(await hasValidAppSession(request, env))) return redirectResponse('/app/login');
    if (request.method === 'GET') return htmlResponse(renderReferenceImportPage());
    if (request.method === 'POST') {
      try {
        const payload = await readReferenceRoundUpload(request);
        const result = await importReferenceRound(env, payload);
        return htmlResponse(renderReferenceImportPage({ result }));
      } catch (error) {
        return htmlResponse(renderReferenceImportPage({ error: error.message }), 400);
      }
    }
  }
  if (request.method === 'GET' && (path === '/app' || path === '/app/')) {
    if (!(await hasValidAppSession(request, env))) return redirectResponse('/app/login');
    return htmlResponse(renderAppPage());
  }
  return json({ error: 'not_found' }, 404);
}

async function handleFetch(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === 'GET' && path === '/health') return json({ ok: true, service: 'kentaurai-api', version: '0.5.0', xlabsScriptSelector: XLABS_SCRIPT_SELECTOR_VERSION });
  if (path === '/') return redirectResponse('/app');
  if (path.startsWith('/app')) return handleApp(request, env, url);
  let v75Authorization = null;
  if (path.startsWith('/v1/v75/backfill/')) {
    v75Authorization = await authorizeV75BackfillRequest(request, env);
    if (v75Authorization instanceof Response) return v75Authorization;
  } else if (path.startsWith('/v1/')) {
    // Backup credentials are scoped exclusively to backup endpoints:
    // they MUST NOT authorize historical restore, cleanup or admin routes.
    const denied = path.startsWith('/v1/storage-cleanup/legacy-backup-diagnostic/')
      ? (multipartDiagnosticCapability(request,env) ? null : json({error:'unauthorized'},401))
      : path.startsWith('/v1/storage-cleanup/legacy-backup-multipart/')
      ? (multipartBackupCapability(request,env) ? null : json({error:'unauthorized'},401))
      : path.startsWith('/v1/storage-cleanup/legacy-backup/')
      ? (legacyBackupCapability(request,env) ? null : json({error:'unauthorized'},401))
      : path.startsWith('/v1/storage-cleanup/')
        ? requireStorageCleanupAdmin(request, env)
        : requireAdmin(request, env);
    if (denied) return denied;
  }
  if (request.method === 'POST' && isBudgetedExpansion(path)) {
    const decision = await manualExpansionBudgetDecision(env);
    if (!decision.allowed) {
      return json({
        error:'manual_expansion_paused_for_usage_safety',
        level:decision.level,
        reason:decision.reason
      },429);
    }
  }
  // Dedicated READ-ONLY diagnostic capability. Never authorizes start,
  // export, polling, R2 mutation or any existing administrative endpoint.
  if(path.startsWith('/v1/storage-cleanup/legacy-backup-diagnostic/')){
    if(!multipartDiagnosticCapability(request,env))
      return json({error:'unauthorized'},401);
    const action=path.slice('/v1/storage-cleanup/legacy-backup-diagnostic/'.length);
    try{
      if(request.method==='GET'&&action==='auth-check')
        return json({ok:true,scope:'legacy_multipart_diagnostic_only'});
      if(request.method==='GET'&&action==='inspect')
        return json(await inspectMultipartBackupState(env));
      if(request.method==='GET'&&action==='metadata')
        return json(await inspectMultipartD1Metadata(env));
      return json({error:'not_found'},404);
    }catch{
      console.error('read-only private backup inspection safely stopped');
      return json({error:'legacy_multipart_diagnostic_unavailable'},409);
    }
  }
  // Isolated backup-only multipart capability. Explicit manual invocation,
  // all state and source SQL remain within private Cloudflare Worker/R2.
  if(path.startsWith('/v1/storage-cleanup/legacy-backup-multipart/')){
    if(!multipartBackupCapability(request,env))
      return json({error:'unauthorized'},401);
    const action=path.slice('/v1/storage-cleanup/legacy-backup-multipart/'.length);
    try {
      if(request.method==='GET'&&action==='auth-check')
        return json({ok:true,scope:'legacy_multipart_backup_only'});
      if(request.method==='GET'&&action==='status')
        return json(await privateMultipartBackup.status(env));
      if(request.method==='POST'&&action==='start')
        return json(await privateMultipartBackup.start(env));
      if(request.method==='POST'&&action==='poll')
        return json(await privateMultipartBackup.poll(env));
      if(request.method==='POST'&&action==='refresh')
        return json(await privateMultipartBackup.refresh(env));
      if(request.method==='POST'&&action==='step')
        return json(await privateMultipartBackup.step(env));
      if(request.method==='POST'&&action==='finalize')
        return json(await privateMultipartBackup.finalize(env));
      return json({error:'not_found'},404);
    }catch(error){
      // A safe, bounded stage enum helps diagnose the next 409 without
      // exposing Cloudflare body, source IDs, raw SQL or private R2 keys.
      const startFailure=action==='start'?safeMultipartStartError(error):null;
      console.error('private multipart backup safely stopped',startFailure||'unknown_stage');
      return json({
        error:'legacy_multipart_backup_unavailable',
        ...(startFailure?{stage:startFailure.stage,reason:startFailure.reason}:{})
      },409);
    }
  }
  // Explicitly manual BACKUP ONLY: different short-lived capability from
  // permanent ADMIN_TOKEN. SQL bytes stream Cloudflare -> private R2 only.
  if (path.startsWith('/v1/storage-cleanup/legacy-backup/')) {
    if (!legacyBackupCapability(request,env))
      return json({error:'legacy_backup_capability_required'},403);
    try {
      if(request.method==='GET' && path.endsWith('/auth-check'))
        return json({ok:true,scope:'legacy_backup_only'});
      if(request.method==='GET' && path.endsWith('/status'))
        return json(await getLegacyBackupStatus(env));
      if(request.method==='POST' && path.endsWith('/start'))
        return json(await beginLegacyBackup(env));
      if(request.method==='POST' && path.endsWith('/poll'))
        return json(await pollLegacyBackup(env));
      return json({error:'not_found'},404);
    } catch {
      console.error('private legacy backup stopped safely');
      return json({error:'legacy_backup_unavailable'},409);
    }
  }
  // The source-bound audit may still perform read-only checks and planning.
  // Destructive session and execute routes are disabled for ALL credentials,
  // including the persistent ADMIN_TOKEN and temporary cleanup-only token.
  if (DISABLED_STORAGE_CLEANUP_MUTATION_PATHS.has(path)) {
    return json({ error: 'storage_cleanup_execution_disabled' }, 403);
  }
  if (request.method === 'GET' && path === '/v1/storage-cleanup/auth-check') {
    return json({ ok: true, scope: 'storage_cleanup' });
  }
  if (request.method === 'GET' && path.startsWith('/v1/rounds/')) {
    const roundId = decodeURIComponent(path.slice('/v1/rounds/'.length));
    const data = await getRound(env, roundId);
    return data ? json(data) : json({ error: 'not_found' }, 404);
  }
  if (request.method === 'POST' && path === '/v1/provider/capture') return json(await handleProviderCapture(env, await readJson(request)), 201);
  if (path.startsWith('/v1/v75/backfill/')) {
    try {
      const visibleState = state => v75Authorization.kind === 'temporary' ? v75BackfillWorkflowState(state) : state;
      if (request.method === 'GET' && path === '/v1/v75/backfill/auth-check') {
        return json(v75BackfillAuthSummary(v75Authorization));
      }
      if (request.method === 'POST' && path === '/v1/v75/backfill/start') {
        const body = v75Authorization.body || await readJson(request);
        return json(visibleState(await startV75Backfill(env, body.start_date, body.end_date, { resume: body.resume === true })), 201);
      }
      if (request.method === 'POST' && path === '/v1/v75/backfill/step') {
        const body = v75Authorization.body || await readJson(request);
        return json(visibleState(await stepV75Backfill(env, body.job_id)));
      }
      if (request.method === 'GET' && path === '/v1/v75/backfill/status') {
        return json(visibleState(await getV75Backfill(env, v75Authorization.jobId || url.searchParams.get('job_id'))));
      }
      if (request.method === 'GET' && path === '/v1/v75/backfill/report') {
        return json(await getV75BackfillReport(env, v75Authorization.jobId || url.searchParams.get('job_id')));
      }
      return json({ error: 'not_found' }, 404);
    } catch {
      return json({ error: path === '/v1/v75/backfill/report'
        ? 'v75_backfill_report_unavailable' : 'v75_backfill_request_failed' }, 409);
    }
  }
  if (request.method === 'POST' && path === '/v1/live/capture') {
    const body = await readJson(request);
    return json(await captureUpcomingOfficialGames(env, body.scheduled_at ?? Date.now(), {
      includeToday: body.include_today !== false,
      daysAhead: body.days_ahead
    }), 201);
  }
  if (request.method === 'POST' && path === '/v1/live/normalize-next') {
    return json(await withLiveNormalizationLease(env, () => normalizeNextPendingOfficialGame(env)));
  }
  if (request.method === 'POST' && path === '/v1/xlabs/capture') {
    const body = await readJson(request);
    return json(await captureXlabsDate(env, body.date), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/capture-race-json') {
    const body = await readJson(request);
    return json(await captureXlabsRaceJson(env, body.source_record_id, body.track_id, body.race_number), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/capture-script') {
    const body = await readJson(request);
    return json(await captureReferencedXlabsScript(env, body.source_record_id, body.script_name), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/capture-context') {
    const body = await readJson(request);
    return json(await captureXlabsContextScripts(env, body.source_record_id), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/inspect') {
    const body = await readJson(request);
    return json(await inspectCapturedXlabs(env, body.source_record_id));
  }
  if (request.method === 'POST' && path === '/v1/xlabs/inspect-script') {
    const body = await readJson(request);
    return json(await inspectCapturedXlabsScript(env, body.source_record_id));
  }
  if (request.method === 'POST' && path === '/v1/xlabs/resolve-request-path') {
    const body = await readJson(request);
    return json(await resolveCapturedXlabsRequestPath(env, body.source_record_id));
  }
  if (request.method === 'POST' && path === '/v1/xlabs/normalize') {
    const body = await readJson(request);
    const telemetry = await normalizeCapturedXlabsRace(env, body.source_record_id);
    const intervals = await ensureXlabsIntervalsForSource(env, body.source_record_id);
    const positions = await normalizeCapturedXlabsPositionReconstruction(env, body.source_record_id);
    return json({ ...telemetry, intervals, positions });
  }
  if (request.method === 'POST' && path === '/v1/xlabs/interval-repair') {
    const body = await readJson(request);
    return json(await runXlabsIntervalRepairBatch(env, { limit: body.limit }));
  }
  if (request.method === 'POST' && path === '/v1/xlabs/verify-normalization') {
    const body = await readJson(request);
    return json(await verifyCapturedXlabsNormalization(env, body.source_record_id));
  }

  if (request.method === 'POST' && path === '/v1/xlabs/position-reconstruction/start') {
    const body = await readJson(request);
    return json(await createXlabsPositionReconstructionJob(env, { startDate: body.start_date, endDate: body.end_date }), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/position-reconstruction/step') {
    const body = await readJson(request);
    return json(await stepXlabsPositionReconstructionJob(env, body.job_id));
  }
  if (request.method === 'GET' && path === '/v1/xlabs/position-reconstruction/status') {
    const job = await getXlabsPositionReconstructionJob(env, url.searchParams.get('job_id'));
    return job ? json(job) : json({ error:'not_found' }, 404);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/backfill/start') {
    const body = await readJson(request);
    return json(await startXlabsBackfill(env, body.start_date, body.end_date, { resume: body.resume === true }), 201);
  }
  if (request.method === 'POST' && path === '/v1/xlabs/backfill/step') {
    const body = await readJson(request);
    return json(await runXlabsBackfillStep(env, body.job_id));
  }
  if (request.method === 'GET' && path === '/v1/xlabs/backfill/status') {
    return json(await getXlabsBackfill(env, url.searchParams.get('job_id')));
  }
  if (request.method === 'POST' && path === '/v1/provider/normalize') {
    const body = await readJson(request);
    return json(await withLiveNormalizationLease(env, () => normalizeCapturedOfficialGameSequential(env, body.source_record_id, body.cursor ?? 0)));
  }
  if (request.method === 'POST' && path === '/v1/provider/normalize-race') {
    const body = await readJson(request);
    return json(await normalizeCapturedOfficialRace(env, body.source_record_id));
  }
  if (request.method === 'POST' && path === '/v1/provider/verify-normalization') {
    const body = await readJson(request);
    return json(await verifyCapturedOfficialNormalization(env, body.source_record_id));
  }
  if (request.method === 'POST' && path === '/v1/historical/backfill/start') {
    const body = await readJson(request);
    return json(await startHistoricalBackfill(env, body.start_date, body.end_date, { resume: body.resume === true }), 201);
  }
  if (request.method === 'POST' && path === '/v1/historical/backfill/step') {
    const body = await readJson(request);
    return json(await runHistoricalBackfillStep(env, body.job_id));
  }
  if (request.method === 'GET' && path === '/v1/historical/backfill/status') {
    return json(await getHistoricalBackfill(env, url.searchParams.get('job_id')));
  }
  if (request.method === 'POST' && path === '/v1/import/editorial') return json(await importEditorial(env, await readJson(request)), 201);
  if (request.method === 'POST' && path === '/v1/import/reference-round') return json(await importReferenceRound(env, await readJson(request)), 201);
  if (request.method === 'POST' && path === '/v1/import/raw') {
    const body = await readJson(request);
    const fetchedAt = body.fetched_at || new Date().toISOString();
    const result = await archiveRawPayload(env, {
      sourceType: String(body.source_type || 'manual'),
      externalId: body.external_id || null,
      sourceUrl: body.source_url || null,
      fetchedAt,
      payload: body.payload,
      qualityStatus: body.quality_status || 'unknown',
      rightsStatus: body.rights_status || null,
      metadata: body.metadata || null
    });
    return json(result, 201);
  }
  if (request.method === 'POST' && path === '/v1/statistics/backfill/step') {
    const body = await readJson(request);
    return json(await runNextStatisticsDataBackfill(env, {
      roundId: body.round_id || null
    }));
  }
  if (request.method === 'GET' && path === '/v1/statistics/backfill/status') {
    return json(await getStatisticsDataBackfillStatus(env));
  }
  // Private, bounded, READ-ONLY R2 evidence verification. No repair, no raw
  // payload, no source identifiers, and no cleanup authorization is returned.
  if (request.method === 'GET' && path === '/v1/storage-cleanup/raw-evidence/sample') {
    try {
      return json(await inspectPrivateRawSnapshotEvidence(env));
    } catch {
      return json({ error: 'raw_evidence_sample_unavailable' }, 409);
    }
  }
  // Private factual comparison: verified R2 originals versus exact D1
  // representations. Its cursor is opaque and never written to public logs.
  // No mutation or approval is reachable through this endpoint.
  if (request.method === 'GET' && path === '/v1/storage-cleanup/reconciliation/page') {
    try {
      return json(await inspectPrivateSnapshotReconciliationPage(env, {
        family: url.searchParams.get('family'),
        cursor: url.searchParams.get('cursor')
      }));
    } catch {
      return json({ error: 'reconciliation_page_unavailable' }, 409);
    }
  }
  // Dedicated READ-ONLY preview. A separate /run/apply-step route below
  // requires an explicit short-lived restoration capability plus a verified
  // private backup; this preview never performs restoration.
  if (request.method === 'GET' && path === '/v1/storage-cleanup/restoration/preview') {
    try {
      return json(await inspectHistoricalRestorationPage(env, {
        family: url.searchParams.get('family'),
        cursor: url.searchParams.get('cursor')
      }));
    } catch {
      return json({ error: 'restoration_preview_unavailable' }, 409);
    }
  }
  // Recovery run state is private, source IDs and evidence remain in D1.
  // Only the explicitly reviewed restoration execution step may insert
  // source-owned facts; it requires a separate capability and private backup.
  if (path.startsWith('/v1/storage-cleanup/restoration/run/')) {
    try {
      if (request.method === 'GET' && path.endsWith('/status')) {
        return json(await historicalRecoveryStatus(env,{
          runId:url.searchParams.get('run_id')
        }));
      }
      if (request.method === 'POST') {
        const body=await readJson(request);
        if(path.endsWith('/start')) return json(await startHistoricalRecoveryRun(env,{
          supersedesRunId:body.supersedes_run_id ?? null
        }));
        if(path.endsWith('/scan-step')) return json(await stepHistoricalRecoveryInventory(env,{
          runId:body.run_id
        }));
        if(path.endsWith('/backup-start')) return json(await startHistoricalRecoveryCloudBackup(env,{
          runId:body.run_id
        }));
        if(path.endsWith('/backup-poll')) return json(await pollHistoricalRecoveryCloudBackup(env,{
          runId:body.run_id
        }));
        if(path.endsWith('/apply-step')) return json(await stepHistoricalRecoveryExecution(env,{
          runId:body.run_id,approved:body.approved===true,authorization:body.authorization
        }));
        if(path.endsWith('/post-audit-step')) return json(await stepHistoricalRecoveryPostAudit(env,{
          runId:body.run_id
        }));
      }
      return json({error:'not_found'},404);
    } catch(error) {
      console.error('private historical recovery stopped');
      return json({error:'historical_recovery_not_authorized_or_unavailable'},409);
    }
  }
  if (request.method === 'GET' && path === '/v1/storage-cleanup/audit') {
    return json({ error: 'use_resumable_cleanup_audit' }, 409);
  }
  // Authenticated read-only recovery endpoint. Does NOT increment
  // continuation counters or approve any unsettled audit page.
  if (request.method === 'GET' && path === '/v1/storage-cleanup/audit/status') {
    const id = url.searchParams.get('audit_run_id');
    const observed = await observeD1Operation(
      env, 'storage_cleanup_integrity_audit:status',
      (observedEnv) => getStorageCleanupAuditRun(observedEnv, id)
    );
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/audit/start') {
    const body = await readJson(request);
    const observed = await observeD1Operation(
      env,
      'storage_cleanup_integrity_audit:start',
      (observedEnv) => startOrResumeStorageCleanupAudit(observedEnv, body)
    );
    const persisted = observed.value?.auditRunId
      ? await recordStorageCleanupAuditStartCost(env, observed.value.auditRunId, observed.metrics, observed.safetyStop)
      : observed.value;
    return json({ ...persisted, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/audit/step') {
    const body = await readJson(request);
    const prepared = await observeD1Operation(
      env,
      'storage_cleanup_integrity_audit:page_read',
      (observedEnv) => prepareStorageCleanupAuditStep(observedEnv, body)
    );
    if (!prepared.value?.preparedPage) {
      return json({
        ...prepared.value,
        cost: prepared.metrics,
        safetyStop: prepared.safetyStop,
        safetyStopScope: null
      });
    }
    if (prepared.safetyStop) {
      const rejected = await recordStorageCleanupAuditStartCost(
        env, prepared.value.auditRunId, prepared.metrics, true
      );
      return json({
        ...rejected,
        cost: prepared.metrics,
        safetyStop: true,
        safetyStopScope: prepared.value.preparedPage.target
      });
    }
    const applied = await observeD1Operation(
      env,
      'storage_cleanup_integrity_audit:page_commit',
      (observedEnv) => applyStorageCleanupAuditPage(observedEnv, prepared.value.preparedPage)
    );
    const cost = combinedCost(prepared.metrics, applied.metrics);
    const safetyStop = exceedsCostSafety(cost);
    if (applied.value?.applied === false) {
      const current = await recordStorageCleanupAuditStartCost(
        env, prepared.value.auditRunId, cost, safetyStop
      );
      return json({
        ...current,
        concurrentRetry: true,
        cost,
        safetyStop,
        safetyStopScope: prepared.value.preparedPage.target
      });
    }
    const settled = await settleStorageCleanupAuditPage(
      env, prepared.value.preparedPage, cost, { safetyStop }
    );
    return json({
      ...settled,
      cost,
      safetyStop,
      safetyStopScope: prepared.value.preparedPage.target
    });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/session/audit') {
    const body = await readJson(request);
    const bindingObserved = await observeD1Operation(
      env,
      'storage_cleanup_session_integrity_audit:binding',
      (observedEnv) => bindStorageCleanupIntegrityAudit(observedEnv, body)
    );
    return json({
      ...bindingObserved.value,
      cost: bindingObserved.metrics,
      safetyStop: bindingObserved.safetyStop
    });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/session/start') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_session_start', (observedEnv) => startOrResumeStorageCleanupSession(observedEnv, body));
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/session/checkpoint') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_session_checkpoint', (observedEnv) => checkpointStorageCleanupSession(observedEnv, body));
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  // A bounded READ-ONLY preliminary scope preview. Unlike the global strict
  // audit, known missing source representations only quarantine their own
  // candidate rows; they do not authorize any production mutation.
  if (request.method === 'POST' && path === '/v1/storage-cleanup/snapshots/preview-selective') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_selective_preview', async (observedEnv) =>
      planSnapshotCleanupBatch(observedEnv, {
        family: body.family, limit: Math.min(25, Number(body.limit) || 25),
        cursor: body.cursor, selective: true, verifyRawHead: true
      })
    );
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/snapshots/plan') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_snapshot_plan', async (observedEnv) => {
      await assertStorageCleanupAuthorization(observedEnv, body);
      return planSnapshotCleanupBatch(observedEnv, body);
    });
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/snapshots/execute') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_snapshot_execute', async (observedEnv) => {
      const authorization = await assertStorageCleanupAuthorization(observedEnv, body, { requireSession: true });
      return executeSnapshotCleanupBatch(observedEnv, { ...body, _authorization: authorization });
    });
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/raw/plan') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_raw_plan', async (observedEnv) => {
      await assertStorageCleanupAuthorization(observedEnv, body);
      return planRawCleanupBatch(observedEnv, body);
    });
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/storage-cleanup/raw/execute') {
    const body = await readJson(request);
    const observed = await observeD1Operation(env, 'storage_cleanup_raw_execute', async (observedEnv) => {
      const authorization = await assertStorageCleanupAuthorization(observedEnv, body, { requireSession: true });
      return executeRawCleanupBatch(observedEnv, { ...body, _authorization: authorization });
    });
    return json({ ...observed.value, cost: observed.metrics, safetyStop: observed.safetyStop });
  }
  if (request.method === 'POST' && path === '/v1/learning/hypotheses') return json(await createHypothesis(env, await readJson(request)), 201);
  return json({ error: 'not_found' }, 404);
}

async function runScheduledPart(name, env, fn) {
  try {
    const observed = await observeD1Operation(env, `morning_cron:${name}`, fn, MORNING_STAGE_BUDGETS[name]);
    return { name, ok: true, result: observed.value, cost: observed.metrics, safetyStop: observed.safetyStop };
  } catch (error) {
    console.error(error);
    const details = error.morningDetails;
    return { name, ok: false, error: String(error.message).slice(0, 1000), cost: error.costSafety?.metrics || null, safetyStop: Boolean(error.costSafety?.safetyStop),
      ...(details?.failureCounts ? { failureCounts: details.failureCounts } : {}),
      ...(name === 'live_capture_morning' && details?.captureRetryPlan ? { captureRetryPlan: details.captureRetryPlan } : {}) };
  }
}

function skippedScheduledPart(name, reason) {
  return { name, ok: true, skipped: true, reason };
}

async function runLiveNormalizationMorning(env, scheduledTime) {
  return runDailyLiveNormalization(env, scheduledTime);
}

// A continuation may only consume archived raw data. Never replay a provider
// capture or result/telemetry workflow merely because live normalization lags.
async function runMorningNormalizationContinuation(controller, env, options={}) {
  const at=new Date(controller.scheduledTime||Date.now()),day=at.toISOString().slice(0,10);
  if (!(await getAutomationControl(env)).enabled) return {skipped:true,reason:'automatic_workflows_paused'};
  const row=await env.DB.prepare(`SELECT metadata_json,status FROM import_runs WHERE id=? AND source_type='scheduled_orchestrator'`)
    .bind('cron_'+day.replaceAll('-','')).first();
  if(!row) return {skipped:true,reason:'no_morning_checkpoint'};
  let meta;try{meta=JSON.parse(row.metadata_json||'{}')}catch{return {skipped:true,reason:'invalid_morning_checkpoint'}};
  // No concurrent heavy work, even if a prior invocation was interrupted.
  const checkpoint=Date.parse(meta.checkpointAt||'');
  if((meta.activeStage||row.status==='running') && (!Number.isFinite(checkpoint)||Date.now()-checkpoint<25*60_000)) return {skipped:true,reason:'morning_still_active'};
  // The account check is the primary's observation from this same morning,
  // not a new Analytics request on every scheduled continuation.
  let allowed=meta.usagePressure?.allowExpansion===true&&meta.usagePressure?.day===day;
  if(!allowed && ['normal','unknown'].includes(meta.usagePressure?.level)) {
    // One recheck after early-morning analytics delay, not one call per slot.
    await env.DB.prepare('INSERT OR IGNORE INTO morning_normalization_daily(day) VALUES(?)').bind(day).run();
    const claimed=await env.DB.prepare('UPDATE morning_normalization_daily SET analytics_rechecked=1 WHERE day=? AND analytics_rechecked=0').bind(day).run();
    if(Number(claimed.meta?.changes)===1) {
      const usage=await (options.getUsage||getCloudflareUsage)(env,{now:at,includeDailyUsage:true,includeWorkersUsage:true,includeR2DailyUsage:true,includeQueryInsights:false}).catch(()=>null);
      allowed=evaluateWorkloadPressure(usage,at).allowExpansion===true;
      if(allowed) await env.DB.prepare('UPDATE morning_normalization_daily SET analytics_expansion_allowed=1 WHERE day=?').bind(day).run();
    } else {
      const cached=await env.DB.prepare('SELECT analytics_expansion_allowed FROM morning_normalization_daily WHERE day=?').bind(day).first();
      allowed=cached?.analytics_expansion_allowed===1;
    }
  }
  if(!allowed) {
    await env.DB.prepare('INSERT OR IGNORE INTO morning_normalization_daily(day) VALUES(?)').bind(day).run();
    await env.DB.prepare("UPDATE morning_normalization_daily SET stop_reason='usage_expansion_not_verified' WHERE day=? AND stop_reason IS NOT 'abnormal_chunk'").bind(day).run();
    return {skipped:true,reason:'usage_expansion_not_verified'};
  }
  const progress=await readMorningNormalization(env,day);
  if(progress?.status==='idle'||(progress?.status==='paused'&&progress.reason==='daily_batch_limit')) {
    const f=progress.freshness;
    const currentComplete=f.startPoints===f.normalized && f.snapshots===f.normalized;
    const allowSpare=progress.status==='idle' && f.pending<=f.sourceGaps;
    if(currentComplete && !allowSpare) return {skipped:true,reason:'normalization_and_promotions_idle',progress};
    return runMorningPromotions(env,at.getTime(),{...options.promotionOptions,allowSpare,currentComplete});
  }
  return runDailyLiveNormalization(env,at.getTime(),{continuation:true,...options.normalizationOptions});
}

export async function runDailyOfficialIncremental(env, scheduledTime, runBatch = runHistoricalBackfillBatch) {
  const jobs = await ensureDailyOfficialHistoryJobs(env, scheduledTime);
  if (!Number.isInteger(jobs.lookbackDays) || jobs.lookbackDays < 1 || jobs.lookbackDays > 14) {
    throw new Error('automatic official history lookback is outside the bounded daily range');
  }
  const recent = jobs.jobs || [];
  const continuations = jobs.continuationJobs || [];
  const oldestRecentDate = recent.at(-1)?.start_date;
  if (continuations.length > 1 || continuations.some(job =>
    job.start_date !== job.end_date || job.end_date >= oldestRecentDate || job.status !== 'running')) {
    throw new Error('automatic official history continuation is outside the bounded daily scope');
  }
  // Protect the newest date and, when there is a continuation, the last date
  // still in the current window. Older dates rotate by last attempt. All use
  // the existing shared budget; no additional batch is triggered.
  const orderedJobs = continuations.length
    ? [...recent.slice(0, 1), ...continuations, ...recent.slice(1).reverse()]
    : recent;
  const processedJobIds = [];
  let batchCount = 0;
  let sourceGaps = 0;
  let sportConflicts = 0;
  let remaining = DAILY_OFFICIAL_BATCH_RUNS;
  let finalStatus = 'idle';
  const failures = [];
  const active = new Set(
    orderedJobs.filter((job) => job.status === 'running').map((job) => job.id)
  );

  while (remaining > 0 && active.size > 0) {
    let attempted = false;
    for (const job of orderedJobs) {
      if (remaining <= 0) break;
      if (!active.has(job.id)) continue;
      attempted = true;
      processedJobIds.push(job.id);
      try {
        const batch = await runBatch(env, job.id);
        batchCount += 1;
        remaining -= 1;
        finalStatus = batch?.status || 'unknown';
        for (const result of batch?.results || []) {
          if (result?.sourceGap) sourceGaps += 1;
          if (result?.sourceGap?.gap?.code === 'sport_declaration_conflict') sportConflicts += 1;
        }
        if (!batch || batch.done || batch.status !== 'running') active.delete(job.id);
      } catch (error) {
        batchCount += 1;
        remaining -= 1;
        active.delete(job.id);
        failures.push(error);
      }
    }
    if (!attempted) break;
  }
  if (failures.length) {
    throw morningStageError(`${failures.length} bounded official daily batch(es) failed`, {
      failureCounts: morningFailureCounts(failures.map(morningFailureReason))
    });
  }
  return {
    lookbackDays: jobs.lookbackDays,
    jobIds: recent.map((job) => job.id),
    continuationJobIds: continuations.map(job => job.id),
    processedJobIds,
    batchCount,
    maxBatches: DAILY_OFFICIAL_BATCH_RUNS,
    sourceGaps,
    sportConflicts,
    finalStatus
  };
}

async function runDailyXlabsIncremental(env, scheduledTime) {
  const recent = await ensureRecentDailyXlabsJobs(env, scheduledTime, 3);
  const continuations = recent.continuationJobs || [];
  const jobs = [...continuations, ...(recent.jobs || [])];
  if (recent.lookbackDays !== 3 || continuations.length > 1 || jobs.some((job) => job.scope !== 'daily_v85_v86')) {
    throw new Error('automatic X-Labs work must use the bounded daily_v85_v86 scope');
  }
  let batchCount = 0;
  let finalStatus = 'idle';
  const processedJobIds = [];
  const failures = [];
  let remaining = DAILY_XLABS_BATCH_RUNS;

  const now = new Date(scheduledTime || Date.now()).toISOString();
  for (const job of jobs) {
    if (remaining <= 0) break;
    if (job.status !== 'running' || (job.retry_after && job.retry_after > now)) continue;
    try {
      const batch = await runXlabsBackfillBatch(env, job.id, {
        now: scheduledTime || Date.now(),
        allowPrerequisiteExpiry: !continuations.some(item => item.id === job.id)
      });
      batchCount += 1;
      remaining -= 1;
      finalStatus = batch?.status || 'unknown';
      processedJobIds.push(job.id);
    } catch (error) {
      batchCount += 1;
      remaining -= 1;
      failures.push(error);
    }
  }
  if (failures.length) {
    throw new Error(`${failures.length} bounded X-Labs daily batch(es) failed`);
  }

  return {
    lookbackDays: recent.lookbackDays,
    jobIds: (recent.jobs || []).map((job) => job.id),
    continuationJobIds: continuations.map(job => job.id),
    processedJobIds,
    batchCount,
    maxBatches: DAILY_XLABS_BATCH_RUNS,
    finalStatus
  };
}

export async function handleScheduled(controller, env, options = {}) {
  if (controller.cron === NORMALIZATION_CONTINUATION_CRON) return runMorningNormalizationContinuation(controller,env,options);
  const recovery = controller.cron === MORNING_RECOVERY_CRON;
  if (controller.cron !== LIVE_MORNING_CRON && !recovery) {
    return { skipped:true, reason:'unsupported_cron', cron:controller.cron };
  }

  const scheduledAt = new Date(controller.scheduledTime || Date.now()).toISOString();
  const day = scheduledAt.slice(0, 10);
  const id = `cron_${day.replaceAll('-', '')}`;
  const clock = typeof options.clock === 'function' ? options.clock : Date.now;
  const wallStartMs = clock();
  const startedAt = new Date().toISOString();
  let activeStage = null;
  let saved = await env.DB.prepare(`
    SELECT id, started_at, status, metadata_json
    FROM import_runs WHERE id = ? AND source_type = 'scheduled_orchestrator'
    LIMIT 1
  `).bind(id).first();

  // The second cron must never launch a new run or replay completed work.
  if (recovery && !saved) return { skipped:true, reason:'no_morning_checkpoint' };
  if (!recovery && saved) return { skipped:true, reason:'morning_already_started' };

  if (!saved) {
    await env.DB.prepare(`
      INSERT OR IGNORE INTO import_runs
        (id, source_type, started_at, status, error_count, metadata_json)
      VALUES (?, 'scheduled_orchestrator', ?, 'running', 0, ?)
    `).bind(id, startedAt, JSON.stringify({
      cron:LIVE_MORNING_CRON, scheduledAt, checkpointAt:startedAt, parts:[]
    })).run();
    saved = await env.DB.prepare(`
      SELECT id, started_at, status, metadata_json
      FROM import_runs WHERE id = ? AND source_type = 'scheduled_orchestrator'
      LIMIT 1
    `).bind(id).first();
  }
  if (!saved) throw new Error('morning checkpoint could not be created');

  let stored = {};
  try { stored = JSON.parse(saved.metadata_json || '{}'); } catch {}
  const parts = Array.isArray(stored.parts) ? stored.parts : [];
  const essential = ['live_capture_morning','live_normalize_morning',
    'official_daily_incremental','post_race_settlement',
    'manual_system_settlement','xlabs_daily_incremental'];
  // A bounded live-normalization invocation may return successfully while its
  // current game still has unmapped entries. Such progress must NOT suppress
  // the 05:45 UTC continuation merely because the stage did not throw.
  const normalizationStillPending = part => part.name === 'live_normalize_morning' && (
    part.result?.finalStatus === 'running_source'
    || part.result?.pausedByBudget === true
    || (
      Number.isInteger(part.result?.runCount)
      && Number.isInteger(part.result?.maxRuns)
      && part.result.runCount >= part.result.maxRuns
      && part.result.finalStatus !== 'idle'
    )
  );
  const completed = new Set(parts.filter(part => part.ok === true && !part.skipped
    && !normalizationStillPending(part)).map(part => part.name));
  if (recovery && essential.every(name => completed.has(name))) {
    return { skipped:true, reason:'morning_essentials_complete' };
  }
  // Cloudflare may redeliver a Cron trigger; never execute recovery work twice.
  if (recovery && stored.recoveryAttempted) {
    return { skipped:true, reason:'recovery_already_attempted' };
  }
  if (recovery) {
    const lastProgress = Date.parse(stored.checkpointAt || saved.started_at);
    const primaryStartedAt = Date.parse(saved.started_at);
    if ((Number.isFinite(primaryStartedAt) && Date.now() - primaryStartedAt < RECOVERY_MIN_PRIMARY_AGE_MS)
        || (Number.isFinite(lastProgress) && Date.now() - lastProgress < RECOVERY_INACTIVE_MS)) {
      return { skipped:true, reason:'morning_still_active' };
    }
  }

  const safety = createRunSafetyState(MORNING_RUN_BUDGET);
  for (const part of parts) applyRunSafetyResult(safety, part.name, part);
  let automationStopReason = null;
  let usagePressure = stored.usagePressure || null;

  async function checkpoint(final = false) {
    const failures = parts.filter(part => part.ok === false);
    const missingEssentials = essential.filter(name => !parts.some(
      part => part.name === name && part.ok === true && !part.skipped
    ));
    const deferredByWindow = parts.some(part => essential.includes(part.name)
      && part.reason === 'morning_time_window');
    const terminalRecoveryGap = final && recovery && deferredByWindow && missingEssentials.length > 0;
    const finalState = !final ? 'running'
      : failures.length || terminalRecoveryGap ? 'failed'
        : deferredByWindow && missingEssentials.length ? 'running' : 'success';
    const metadata = {
      ...stored, cron:LIVE_MORNING_CRON, scheduledAt:stored.scheduledAt || scheduledAt,
      checkpointAt:new Date().toISOString(), activeStage,
      recoveryAttempted:recovery || Boolean(stored.recoveryAttempted),
      safety, usagePressure, parts
    };
    await env.DB.prepare(`
      UPDATE import_runs
      SET status = ?, finished_at = ?, error_count = ?, error_json = ?, metadata_json = ?
      WHERE id = ? AND source_type = 'scheduled_orchestrator'
    `).bind(
      finalState,
      final && finalState !== 'running' ? new Date().toISOString() : null,
      failures.length + (terminalRecoveryGap ? missingEssentials.length : 0),
      failures.length || terminalRecoveryGap
        ? JSON.stringify([
          ...failures.map(({ name, error }) => ({ name, error })),
          ...(terminalRecoveryGap ? missingEssentials.map(name => ({
            name, error:'morning_window_exhausted_before_essential_stage'
          })) : [])
        ]) : null,
      JSON.stringify(metadata), id
    ).run();
    stored = metadata;
  }

  // Mark the recovery attempt before running any stage. A duplicate Cron
  // delivery must remain a read-only skip, including after an interrupted retry.
  if (recovery) await checkpoint();

  // The checkpoint exists before external analytics, so a timeout cannot
  // erase evidence that the scheduled Worker actually started.
  // Recovery does not need another account-wide Cloudflare analytics request:
  // all recovery stages are essential and have their own run-local budgets.
  // In particular, delayed analytics must not starve X-Labs a second time.
  let pressure = { level:'unknown', telemetryAvailable:false,
    allowSupporting:false, reason:'recovery_essential_only' };
  if (!recovery) {
    const usage = await getCloudflareUsage(env, {
      now:new Date(controller.scheduledTime || Date.now()), includeDailyUsage:true,
      includeWorkersUsage:true, includeR2DailyUsage:true, includeQueryInsights:false
    }).catch(() => ({ available:false, reason:'usage_unavailable' }));
    pressure = evaluateWorkloadPressure(usage, controller.scheduledTime || Date.now());
    usagePressure = { level:pressure.level, reason:pressure.reason || null,
      telemetryAvailable:pressure.telemetryAvailable, allowExpansion:pressure.allowExpansion===true, day };
  }

  async function record(part) {
    const existingIndex = parts.findIndex(value => value.name === part.name);
    if (existingIndex >= 0) parts[existingIndex] = morningPartWithPreviousAttempt(part, parts[existingIndex]);
    else parts.push(part);
    applyRunSafetyResult(safety, part.name, part);
    await checkpoint();
  }

  async function automationAllowed(name) {
    if (automationStopReason) {
      await record(skippedScheduledPart(name, automationStopReason));
      return false;
    }
    try {
      const control = await getAutomationControl(env);
      if (control.enabled) return true;
      automationStopReason = 'automatic_workflows_paused';
    } catch (error) {
      console.error('automatic workflow control unavailable', error);
      automationStopReason = 'automation_control_unavailable';
    }
    await record(skippedScheduledPart(name, automationStopReason));
    return false;
  }

  async function runStage(name, action) {
    if (completed.has(name)) return;
    if (recovery && !essential.includes(name)) {
      if (!parts.some(part => part.name === name)) {
        await record(skippedScheduledPart(name, 'recovery_essential_only'));
      }
      return;
    }
    if (!(await automationAllowed(name))) return;
    const decision = morningStageDecision(name, safety, pressure);
    if (!decision.run) {
      await record(skippedScheduledPart(name, decision.reason));
      return;
    }
    // Never start another heavy operation at the end of the run window. The
    // existing 05:45 UTC recovery Cron resumes essentials not marked complete.
    // Supporting stages can wait for the next daily pass.
    if (clock() - wallStartMs >= MORNING_CRON_WORK_WINDOW_MS) {
      await record(skippedScheduledPart(name, 'morning_time_window'));
      return;
    }
    const stageAction = options.stageActions?.[name] || action;
    activeStage = name;
    await checkpoint(); // Durable evidence of the exact stage if runtime terminates.
    const outcome = await runScheduledPart(name, env, observedEnv => stageAction({...observedEnv,SCHEDULED_PROVIDER_GUARD:true}));
    activeStage = null;
    await record(outcome);
  }

  const recentPromotionCutoff = new Date(Number(controller.scheduledTime || Date.now()) - 3 * 86_400_000).toISOString();
  if (recovery) {
    // The primary run may have timed out in expensive live normalization.
    // Resume yesterday's official results and X-Labs first; do not repeat
    // the expensive normalizer ahead of downstream collection.
    await runStage('official_daily_incremental', observedEnv => runDailyOfficialIncremental(observedEnv, controller.scheduledTime));
    await runStage('post_race_settlement', observedEnv => runPostRaceSettlementBatch(observedEnv));
    await runStage('manual_system_settlement', observedEnv => settleNextTravdataManualSystems(observedEnv));
    await runStage('xlabs_daily_incremental', observedEnv => runDailyXlabsIncremental(observedEnv, controller.scheduledTime));
    const failedCapture = parts.find(part => part.name === 'live_capture_morning' && part.ok === false);
    await runStage('live_capture_morning', observedEnv => captureUpcomingOfficialGames(observedEnv, controller.scheduledTime, {
      includeToday:true, daysAhead: 6, retryPlan:failedCapture?.captureRetryPlan,
      onCapture:(gameId,captured)=>recordMorningCapture(observedEnv,day,gameId,captured)
    }));
    await runStage('live_normalize_morning', observedEnv => runLiveNormalizationMorning(observedEnv, controller.scheduledTime || Date.now()));
  } else {
    await runStage('live_capture_morning', observedEnv => captureUpcomingOfficialGames(observedEnv, controller.scheduledTime, {
      includeToday:true, daysAhead: 6, onCapture:(gameId,captured)=>recordMorningCapture(observedEnv,day,gameId,captured)
    }));
    await runStage('live_normalize_morning', observedEnv => runLiveNormalizationMorning(observedEnv, controller.scheduledTime || Date.now()));
    await runStage('official_daily_incremental', observedEnv => runDailyOfficialIncremental(observedEnv, controller.scheduledTime));
    await runStage('post_race_settlement', observedEnv => runPostRaceSettlementBatch(observedEnv));
    await runStage('manual_system_settlement', observedEnv => settleNextTravdataManualSystems(observedEnv));
    await runStage('xlabs_daily_incremental', observedEnv => runDailyXlabsIncremental(observedEnv, controller.scheduledTime));
  }
  await runStage('recent_start_points_promotion', observedEnv => syncOnePendingHorseStartPointSource(observedEnv, {
    minFetchedAt: recentPromotionCutoff
  }));
  await runStage('recent_official_snapshot_promotion', async observedEnv => {
    const page=await runMorningPromotions(observedEnv,controller.scheduledTime,{primarySnapshot:true});
    if(page.reason==='promotion_page_failed'||page.reason==='abnormal_chunk') throw new Error(page.reason);
    return {pages:page.pages,reason:page.reason,skipped:page.skipped};
  });

  await checkpoint(true);
  return { skipped:false, recovery, parts, safety, usagePressure:pressure.level };
}

export default {
  async fetch(request, env) {
    try {
      return await handleFetch(request, env);
    } catch (error) {
      console.error(error);
      return json({ error: 'request_failed', message: error.message }, 400);
    }
  },
  async scheduled(controller, env, ctx) {
    const scheduled = handleScheduled(controller, env);
    if (ctx?.waitUntil) ctx.waitUntil(scheduled);
    return scheduled;
  }
};
