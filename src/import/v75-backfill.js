import { stableId } from '../ids.js';
import { V75_RELAUNCH_DATE, getGameTypeConfig } from '../game-types.js';
import { v75RoundCutoffSql } from '../analysis-round-time.js';
import { captureCalendar, captureGame, validateIsoDate } from '../provider/official.js';
import { sourceFailureRetryDelayMs } from '../provider/source-error.js';
import { activeGameIdsFromCalendar } from './official-live-scheduled.js';
import { classifyCalendarGameSport } from './official-sport.js';
import { normalizeCapturedOfficialGameSequential } from './official-live-sequential.js';
import { repairCapturedOfficialClosingMarket, validateOfficialGamePayload } from './official-live.js';
import { syncHorseStartPointsPage } from './official-start-points.js';
import { syncOfficialSnapshotPage } from './official-snapshots.js';
import { getFinalGameResult, parseFinalGameResultPayload, persistFinalGameResult } from '../game-final-result-v1.js';
import { runNextPostRaceSettlement } from '../post-race-settlement-v1.js';
import { ensureXlabsDailyDateJob, getXlabsBackfill, runXlabsBackfillBatch } from './xlabs-backfill.js';
import { V75_BACKFILL_REPORT_VERSION, captureV75BackfillBaseline, acceptV75BackfillBaseline } from './v75-backfill-report.js';
import { verifiedOfficialRaceResultSql } from '../official-result-provenance.js';

export const V75_BACKFILL_VERSION = 'v75-backfill-v1';
export const V75_BACKFILL_MAX_DAYS = 366;
export const V75_BACKFILL_NORMALIZE_STEPS = 4;
export const V75_BACKFILL_SNAPSHOT_FACTS_PER_STEP = 8;
const LEASE_MS = 4 * 60_000;
const RETRY_MS = 5 * 60_000;
const SNAPSHOT_COUNT_FIELDS = ['horseProfiles', 'horseStats', 'horseRecords', 'personStats', 'skippedUnmapped'];
const EMPTY_SNAPSHOT_COUNTS = JSON.stringify(Object.fromEntries(SNAPSHOT_COUNT_FIELDS.map(field => [field, 0])));

function snapshotCounts(value) {
  const counts = typeof value === 'string' ? JSON.parse(value) : value;
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)
    || Object.keys(counts).length !== SNAPSHOT_COUNT_FIELDS.length
    || SNAPSHOT_COUNT_FIELDS.some(field => !Number.isSafeInteger(counts[field]) || counts[field] < 0)) {
    throw new Error('V75 snapshot checkpoint counts are invalid');
  }
  return Object.fromEntries(SNAPSHOT_COUNT_FIELDS.map(field => [field, counts[field]]));
}

function resetSnapshots() {
  return { snapshot_cursor: 0, snapshot_counts_json: EMPTY_SNAPSHOT_COUNTS };
}

function instant(value = Date.now()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('invalid recovery time');
  return date.toISOString();
}

