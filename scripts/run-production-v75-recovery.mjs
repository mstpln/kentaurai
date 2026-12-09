import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fetchPrivateRecoveryJson } from './private-recovery-http.mjs';

const BASE = '/v1/v75/backfill/';
const PHASES = new Set(['calendar', 'game', 'normalize', 'start_points', 'snapshots',
  'finalize', 'settle', 'xlabs', 'advance']);
const STATUSES = new Set(['running', 'waiting', 'busy', 'completed', 'failed']);
const METRICS = ['rounds', 'races', 'legLinks', 'entries', 'activeResults', 'closingMarket', 'payouts'];
const LABELS = ['V75 rounds', 'Races', 'Round-to-race links', 'Declared entries',
  'Active-entry results', 'Active-entry closing streck', 'Payout tiers'];
const XLABS_FIELDS = ['expectedEntries', 'expectedRaces', 'entriesWithMeasurements', 'racesWithMeasurements',
  'entriesWithoutMeasurementsInDb', 'racesWithoutMeasurementsInDb', 'verifiedUnavailableEntries',
  'verifiedUnavailableRaces', 'beforeEntriesWithMeasurements', 'beforeRacesWithMeasurements',
  'addedEntriesWithMeasurements', 'addedRacesWithMeasurements'];

function origin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('v75_recovery_configuration_invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/'
    || url.search || url.hash) throw new Error('v75_recovery_configuration_invalid');
  return url.origin;
}

function count(value, { nullable = false, signed = false } = {}) {
  if (nullable && value === null) return null;
  if (!Number.isSafeInteger(value) || (!signed && value < 0)) throw new Error('v75_recovery_response_invalid');
  return value;
}

function instant(value, nullable = true) {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) throw new Error('v75_recovery_response_invalid');
  return value;
}

function checkState(value, range, jobId = null) {
  if (!value || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(value.id)
    || (jobId && value.id !== jobId) || !STATUSES.has(value.status) || !PHASES.has(value.phase)
    || value.start_date !== range.startDate || value.end_date !== range.endDate) {
    throw new Error('v75_recovery_response_invalid');
  }
  count(value.processed_dates);
  count(value.processed_rounds);
  count(value.consecutive_errors);
  // Older progress responses have no snapshot cursor. New responses expose
  // only the numeric checkpoint, never the private per-family state JSON.
  if (Object.hasOwn(value, 'start_points_cursor')) count(value.start_points_cursor);
  if (Object.hasOwn(value, 'snapshot_cursor')) {
    count(value.snapshot_cursor);
    if (value.snapshot_cursor > 1_000_000) throw new Error('v75_recovery_response_invalid');
  }
  if (value.processed_dates > 366 || value.processed_rounds > 500) throw new Error('v75_recovery_response_invalid');
  instant(value.next_check_at ?? null);
  return value;
}

// Copy only the closed aggregate contract. Never print a server-supplied
// object, source ID, provider response, private failure text or job cursor.
export function sanitizeV75RecoveryReport(value) {
  if (!value || value.version !== 'v75-backfill-report-v1'
    || value.rawFactsReturned !== false || value.sourceIdsReturned !== false
    || typeof value.discoveryComplete !== 'boolean' || typeof value.baselineCoverageKnown !== 'boolean'
    || value.additionsExclusiveToJob !== false) throw new Error('v75_recovery_report_invalid');
  const report = {
    version: value.version, rawFactsReturned: false, sourceIdsReturned: false,
    discoveryComplete: value.discoveryComplete, baselineCoverageKnown: value.baselineCoverageKnown,
    additionsExclusiveToJob: false, baselineCount: count(value.baselineCount),
    processedCount: count(value.processedCount), processedWithoutBaseline: count(value.processedWithoutBaseline)
  };
  for (const section of ['expected', 'before', 'current', 'addedDuringRecovery', 'remaining']) {
    if (!value[section] || typeof value[section] !== 'object') throw new Error('v75_recovery_report_invalid');
    report[section] = Object.fromEntries(METRICS.map(key => [key,
      count(value[section][key], { nullable: true, signed: section === 'addedDuringRecovery' })]));
  }
  if (!value.xlabs || !value.baselineTimeRange) throw new Error('v75_recovery_report_invalid');
  report.xlabs = Object.fromEntries(XLABS_FIELDS.map(key => [key, count(value.xlabs[key], {
    nullable: true, signed: key.startsWith('added')
  })]));
  report.baselineTimeRange = { first: instant(value.baselineTimeRange.first), last: instant(value.baselineTimeRange.last) };
  return report;
}

const display = value => value === null ? 'Unknown' : String(value);
const missingBefore = (expected, before) => expected === null || before === null ? null : expected - before;

