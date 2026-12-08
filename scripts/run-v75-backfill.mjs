import { pathToFileURL } from 'node:url';

const STATUSES = new Set(['running', 'completed', 'failed', 'waiting', 'busy']);

/** Explicit operator-run recovery. No timer, automatic dispatch or deployment. */
export async function runV75Backfill({ workerUrl, adminToken, startDate, endDate,
  resume = false, maxSteps = 120, maxDurationMs = 8 * 60_000,
  fetchImpl = fetch, report = () => {} }) {
  const origin = new URL(workerUrl);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('WORKER_URL must be an HTTPS origin without credentials or a path');
  }
  if (!adminToken) throw new Error('ADMIN_TOKEN is required');
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 500) throw new Error('maxSteps must be 1..500');
  if (!Number.isInteger(maxDurationMs) || maxDurationMs < 1 || maxDurationMs > 15 * 60_000) throw new Error('maxDurationMs must be at most 15 minutes');
  const started = Date.now();
  async function post(path, body) {
    const response = await fetchImpl(new URL(path, origin).href, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(60_000),
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`V75 recovery HTTP ${response.status}; inspect status before resuming`);
    const raw = await response.text();
    if (raw.length > 32_768) throw new Error('unexpected V75 recovery response size');
    let value;
    try { value = JSON.parse(raw); } catch { throw new Error('invalid V75 recovery response'); }
    if (!value || typeof value.id !== 'string' || !STATUSES.has(value.status)) throw new Error('invalid V75 recovery state');
    return value;
  }
  function summary(value) {
    return {
      jobId: value.id, status: value.status, phase: value.phase,
      processedDates: value.processed_dates, processedRounds: value.processed_rounds,
      reusedRounds: value.reused_rounds,
      xlabsUnavailableDates: value.xlabs_unavailable_dates,
      xlabsUnavailableRaces: value.xlabs_unavailable_races,
      nextCheckAt: value.next_check_at || null,
      complete: value.status === 'completed'
    };
  }
  let state = await post('/v1/v75/backfill/start', { start_date: startDate, end_date: endDate, resume });
  report(summary(state));
  for (let step = 0; step < maxSteps && Date.now() - started < maxDurationMs && state.status === 'running'; step += 1) {
    if (state.next_check_at && Date.parse(state.next_check_at) > Date.now()) break;
    const next = await post('/v1/v75/backfill/step', { job_id: state.id });
    if (next.id !== state.id) throw new Error('V75 recovery job identity changed');
    state = next;
    report(summary(state));
  }
  return summary(state);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runV75Backfill({
      workerUrl: process.env.WORKER_URL, adminToken: process.env.ADMIN_TOKEN,
      startDate: process.env.V75_START_DATE || '2026-11-28',
      endDate: process.env.V75_END_DATE || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date()),
      resume: process.env.V75_RESUME === '1',
      report: value => console.log(JSON.stringify(value))
    });
    if (!result.complete) process.exitCode = 2;
  } catch (error) {
    // Transport/body details can contain private information. Never log them.
    const safe = /^(WORKER_URL|ADMIN_TOKEN|maxSteps|maxDurationMs|V75 recovery HTTP|unexpected V75 recovery|invalid V75 recovery|V75 recovery job)/.test(error.message);
    console.error(safe ? error.message : 'V75 recovery request stopped; inspect its persisted status before resuming');
    process.exitCode = 1;
  }
}