function previousDate(value) {
  return new Date(Date.parse(`${value}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

function validateRange(startDate, endDate, now) {
  const start = validateIsoDate(startDate);
  const end = validateIsoDate(endDate);
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(now));
  if (start < V75_RELAUNCH_DATE) throw new Error(`V75 recovery starts on ${V75_RELAUNCH_DATE}; older V75 rules are unsupported`);
  if (days < 1 || days > V75_BACKFILL_MAX_DAYS) throw new Error(`V75 recovery range must contain 1-${V75_BACKFILL_MAX_DAYS} days`);
  if (end > today) throw new Error('V75 recovery cannot include future dates');
  return { start, end };
}

async function loadJob(env, jobId) {
  if (!env.DB) throw new Error('DB is not configured');
  const id = String(jobId || '').trim();
  if (!id) throw new Error('job_id is required');
  const row = await env.DB.prepare('SELECT * FROM v75_backfill_jobs WHERE id=?').bind(id).first();
  if (!row) throw new Error('V75 recovery job was not found');
  return row;
}

export async function getV75Backfill(env, jobId) {
  const row = await loadJob(env, jobId);
  const { lease_token: _token, ...visible } = row;
  return { ...visible, version: V75_BACKFILL_VERSION, done: row.status === 'completed' };
}

export async function startV75Backfill(env, startDate, endDate, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const now = instant(options.now);
  const range = validateRange(startDate, endDate, now);
  const id = stableId('backfill', V75_BACKFILL_VERSION, range.start, range.end);
  const other = await env.DB.prepare("SELECT id FROM v75_backfill_jobs WHERE status='running' AND id<>? LIMIT 1").bind(id).first();
  if (other) throw new Error('another V75 recovery range is running; finish or resume its checkpoints first');
  await env.DB.prepare(`INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,reporting_version)
    VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(id, range.start, range.end, range.end,V75_BACKFILL_REPORT_VERSION).run();
  if (options.resume === true) {
    const stored = await loadJob(env, id);
    if (stored.status === 'failed' && stored.xlabs_job_id && (!stored.lease_until || stored.lease_until < now)) {
      await ensureXlabsDailyDateJob(env, stored.next_date, { resume: true });
    }
    await env.DB.prepare(`UPDATE v75_backfill_jobs SET status='running', consecutive_errors=0,
      last_error=NULL,next_check_at=NULL,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND status='failed' AND (lease_until IS NULL OR lease_until<?)`).bind(id, now).run();
  }
  return getV75Backfill(env, id);
}

async function readSource(env, sourceId) {
  const source = await env.DB.prepare(`SELECT id,external_id,raw_object_key,fetched_at,quality_status
    FROM source_records WHERE id=? AND source_type='official_provider'`).bind(sourceId).first();
  if (!source?.raw_object_key) throw new Error('recovery source is missing');
  const object = await env.RAW_BUCKET.get(source.raw_object_key);
  if (!object) throw new Error('recovery raw object is missing');
  let payload;
  try { payload = JSON.parse(await object.text()); } catch { throw new Error('recovery raw object is not valid JSON'); }
  return { source, payload };
}

async function capturedSource(env, captured) {
  return readSource(env, captured.sourceRecordId);
}

async function finalSource(env, gameId, options) {
  // Only fully normalized or recovery-owned captures are reusable. Automatic
  // normalization keeps ownership of its own pending sources.
  const existing = await env.DB.prepare(`SELECT sr.id FROM source_records sr INDEXED BY idx_source_records_unique_external
    WHERE sr.source_type='official_provider' AND sr.external_id=? AND sr.raw_object_key IS NOT NULL
      AND (sr.quality_status='normalized_verified_subset'
        OR json_extract(sr.metadata_json,'$.normalizationOwner')='v75_backfill')
    ORDER BY sr.fetched_at DESC,sr.id DESC LIMIT 1`).bind(`game:${gameId}`).first();
  if (existing && !options.forceRefresh) {
    const stored = await readSource(env, existing.id);
    if (stored.payload?.status === 'results') return { ...stored, reused: true };
  }
  const captured = await captureGame(env, gameId, {
    fetchImpl: options.fetchImpl,
    verifiedCalendarRaceIds: options.verifiedCalendarRaceIds,
    metadata: { normalizationOwner: 'v75_backfill', recoveryVersion: V75_BACKFILL_VERSION }
  });
  return { ...await capturedSource(env, captured), reused: false };
}

// Every count is bound to the exact round and source. A final payout row alone
// is insufficient evidence that linked entries, results and closing market exist.
export async function v75RoundRecoveryCoverage(env, gameId, sourceId) {
  const { results: legs } = await env.DB.prepare(`SELECT gl.leg_number,
      COUNT(re.id) AS entry_count,
      SUM(CASE WHEN COALESCE(re.scratched,0)=0 THEN 1 ELSE 0 END) AS active_count,
      SUM(CASE WHEN COALESCE(re.scratched,0)=0 AND rr.race_entry_id IS NOT NULL
        AND ${verifiedOfficialRaceResultSql({ resultAlias:'rr',raceIdSql:'gl.race_id',roundIdSql:'gl.game_round_id' })}
        THEN 1 ELSE 0 END) AS result_count,
      SUM(CASE WHEN COALESCE(re.scratched,0)=0 AND rr.placing=1
        AND ${verifiedOfficialRaceResultSql({ resultAlias:'rr',raceIdSql:'gl.race_id',roundIdSql:'gl.game_round_id' })}
        THEN 1 ELSE 0 END) AS winner_count,
      SUM(CASE WHEN COALESCE(re.scratched,0)=0 AND EXISTS(
        SELECT 1 FROM betting_snapshots bs WHERE bs.game_round_id=gl.game_round_id
          AND bs.race_entry_id=re.id AND bs.leg_number=gl.leg_number
          AND bs.source_record_id=? AND bs.bet_percent IS NOT NULL) THEN 1 ELSE 0 END) AS market_count
    FROM game_legs gl LEFT JOIN race_entries re ON re.race_id=gl.race_id
    LEFT JOIN race_results rr ON rr.race_entry_id=re.id
    WHERE gl.game_round_id=? GROUP BY gl.leg_number ORDER BY gl.leg_number`).bind(sourceId, gameId).all();
  const config = getGameTypeConfig('V75');
  const structureComplete = legs.length === config.legCount
    && legs.every((leg, index) => Number(leg.leg_number) === index + 1 && Number(leg.entry_count) > 0);
  const resultsComplete = structureComplete && legs.every(leg => Number(leg.winner_count) === 1
    && Number(leg.result_count) === Number(leg.active_count));
  const closingMarketComplete = structureComplete && legs.every(leg => Number(leg.market_count) === Number(leg.active_count));
  const final = await getFinalGameResult(env, gameId);
  const payoutsComplete = Boolean(final && config.payoutTiers.every(level => {
    const row = final.payouts?.[String(level)];
    return row && ((typeof row.payoutSek === 'number' && Number.isFinite(row.payoutSek) && row.payoutSek >= 0)
      || row.jackpot === true);
  }));
  return { structureComplete, resultsComplete, closingMarketComplete, payoutsComplete,
    complete: structureComplete && resultsComplete && closingMarketComplete && payoutsComplete };
}

export async function hasVerifiedV75PreRaceMarketCoverage(env, gameId) {
  const row = await env.DB.prepare(`WITH round_cutoff AS (
      SELECT gr.id, ${v75RoundCutoffSql('gr')} AS cutoff
      FROM game_rounds gr WHERE gr.id=? AND gr.game_type='V75'
    ) SELECT 1 AS present FROM round_cutoff gr WHERE gr.cutoff IS NOT NULL
      AND (SELECT COUNT(*) FROM game_legs WHERE game_round_id=gr.id)=7
      AND NOT EXISTS (
        SELECT 1 FROM game_legs gl JOIN race_entries re ON re.race_id=gl.race_id
        WHERE gl.game_round_id=gr.id AND COALESCE(re.scratched,0)=0 AND NOT EXISTS (
          SELECT 1 FROM betting_snapshots bs JOIN source_records sr ON sr.id=bs.source_record_id
          WHERE bs.game_round_id=gr.id AND bs.race_entry_id=re.id AND bs.leg_number=gl.leg_number
            AND bs.bet_percent IS NOT NULL AND sr.source_type='official_provider'
            AND sr.external_id='game:'||gr.id AND sr.quality_status='normalized_verified_subset'
            AND julianday(bs.captured_at)<julianday(gr.cutoff)
            AND julianday(sr.fetched_at)<julianday(gr.cutoff)))`).bind(gameId).first();
  return Boolean(row);
}

async function updateCheckpoint(env, job, token, values) {
  const entries = Object.entries(values);
  const result = await env.DB.prepare(`UPDATE v75_backfill_jobs SET
    ${entries.map(([key]) => `${key}=?`).join(',')},updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND lease_token=?`).bind(...entries.map(([, value]) => value), job.id, token).run();
  if (Number(result.meta?.changes || 0) !== 1) throw new Error('V75 recovery lease was lost');
  Object.assign(job, values);
}

async function waitFor(env, job, token, now, reason, retryAt = null) {
  await updateCheckpoint(env, job, token, {
    next_check_at: retryAt || new Date(Date.parse(now) + RETRY_MS).toISOString(), last_error: reason
  });
  return { status: 'waiting', reason };
}

function gameIdAt(job) {
  const ids = JSON.parse(job.game_ids_json);
  return ids[job.next_game_index] || null;
}

function finalFactsReady(payload) {
  let final;
  try { final = parseFinalGameResultPayload(payload); }
  catch (error) {
    if (/missing result payouts/.test(error.message)) return false;
    throw error;
  }
  if (!final.ready || !getGameTypeConfig('V75').payoutTiers.every(level => final.payouts.some(row =>
    row.level === level && ((typeof row.payoutSek === 'number' && row.payoutSek >= 0) || row.jackpot === true)))) return false;
  return payload.races.every(race => race.starts.every(start => {
    const value = start.pools?.V75?.betDistribution;
    return start.scratched === true || (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)));
  }));
}