export function formatV75RecoverySummary({ state, report, outcome, startDate, endDate, nextCheckAt = null }) {
  const lines = [
    '## V75 historical recovery', '',
    'Date range: **' + startDate + ' to ' + endDate + '**.', '',
    'Outcome: **' + outcome + '**. Accepted dates: ' + state.processed_dates
      + '; processed rounds: ' + state.processed_rounds + '.', '',
    report.discoveryComplete
      ? 'Calendar discovery for the requested range is complete.'
      : '**Partial coverage:** the whole date range has not yet been verified. Counts below cover only inventoried rounds.',
    '', '| Data | Expected | Present before recovery | Missing before | Present now | Net added | Still missing |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |'
  ];
  METRICS.forEach((key, index) => lines.push('| ' + LABELS[index] + ' | '
    + [report.expected[key], report.before[key], missingBefore(report.expected[key], report.before[key]),
      report.current[key], report.addedDuringRecovery[key], report.remaining[key]].map(display).join(' | ') + ' |'));
  const x = report.xlabs;
  lines.push('| X-Labs: entries with measurements | ' + display(x.expectedEntries) + ' | '
    + display(x.beforeEntriesWithMeasurements) + ' | ' + display(missingBefore(x.expectedEntries, x.beforeEntriesWithMeasurements))
    + ' | ' + display(x.entriesWithMeasurements) + ' | '
    + display(x.addedEntriesWithMeasurements) + ' | ' + display(x.entriesWithoutMeasurementsInDb) + ' |');
  lines.push('| X-Labs: races with measurements | ' + display(x.expectedRaces) + ' | '
    + display(x.beforeRacesWithMeasurements) + ' | ' + display(missingBefore(x.expectedRaces, x.beforeRacesWithMeasurements))
    + ' | ' + display(x.racesWithMeasurements) + ' | '
    + display(x.addedRacesWithMeasurements) + ' | ' + display(x.racesWithoutMeasurementsInDb) + ' |');
  lines.push('', '“Present before recovery” is recorded immediately before each round is normalized. '
    + 'Net additions include any concurrent normal collection; they are not claimed as writes made exclusively by this job.',
    '', 'Payouts count the three official V75 tiers. An explicit tier jackpot is a known outcome. '
    + 'X-Labs gaps mean measurements are absent from the database, not that every horse or race has recoverable telemetry.',
    '', 'Unrecorded pre-race observations cannot be recreated from final results. Private source facts and credentials stay out of this summary.');
  if (!report.baselineCoverageKnown) lines.push('', '**Original missing counts are unknown for some earlier work.** '
    + 'The workflow does not manufacture a baseline after records have already been imported.');
  if (nextCheckAt) lines.push('', 'The importer requested no further work before **' + nextCheckAt + '**. '
    + 'Run the same date range again after that time.');
  return lines.join('\n') + '\n';
}

function safeFailure(error) {
  if (error?.message === 'recovery_private_api_http_429') return 'usage guard paused recovery';
  if (error?.message === 'recovery_private_api_authorization_failed') return 'temporary authorization was not established';
  if (error?.message === 'recovery_private_api_transport_unavailable') return 'request outcome uncertain; inspect the saved checkpoint before continuing';
  return 'recovery stopped; inspect its private status before continuing';
}

