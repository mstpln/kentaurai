import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { stableId } from '../src/ids.js';
import { V75_BACKFILL_VERSION } from '../src/import/v75-backfill.js';
import { resolveV75WorkflowInputs } from './v75-recovery-workflow-config.mjs';

export const V75_DIAGNOSTIC_VERSION = 'v75-recovery-diagnostic-v1';
export const V75_DIAGNOSTIC_MAX_FAMILY_ROWS = 2000;
export const V75_DIAGNOSTIC_MAX_RESPONSE_BYTES = 32 * 1024;
export const V75_DIAGNOSTIC_MAX_ROWS_READ = 100_000;
const TIMEOUT_MS = 25_000;
const COUNT_LIMIT = V75_DIAGNOSTIC_MAX_FAMILY_ROWS + 1;
const FAMILIES = [
  ['horse_profile', 'horse_profile_snapshots', 'horse_profile_count'],
  ['horse_stat', 'horse_stat_snapshots', 'horse_stat_count'],
  ['horse_record', 'horse_record_snapshots', 'horse_record_count'],
  ['person_stat', 'person_stat_snapshots', 'person_stat_count']
];
const ERROR_CATEGORIES = new Set([
  'unavailable', 'none_recorded', 'snapshot_identity_conflict', 'snapshot_observation_conflict',
  'snapshot_count_horse_profile', 'snapshot_count_horse_stat', 'snapshot_count_horse_record',
  'snapshot_count_person_stat', 'snapshot_count_unknown', 'snapshot_write_unverified',
  'parser_invalid_fact', 'raw_unavailable', 'source_not_normalized', 'db_constraint',
  'db_busy', 'db_timeout', 'db_quota', 'db_other', 'unknown'
]);
const JOB_STATUSES = new Set(['running', 'completed', 'failed', 'unknown']);
const PHASES = new Set(['calendar', 'game', 'normalize', 'start_points', 'snapshots',
  'finalize', 'settle', 'xlabs', 'advance', 'unknown']);
const SOURCE_STATES = new Set(['no_job', 'no_current_source', 'missing_record',
  'unexpected_source_type', 'not_normalized', 'raw_key_missing', 'normalized_capture']);
const SYNC_STATUSES = new Set(['unavailable', 'missing', 'complete', 'failed', 'unknown']);
const FAILURE_CODES = new Set(['configuration_invalid', 'query_not_readonly', 'request_budget_exhausted',
  'transport_unavailable', 'http_rejected', 'response_too_large', 'response_invalid', 'query_failed',
  'write_detected', 'read_budget_exceeded', 'diagnostic_shape_invalid']);

function fail(code) { return new Error('v75_recovery_diagnostic_' + code); }

// These expressions are constructed exclusively from the fixed identifiers
// below. Private error strings are classified inside D1 and are never selected.
function reportedErrorSql(expression, exists) {
  const error = `lower(substr(COALESCE(${expression},''),1,1000))`;
  const has = value => `instr(${error},'${value}')>0`;
  return `CASE WHEN ${exists} IS NULL THEN 'unavailable'
    WHEN trim(${error})='' THEN 'none_recorded'
    WHEN ${has('official snapshot write was ignored or conflicted')} THEN 'snapshot_identity_conflict'
    WHEN ${has('official observation write was ignored or conflicted')} THEN 'snapshot_observation_conflict'
    ${FAMILIES.map(([family]) => `WHEN ${has('official snapshot source representation count mismatch: ' + family)} THEN 'snapshot_count_${family}'`).join('\n    ')}
    WHEN ${has('official snapshot source representation count mismatch')} THEN 'snapshot_count_unknown'
    WHEN ${has('insert outcome is unknown')} THEN 'snapshot_write_unverified'
    WHEN ${has('not a normalized official raw capture')} THEN 'source_not_normalized'
    WHEN ${has('captured raw object was not found')} OR ${has('raw object is missing')} THEN 'raw_unavailable'
    WHEN ${has('must be an integer')} OR ${has('must be a four-digit year')}
      OR ${has('must be an object')} OR ${has('must be an array')}
      OR ${has('official source contains conflicting')} OR ${has('not valid json')}
      OR ${has('snapshot source count is invalid')} OR ${has('snapshot verification columns are invalid')}
      THEN 'parser_invalid_fact'
    WHEN ${has('constraint')} THEN 'db_constraint'
    WHEN ${has('sqlite_busy')} OR ${has('database is locked')} OR ${has('database is busy')}
      OR ${has('overloaded')} THEN 'db_busy'
    WHEN ${has('timeout')} OR ${has('timed out')} OR ${has('time limit')} THEN 'db_timeout'
    WHEN ${has('too many api requests')} OR ${has('subrequest')} OR ${has('quota')}
      OR ${has('daily row read limit')} OR ${has('daily row write limit')}
      OR ${has('database or disk is full')} OR ${has('maximum database size')}
      OR ${has('too many requests')} THEN 'db_quota'
    WHEN ${has('d1_error')} OR ${has('d1 error')} OR ${has('database unavailable')}
      THEN 'db_other'
    ELSE 'unknown' END`;
}