async function refreshFinalFacts(env, job, token, now, reason) {
  await updateCheckpoint(env, job, token, {
    phase: 'game', refresh_game: 1, game_source_record_id: null, normalize_cursor: 0,
    start_points_cursor: 0, ...resetSnapshots()
  });
  return waitFor(env, job, token, now, reason);
}

async function stepPhase(env, job, token, now, options) {
  if (job.phase === 'calendar') {
    // Fetch the final calendar once per job date. An older pre-race calendar
    // might be incomplete, so it is not proof that no V75 was scheduled.
    let captured;
    if (job.calendar_source_record_id) captured = await readSource(env, job.calendar_source_record_id);
    else {
      captured = await capturedSource(env, await captureCalendar(env, job.next_date, { fetchImpl: options.fetchImpl }));
      await updateCheckpoint(env, job, token, { calendar_source_record_id: captured.source.id });
    }
    const candidateV75 = captured.payload.games?.V75 || [];
    // V75 recovery must not silently mark a day complete when a published
    // race exists but ATG omitted or contradicted its sport information.
    if (!Array.isArray(candidateV75)) throw new Error('V75 recovery calendar games are unverified');
    for (const candidate of candidateV75) {
      if (!candidate?.id) continue;
      const check = classifyCalendarGameSport(captured.payload, candidate);
      if (check.status === 'unverified') {
        throw new Error('V75 recovery calendar race sport is unverified; operator review required');
      }
    }
    const ids = activeGameIdsFromCalendar(captured.payload, job.next_date).filter(id => id.startsWith('V75_'));
    const unpublished = captured.payload.games.V75?.some(game => game?.status === 'scheduled'
      && !game.id && Array.isArray(game.races) && game.races.length === 0);
    if (unpublished) {
      await updateCheckpoint(env, job, token, { calendar_source_record_id: null });
      return waitFor(env, job, token, now, 'official_calendar_not_published');
    }
    await updateCheckpoint(env, job, token, {
      game_ids_json: JSON.stringify(ids), next_game_index: 0, phase: ids.length ? 'game' : 'advance'
    });
    return { status: 'running', discoveredRounds: ids.length };
  }

  if (job.phase === 'game') {
    const gameId = gameIdAt(job);
    if (!gameId) throw new Error('recovery game checkpoint is invalid');
    // The historical final game may omit nested sport. Reuse the exact
    // race list from the already archived, verified calendar for this date.
    const { payload: calendar } = await readSource(env, job.calendar_source_record_id);
    const listed = calendar?.games?.V75?.find(value => value?.id === gameId);
    const sport = classifyCalendarGameSport(calendar, listed);
    if (sport.status !== 'trot') {
      throw new Error('V75 recovery game sport evidence is not verified');
    }
    const captured = await finalSource(env, gameId, {
      ...options, forceRefresh: Boolean(job.refresh_game),
      verifiedCalendarRaceIds: sport.verifiedRaceIds
    });
    const verified = validateOfficialGamePayload(captured.payload);
    if (verified.gameId !== gameId || verified.gameType !== 'V75' || verified.roundDate !== job.next_date) {
      throw new Error('recovery game identity does not match the calendar');
    }
    if (verified.status !== 'results') return refreshFinalFacts(env, job, token, now, 'official_game_not_final');
    if (!finalFactsReady(captured.payload)) return refreshFinalFacts(env, job, token, now, 'official_final_details_pending');
    await captureV75BackfillBaseline(env, { jobId:job.id,sourceRecordId:captured.source.id,payload:captured.payload,now });
    await updateCheckpoint(env, job, token, {
      game_source_record_id: captured.source.id, normalize_cursor: 0, start_points_cursor: 0,
      phase: 'normalize', refresh_game: 0, game_source_reused: captured.reused ? 1 : 0, ...resetSnapshots()
    });
    return { status: 'running', reused: captured.reused };
  }

  if (job.phase === 'normalize') {
    for (let index = 0; index < V75_BACKFILL_NORMALIZE_STEPS; index += 1) {
      const progress = await normalizeCapturedOfficialGameSequential(env, job.game_source_record_id, job.normalize_cursor);
      if (progress.done) {
        await updateCheckpoint(env, job, token, { phase: 'start_points' });
        return { status: 'running', normalized: true };
      }
      if (!Number.isInteger(progress.nextCursor) || progress.nextCursor <= job.normalize_cursor) {
        throw new Error('recovery normalization did not advance');
      }
      await updateCheckpoint(env, job, token, { normalize_cursor: progress.nextCursor });
    }
    return { status: 'running', normalized: false };
  }

  if (job.phase === 'start_points') {
    const progress = await syncHorseStartPointsPage(env, job.game_source_record_id, {
      cursor: job.start_points_cursor, maxHorses: 8
    });
    if (typeof progress.done !== 'boolean'
      || !Number.isSafeInteger(progress.nextCursor)
      || progress.nextCursor < job.start_points_cursor
      || progress.nextCursor - job.start_points_cursor > 8
      || (!progress.done && progress.nextCursor === job.start_points_cursor)) {
      throw new Error('V75 startPoints page did not advance safely');
    }
    await updateCheckpoint(env, job, token, {
      start_points_cursor: progress.nextCursor,
      phase: progress.done ? 'snapshots' : 'start_points'
    });
    return { status: 'running', startPointsComplete: progress.done };
  }
  if (job.phase === 'snapshots') {
    const counts = snapshotCounts(job.snapshot_counts_json);
    const progress = await syncOfficialSnapshotPage(env, job.game_source_record_id, {
      cursor: job.snapshot_cursor, counts, maxFacts: V75_BACKFILL_SNAPSHOT_FACTS_PER_STEP
    });
    const nextCounts = snapshotCounts(progress.counts);
    if (typeof progress.done !== 'boolean' || !Number.isSafeInteger(progress.nextCursor)
      || progress.nextCursor < job.snapshot_cursor
      || (!progress.done && progress.nextCursor === job.snapshot_cursor)
      || (progress.nextCursor - job.snapshot_cursor > V75_BACKFILL_SNAPSHOT_FACTS_PER_STEP
        && !(progress.done && progress.reused === true))
      || SNAPSHOT_COUNT_FIELDS.some(field => nextCounts[field] < counts[field])) {
      throw new Error('V75 snapshot page did not advance safely');
    }
    // Persist the page only after every fact in it was verified. If a request
    // stops after partial writes, its old cursor replays those immutable facts.
    await updateCheckpoint(env, job, token, {
      snapshot_cursor: progress.nextCursor, snapshot_counts_json: JSON.stringify(nextCounts),
      phase: progress.done ? 'finalize' : 'snapshots'
    });
    return { status: 'running', snapshotsComplete: progress.done };
  }
  if (job.phase === 'finalize') {
    const { source, payload } = await readSource(env, job.game_source_record_id);
    const market = await repairCapturedOfficialClosingMarket(env, source.id);
    if (!market.complete) return refreshFinalFacts(env, job, token, now, 'official_closing_market_pending');
    const final = await persistFinalGameResult(env, payload, { sourceRecordId: source.id, capturedAt: source.fetched_at });
    if (!final.ready) return refreshFinalFacts(env, job, token, now, 'official_payouts_not_final');
    await updateCheckpoint(env, job, token, { phase: 'settle' });
    return { status: 'running' };
  }
  if (job.phase === 'settle') {
    const gameId = gameIdAt(job);
    let coverage = await v75RoundRecoveryCoverage(env, gameId, job.game_source_record_id);
    if (!coverage.resultsComplete) {
      const result = await runNextPostRaceSettlement(env, { roundId: gameId, now, fetchImpl: options.fetchImpl });
      if (result.status === 'manual_review') throw new Error('recovery results require manual review');
      if (['busy', 'idle', 'waiting'].includes(result.status)) {
        return waitFor(env, job, token, now, 'official_results_pending', result.nextCheckAt);
      }
      coverage = await v75RoundRecoveryCoverage(env, gameId, job.game_source_record_id);
      if (!coverage.resultsComplete) return { status: 'running', coverage };
    }
    if (!coverage.complete) return refreshFinalFacts(env, job, token, now, 'official_final_details_pending');
    // A recovered final observation is never presented as a pre-race capture.
    const preRace = await hasVerifiedV75PreRaceMarketCoverage(env, gameId);
    await env.DB.prepare(`INSERT INTO v75_backfill_rounds(game_round_id,job_id,source_record_id,recovered_at,missing_pre_race_history)
      VALUES(?,?,?,?,?) ON CONFLICT(game_round_id) DO NOTHING`)
      .bind(gameId, job.id, job.game_source_record_id, now, preRace ? 0 : 1).run();
    await acceptV75BackfillBaseline(env,job.id,gameId,now);
    const nextIndex = job.next_game_index + 1;
    await updateCheckpoint(env, job, token, {
      next_game_index: nextIndex, processed_rounds: job.processed_rounds + 1,
      reused_rounds: job.reused_rounds + job.game_source_reused, game_source_reused: 0,
      game_source_record_id: null, normalize_cursor: 0, start_points_cursor: 0, ...resetSnapshots(),
      phase: nextIndex < JSON.parse(job.game_ids_json).length ? 'game' : 'xlabs'
    });
    return { status: 'running', recoveredRound: true, coverage };
  }
  if (job.phase === 'xlabs') {
    let daily;
    if (!job.xlabs_job_id) {
      daily = await ensureXlabsDailyDateJob(env, job.next_date);
      await updateCheckpoint(env, job, token, { xlabs_job_id: daily.id });
    } else {
      daily = await getXlabsBackfill(env, job.xlabs_job_id);
      if (daily.status === 'completed' && Number(daily.processed_dates || 0) === 0) {
        daily = await ensureXlabsDailyDateJob(env, job.next_date);
      }
    }
    if (daily.status === 'failed') throw new Error('X-Labs recovery job failed; resume that checkpoint before retrying');
    if (daily.retry_after && daily.retry_after > now) return waitFor(env, job, token, now, 'xlabs_retry_pending', daily.retry_after);
    if (daily.status !== 'completed') {
      const progress = await runXlabsBackfillBatch(env, daily.id, {
        fetchImpl: options.fetchImpl, now, allowPrerequisiteExpiry: false
      });
      if (progress.results?.some(result => result.prerequisiteExpired)) throw new Error('X-Labs prerequisites expired without verified coverage');
      if (!progress.done) {
        daily = await getXlabsBackfill(env, daily.id);
        if (progress.status !== 'running') return waitFor(env, job, token, now, 'xlabs_pending', daily.retry_after);
        return { status: 'running', xlabs: progress.status };
      }
      daily = await getXlabsBackfill(env, daily.id);
    }
    if (Number(daily.processed_dates || 0) < 1) return waitFor(env, job, token, now, 'xlabs_prerequisites_not_verified');
    await updateCheckpoint(env, job, token, {
      phase: 'advance', xlabs_unavailable_races: job.xlabs_unavailable_races + Number(daily.unavailable_races || 0),
      xlabs_unavailable_dates: job.xlabs_unavailable_dates + Number(daily.unavailable_dates || 0)
    });
    return { status: 'running', xlabs: 'completed', unavailableRaces: Number(daily.unavailable_races || 0) };
  }
  if (job.phase === 'advance') {
    const next = previousDate(job.next_date);
    const done = next < job.start_date;
    await updateCheckpoint(env, job, token, {
      next_date: next, phase: 'calendar', status: done ? 'completed' : 'running',
      processed_dates: job.processed_dates + 1, calendar_source_record_id: null,
      game_ids_json: '[]', next_game_index: 0, game_source_record_id: null,
      normalize_cursor: 0, start_points_cursor: 0, ...resetSnapshots(), refresh_game: 0, game_source_reused: 0, xlabs_job_id: null, completed_at: done ? now : null
    });
    return { status: done ? 'completed' : 'running' };
  }
  throw new Error('unknown V75 recovery phase');
}