export async function runProductionV75Recovery({ workerUrl, token, deploymentSha, startDate, endDate,
  resumeFailed = false, maxSteps = 360, maxDurationMs = 10 * 60_000,
  fetchImpl = fetch, sleep, now = Date.now, emit = () => {}, summarize = () => {} } = {}) {
  const workerOrigin = origin(workerUrl);
  if (!/^[a-f0-9]{64}$/.test(token || '') || !/^[a-f0-9]{40}$/.test(deploymentSha || '')
    || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '')
    || typeof resumeFailed !== 'boolean' || !Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 360
    || !Number.isInteger(maxDurationMs) || maxDurationMs < 1 || maxDurationMs > 10 * 60_000) {
    throw new Error('v75_recovery_configuration_invalid');
  }
  const range = { startDate, endDate };
  const call = (path, method = 'GET', body = null) => fetchPrivateRecoveryJson({
    url: workerOrigin + BASE + path, token, method, body, timeoutMs: 60_000, fetchImpl,
    ...(sleep ? { sleep } : {})
  });
  // Two successful, exact-scope checks absorb ordinary edge propagation.
  // Only HTTP 401 is retried by the transport, before a handler can execute.
  for (let attempt = 0; attempt < 2; attempt++) {
    const auth = await call('auth-check');
    if (auth?.ok !== true || auth.scope !== 'v75_backfill' || auth.startDate !== startDate
      || auth.endDate !== endDate || auth.deploymentSha !== deploymentSha) {
      throw new Error('v75_recovery_authorization_scope_invalid');
    }
  }
  let state = null, jobId = null, steps = 0, madeProgress = false, failure = null;
  const started = now();
  // Never start a potentially 60-second POST at the end of the run window.
  // Reserve time for the response and for the read-only coverage report.
  const reserveMs = Math.min(75_000, Math.floor(maxDurationMs / 4));
  const stopStartingAt = maxDurationMs - reserveMs;
  try {
    state = checkState(await call('start', 'POST', {
      start_date: startDate, end_date: endDate, resume: resumeFailed
    }), range);
    jobId = state.id;
    while (state.status === 'running' && steps < maxSteps && now() - started < stopStartingAt) {
      if (state.next_check_at && Date.parse(state.next_check_at) > now()) break;
      const previous = [state.phase, state.next_date, state.next_game_index, state.normalize_cursor, state.start_points_cursor ?? 0, state.snapshot_cursor ?? 0,
        state.processed_dates, state.processed_rounds].join('|');
      state = checkState(await call('step', 'POST', { job_id: jobId }), range, jobId);
      steps++;
      const current = [state.phase, state.next_date, state.next_game_index, state.normalize_cursor, state.start_points_cursor ?? 0, state.snapshot_cursor ?? 0,
        state.processed_dates, state.processed_rounds].join('|');
      madeProgress ||= previous !== current;
      emit({ status: state.status, phase: state.phase, processedDates: state.processed_dates,
        processedRounds: state.processed_rounds, processedSnapshotFacts: state.snapshot_cursor ?? 0, steps });
    }
  } catch (error) {
    failure = safeFailure(error);
    // Read-only observation after an ambiguous POST is safe. Never replay it
    // or infer that a failed HTTP request means the Worker did no work.
    if (jobId) {
      try { state = checkState(await call('status?job_id=' + encodeURIComponent(jobId)), range, jobId); }
      catch { /* Keep the last accepted state, not the untrusted response. */ }
    }
  }
  if (!state || !jobId) throw new Error('v75_recovery_start_not_verified');
  const report = sanitizeV75RecoveryReport(await call('report?job_id=' + encodeURIComponent(jobId)));
  const expectedDates = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
  const complete = !failure && state.status === 'completed' && report.discoveryComplete
    && state.processed_dates === expectedDates && report.processedCount === state.processed_rounds
    && METRICS.every(key => report.remaining[key] === 0);
  if (!failure && state.status === 'completed' && !complete) failure = 'job completed but full official coverage could not be verified';
  if (!failure && state.status === 'failed') failure = 'job failed; inspect before selecting Resume failed job';
  const pending = state.next_check_at && Date.parse(state.next_check_at) > now();
  const shouldContinue = !failure && state.status === 'running' && !pending
    && state.consecutive_errors === 0 && madeProgress
    && (steps >= maxSteps || now() - started >= stopStartingAt);
  const outcome = complete ? 'Complete' : failure ? 'Stopped: ' + failure
    : shouldContinue ? 'Checkpoint saved; continuing in another bounded run'
      : 'Paused; rerun the same date range to continue';
  summarize(formatV75RecoverySummary({ state, report, outcome, startDate, endDate,
    nextCheckAt: pending ? state.next_check_at : null }));
  return { complete, shouldContinue, failed: Boolean(failure), report,
    status: state.status, processedDates: state.processed_dates, processedRounds: state.processed_rounds, steps };
}

export async function verifyV75TokenRevoked({ workerUrl, token, fetchImpl = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const url = origin(workerUrl) + BASE + 'auth-check';
  if (!/^[a-f0-9]{64}$/.test(token || '')) throw new Error('v75_recovery_configuration_invalid');
  let confirmed = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    let response;
    try { response = await fetchImpl(url, { method: 'GET', redirect: 'manual',
      signal: AbortSignal.timeout(12_000), headers: { authorization: 'Bearer ' + token } }); }
    catch { throw new Error('v75_recovery_revocation_unverified'); }
    if (response.status === 401) confirmed++;
    else if (response.status === 200) confirmed = 0;
    else throw new Error('v75_recovery_revocation_unverified');
    if (confirmed === 2) return true;
    await sleep(1000);
  }
  throw new Error('v75_recovery_revocation_unverified');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'verify-revoked') {
      await verifyV75TokenRevoked({ workerUrl: process.env.WORKER_URL, token: process.env.V75_RECOVERY_TOKEN });
      console.log('The former V75 recovery token was rejected twice.');
    } else {
      const result = await runProductionV75Recovery({
        workerUrl: process.env.WORKER_URL, token: process.env.V75_RECOVERY_TOKEN,
        deploymentSha: process.env.GITHUB_SHA, startDate: process.env.V75_START_DATE,
        endDate: process.env.V75_END_DATE, resumeFailed: process.env.V75_RESUME_FAILED === 'true',
        emit: value => console.log(JSON.stringify(value)),
        summarize: value => {
          // The same closed aggregate report is available to operators and
          // log readers; private state and server error bodies stay omitted.
          console.log(value);
          if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, value);
        }
      });
      if (!process.env.GITHUB_OUTPUT) throw new Error('v75_recovery_output_unavailable');
      appendFileSync(process.env.GITHUB_OUTPUT, 'continue=' + result.shouldContinue + '\ncomplete=' + result.complete + '\n');
      if (result.failed || (!result.complete && !result.shouldContinue)) {
        console.error('::error::V75 recovery is unfinished. Inspect the aggregate report and saved checkpoint before continuing.');
        process.exitCode = 1;
      }
    }
  } catch {
    console.error('V75 recovery stopped. No private error body or credential was printed. Inspect the saved job before retrying.');
    process.exitCode = 1;
  }
}