// Each family is limited before any cross-source snapshot lookup. The primary
// key on observations begins with source_record_id and snapshot_family.
// No provider payload, source identity, or private error crosses this SELECT.
export const V75_RECOVERY_DIAGNOSTIC_SQL = `WITH scoped_job AS (
  SELECT id,status,phase,game_source_record_id,last_error,next_check_at,
    consecutive_errors,processed_dates,processed_rounds,normalize_cursor
  FROM v75_backfill_jobs WHERE id=? AND start_date=? AND end_date=? LIMIT 1
),
${FAMILIES.map(([family, table]) => `${family}_direct AS (
  SELECT id FROM ${table} INDEXED BY idx_${table}_source_record
  WHERE source_record_id=(SELECT game_source_record_id FROM scoped_job) LIMIT ${COUNT_LIMIT}
), ${family}_observations AS (
  SELECT snapshot_id,source_record_id FROM official_snapshot_observations
  WHERE source_record_id=(SELECT game_source_record_id FROM scoped_job)
    AND snapshot_family='${family}' LIMIT ${COUNT_LIMIT}
)`).join(',\n')}
SELECT CASE WHEN j.id IS NULL THEN 0 ELSE 1 END AS job_found,
  CASE WHEN j.id IS NULL THEN NULL WHEN j.status IN ('running','completed','failed') THEN j.status ELSE 'unknown' END AS job_status,
  CASE WHEN j.id IS NULL THEN NULL WHEN j.phase IN ('calendar','game','normalize','start_points','snapshots','finalize','settle','xlabs','advance')
    THEN j.phase ELSE 'unknown' END AS phase,
  CASE WHEN strftime('%Y-%m-%dT%H:%M:%fZ',j.next_check_at)=j.next_check_at THEN j.next_check_at ELSE NULL END AS next_check_at,
  j.consecutive_errors,j.processed_dates,j.processed_rounds,j.normalize_cursor,
  ${reportedErrorSql('j.last_error', 'j.id')} AS job_reported_error,
  CASE WHEN sr.id IS NULL THEN 0 ELSE 1 END AS source_found,
  CASE WHEN j.id IS NULL THEN 'no_job'
    WHEN j.game_source_record_id IS NULL THEN 'no_current_source'
    WHEN sr.id IS NULL THEN 'missing_record'
    WHEN sr.source_type<>'official_provider' THEN 'unexpected_source_type'
    WHEN sr.quality_status<>'normalized_verified_subset' THEN 'not_normalized'
    WHEN sr.raw_object_key IS NULL OR trim(sr.raw_object_key)='' THEN 'raw_key_missing'
    ELSE 'normalized_capture' END AS source_state,
  CASE WHEN s.source_record_id IS NULL THEN 0 ELSE 1 END AS sync_found,
  CASE WHEN sr.id IS NULL THEN 'unavailable' WHEN s.source_record_id IS NULL THEN 'missing'
    WHEN s.status IN ('complete','failed') THEN s.status ELSE 'unknown' END AS sync_status,
  ${reportedErrorSql('s.error_message', 's.source_record_id')} AS snapshot_reported_error,
  s.skipped_unmapped_count,
  ${FAMILIES.map(([family, table, column]) => `s.${column} AS ${family}_recorded,
  CASE WHEN sr.id IS NULL THEN NULL ELSE (SELECT COUNT(*) FROM ${family}_direct) END AS ${family}_direct,
  CASE WHEN sr.id IS NULL THEN NULL ELSE (SELECT COUNT(*) FROM ${family}_observations) END AS ${family}_observations,
  CASE WHEN sr.id IS NULL THEN NULL ELSE (SELECT COUNT(*) FROM ${family}_observations o
    WHERE NOT EXISTS (SELECT 1 FROM ${table} owned WHERE owned.id=o.snapshot_id
      AND owned.source_record_id=o.source_record_id)) END AS ${family}_borrowed`).join(',\n  ')}
FROM (SELECT 1) singleton LEFT JOIN scoped_job j ON 1=1
LEFT JOIN source_records sr ON sr.id=j.game_source_record_id
LEFT JOIN official_snapshot_source_sync s ON s.source_record_id=j.game_source_record_id`;