export async function stepV75Backfill(env, jobId, options = {}) {
  if (!env.RAW_BUCKET?.get || !env.RAW_BUCKET?.put) throw new Error('RAW_BUCKET read/write access is not configured');
  const now = instant(options.now);
  let job = await loadJob(env, jobId);
  if (job.status !== 'running') return { ...await getV75Backfill(env, jobId), reused: true };
  if (job.next_check_at && job.next_check_at > now) return { ...await getV75Backfill(env, jobId), status: 'waiting' };
  const token = crypto.randomUUID();
  const lease = await env.DB.prepare(`UPDATE v75_backfill_jobs SET lease_token=?,lease_until=?
    WHERE id=? AND status='running' AND (lease_until IS NULL OR lease_until<?)
      AND (next_check_at IS NULL OR next_check_at<=?)`)
    .bind(token, new Date(Date.parse(now) + LEASE_MS).toISOString(), job.id, now, now).run();
  if (Number(lease.meta?.changes || 0) !== 1) return { ...await getV75Backfill(env, jobId), status: 'busy' };
  // Another request may have advanced and released this job after our initial
  // read. Only the checkpoint observed while holding this lease is authoritative.
  job = await loadJob(env, jobId);
  try {
    await updateCheckpoint(env, job, token, { next_check_at: null, last_error: null });
    const result = await stepPhase(env, job, token, now, options);
    await updateCheckpoint(env, job, token, { consecutive_errors: 0, lease_token: null, lease_until: null });
    return { ...await getV75Backfill(env, jobId), ...result };
  } catch (error) {
    const errors = job.consecutive_errors + 1;
    await updateCheckpoint(env, job, token, {
      consecutive_errors: errors, status: errors >= 3 ? 'failed' : 'running',
      last_error: String(error.message || 'recovery failed').slice(0, 400),
      next_check_at: new Date(Date.parse(now) + (sourceFailureRetryDelayMs(error) ?? RETRY_MS)).toISOString(),
      lease_token: null, lease_until: null
    });
    return { ...await getV75Backfill(env, jobId), status: errors >= 3 ? 'failed' : 'waiting' };
  }
}