const COLUMNS = ['job_found', 'job_status', 'phase', 'next_check_at', 'consecutive_errors',
  'processed_dates', 'processed_rounds', 'normalize_cursor', 'job_reported_error', 'source_found',
  'source_state', 'sync_found', 'sync_status', 'snapshot_reported_error', 'skipped_unmapped_count',
  ...FAMILIES.flatMap(([family]) => ['recorded', 'direct', 'observations', 'borrowed'].map(kind => family + '_' + kind))];

function integer(value, max = 1_000_000, nullable = false) {
  if (nullable && value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw fail('diagnostic_shape_invalid');
  return value;
}
function enumeration(value, values, nullable = false) {
  if (nullable && value === null) return null;
  if (!values.has(value)) throw fail('diagnostic_shape_invalid');
  return value;
}
function timestamp(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw fail('diagnostic_shape_invalid');
  return value;
}

export function sanitizeV75RecoveryDiagnostic(row, range, cost) {
  if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== COLUMNS.length
    || COLUMNS.some(key => !Object.hasOwn(row, key))) throw fail('diagnostic_shape_invalid');
  const jobFound = integer(row.job_found, 1) === 1;
  const sourceFound = integer(row.source_found, 1) === 1;
  const syncFound = integer(row.sync_found, 1) === 1;
  const families = {};
  for (const [family] of FAMILIES) {
    const recorded = integer(row[family + '_recorded'], 1_000_000, true);
    const direct = integer(row[family + '_direct'], COUNT_LIMIT, true);
    const observations = integer(row[family + '_observations'], COUNT_LIMIT, true);
    const borrowed = integer(row[family + '_borrowed'], COUNT_LIMIT, true);
    if ((!sourceFound && [direct, observations, borrowed].some(value => value !== null))
      || (sourceFound && [direct, observations, borrowed].some(value => value === null))
      || (!syncFound && recorded !== null) || (syncFound && recorded === null)
      || (borrowed !== null && borrowed > observations)) throw fail('diagnostic_shape_invalid');
    const capped = sourceFound ? direct === COUNT_LIMIT || observations === COUNT_LIMIT : null;
    const represented = sourceFound && !capped ? direct + borrowed : null;
    families[family] = {
      recordedAtLastAttempt: recorded,
      directSnapshots: direct === COUNT_LIMIT ? null : direct,
      observations: observations === COUNT_LIMIT ? null : observations,
      borrowedSnapshots: observations === COUNT_LIMIT ? null : borrowed,
      representedSnapshots: represented, countsCapped: capped,
      recordedCountComparison: recorded === null || represented === null ? 'unknown'
        : recorded === represented ? 'match' : 'different'
    };
  }
  const jobStatus = enumeration(row.job_status, JOB_STATUSES, true);
  const phase = enumeration(row.phase, PHASES, true);
  const counters = {
    processedDates: integer(row.processed_dates, 366, true),
    processedRounds: integer(row.processed_rounds, 500, true),
    consecutiveErrors: integer(row.consecutive_errors, 1_000_000, true),
    normalizeCursor: integer(row.normalize_cursor, 1_000_000, true)
  };
  if ((!jobFound && (jobStatus !== null || phase !== null || Object.values(counters).some(value => value !== null)))
    || (jobFound && (jobStatus === null || phase === null || Object.values(counters).some(value => value === null)))
    || (sourceFound && !jobFound) || (syncFound && !sourceFound)) throw fail('diagnostic_shape_invalid');
  return {
    version: V75_DIAGNOSTIC_VERSION, readOnly: true, rawFactsReturned: false, privateIdsReturned: false,
    startDate: range.startDate, endDate: range.endDate, jobFound, jobStatus, phase,
    nextCheckAt: timestamp(row.next_check_at), counters,
    jobReportedError: enumeration(row.job_reported_error, ERROR_CATEGORIES),
    sourceFound, sourceState: enumeration(row.source_state, SOURCE_STATES),
    snapshotSyncFound: syncFound, snapshotSyncStatus: enumeration(row.sync_status, SYNC_STATUSES),
    snapshotReportedError: enumeration(row.snapshot_reported_error, ERROR_CATEGORIES),
    skippedUnmappedAtLastAttempt: integer(row.skipped_unmapped_count, 1_000_000, true),
    snapshotFamilies: families,
    cost: { requests: integer(cost.requests, 1), rowsRead: integer(cost.rowsRead, V75_DIAGNOSTIC_MAX_ROWS_READ), rowsWritten: 0 }
  };
}

async function cancelBody(response) {
  try { await response.body?.cancel(); } catch { /* No response details are exposed. */ }
}

async function boundedJson(response) {
  const mediaType = String(response.headers?.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    await cancelBody(response);
    throw fail('response_invalid');
  }
  const declared = response.headers?.get('content-length');
  if (declared != null && (!/^\d+$/.test(declared) || Number(declared) > V75_DIAGNOSTIC_MAX_RESPONSE_BYTES)) {
    await cancelBody(response);
    throw fail('response_too_large');
  }
  if (!response.body?.getReader) throw fail('response_invalid');
  const reader = response.body.getReader(), chunks = [];
  let bytes = 0, finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { finished = true; break; }
      bytes += value.byteLength;
      if (bytes > V75_DIAGNOSTIC_MAX_RESPONSE_BYTES) {
        throw fail('response_too_large');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error?.message === 'v75_recovery_diagnostic_response_too_large') throw error;
    throw fail('transport_unavailable');
  } finally {
    if (!finished) { try { await reader.cancel(); } catch { /* Best effort cancellation. */ } }
    try { reader.releaseLock(); } catch { /* Preserve the fixed diagnostic result. */ }
  }
  try {
    const joined = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(joined));
  } catch { throw fail('response_invalid'); }
}

export function createV75RecoveryDiagnosticClient(env, { fetchImpl = fetch, now = new Date() } = {}) {
  const token = env.CLOUDFLARE_API_TOKEN, account = env.CLOUDFLARE_ACCOUNT_ID, database = env.D1_DATABASE_ID;
  if (typeof token !== 'string' || !token || token.length > 4096 || /[\r\n]/.test(token)
    || typeof account !== 'string' || account.length !== 32 || !/^[a-f0-9]{32}$/i.test(account)
    || typeof database !== 'string' || database.length !== 36
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(database)) {
    throw fail('configuration_invalid');
  }
  let range;
  try { range = resolveV75WorkflowInputs({ startDate: env.V75_START_DATE, endDate: env.V75_END_DATE, now }); }
  catch { throw fail('configuration_invalid'); }
  const sql = V75_RECOVERY_DIAGNOSTIC_SQL;
  const codeOnly = sql.replace(/'(?:''|[^'])*'/g, "''");
  if (!/^WITH\b/.test(codeOnly) || /\b(?:INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM)\b/i.test(codeOnly)
    || codeOnly.includes(';')) throw fail('query_not_readonly');
  const params = [stableId('backfill', V75_BACKFILL_VERSION, range.startDate, range.endDate), range.startDate, range.endDate];
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  let requests = 0;
  return {
    async read() {
      if (requests !== 0) throw fail('request_budget_exhausted');
      requests++;
      let response;
      try {
        response = await fetchImpl(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          body: JSON.stringify({ sql, params }) });
      } catch { throw fail('transport_unavailable'); }
      if (response.status !== 200) { await cancelBody(response); throw fail('http_rejected'); }
      const body = await boundedJson(response);
      if (body?.success !== true || !Array.isArray(body.result) || body.result.length !== 1
        || body.result[0]?.success !== true) throw fail('query_failed');
      const entry = body.result[0];
      if (!Number.isSafeInteger(entry.meta?.rows_written) || entry.meta.rows_written !== 0
        || entry.meta.changed_db === true || (entry.meta.changes != null && entry.meta.changes !== 0)) throw fail('write_detected');
      if (!Number.isSafeInteger(entry.meta?.rows_read) || entry.meta.rows_read < 0
        || entry.meta.rows_read > V75_DIAGNOSTIC_MAX_ROWS_READ) throw fail('read_budget_exceeded');
      if (!Array.isArray(entry.results) || entry.results.length !== 1) throw fail('diagnostic_shape_invalid');
      return sanitizeV75RecoveryDiagnostic(entry.results[0], range, { requests, rowsRead: entry.meta.rows_read });
    }
  };
}

export async function diagnoseV75Recovery(env, options = {}) {
  return createV75RecoveryDiagnosticClient(env, options).read();
}

export function formatV75RecoveryDiagnostic(report) {
  const show = value => value === null ? 'Unknown' : String(value);
  const lines = ['## V75 recovery diagnostic', '',
    `Range: **${report.startDate} to ${report.endDate}**. This request is read-only.`, '',
    `Job found: **${report.jobFound}**. Status: **${show(report.jobStatus)}**. Phase: **${show(report.phase)}**.`,
    `Reported job error category: **${report.jobReportedError}**.`,
    `Current source state: **${report.sourceState}**. Snapshot sync: **${report.snapshotSyncStatus}**.`,
    `Reported snapshot error category: **${report.snapshotReportedError}**.`,
    `Next check: **${show(report.nextCheckAt)}**. Consecutive recorded errors: **${show(report.counters.consecutiveErrors)}**.`, '',
    '| Snapshot family | Recorded at last attempt | Represented in database | Count comparison | Count capped |',
    '| --- | ---: | ---: | --- | --- |'];
  for (const [family] of FAMILIES) {
    const value = report.snapshotFamilies[family];
    lines.push(`| ${family} | ${show(value.recordedAtLastAttempt)} | ${show(value.representedSnapshots)} | ${value.recordedCountComparison} | ${show(value.countsCapped)} |`);
  }
  lines.push('', 'Failed-attempt counters can be partial. These are snapshot integrity diagnostics, not expected total facts or missing/recovered race counts.',
    'Error categories describe saved error text; they do not independently prove a runtime-limit cause. Missing records and capped counts remain unknown.',
    `D1 requests: ${report.cost.requests}; rows read: ${report.cost.rowsRead}; rows written: 0. No raw objects or provider APIs were read.`);
  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await diagnoseV75Recovery(process.env);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatV75RecoveryDiagnostic(report));
    console.log(JSON.stringify(report));
  } catch (error) {
    const candidate = String(error?.message || '').replace(/^v75_recovery_diagnostic_/, '');
    const code = FAILURE_CODES.has(candidate) ? candidate : 'unavailable';
    console.error(JSON.stringify({ version: V75_DIAGNOSTIC_VERSION, readOnly: true, error: code }));
    process.exitCode = 1;
  }
}
