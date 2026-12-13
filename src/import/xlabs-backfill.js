import { stableId } from '../ids.js';
import { finishImportRun, startImportRun } from './common.js';
import { normalizeCapturedXlabsRace } from './xlabs-telemetry.js';
import { ensureXlabsIntervalsForSource } from './xlabs-interval-repair.js';
import { normalizeCapturedXlabsPositionReconstruction } from '../xlabs-position-reconstruction-v1.js';
import { XLABS_SOURCE_GAP_QUALITY, markXlabsSourceGap, xlabsTelemetrySourceGap } from './xlabs-source-gap.js';
import { activeGameIdsFromCalendar } from './official-live-scheduled.js';
import { classifyCalendarGameSport } from './official-sport.js';
import { captureXlabsDate, validateXlabsDate } from '../provider/xlabs.js';
import { captureReferencedXlabsScript, XLABS_SCRIPT_SELECTOR_VERSION } from '../provider/xlabs-script.js';
import { inspectCapturedXlabs } from '../routes/xlabs-inspection.js';
import { captureXlabsRaceJson } from '../provider/xlabs-race.js';
import { sourceFailureRetryDelayMs } from '../provider/source-error.js';
import { getGameLegCount, gameLegCountSql, isSupportedGameDate, V75_RELAUNCH_DATE } from '../game-types.js';

const BACKFILL_VERSION = 'xlabs-race-v1';
const MAX_RANGE_DAYS = 1096;
const NORMALIZED_QUALITY = 'normalized_verified_subset';
const HISTORICAL_SCOPE = 'historical_all';
// Persisted scope and stable job IDs predate V75. Keep them unchanged so
// existing checkpoints, including zero-race days, can be resumed in place.
const DAILY_SCOPE = 'daily_v85_v86';
const HISTORICAL_RETRY_DELAY_MS = 60_000;
const DAILY_RETRY_DELAY_MS = 15 * 60_000;
const DAILY_PREREQUISITE_LOOKBACK_DAYS = 3;
export const MAX_XLABS_CHECKPOINTS_PER_BATCH = 3;

function addDays(date, days) {
  const value = new Date(`${validateXlabsDate(date)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function inclusiveDays(startDate, endDate) {
  return Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
}

function validateRange(startDate, endDate) {
  const start = validateXlabsDate(startDate);
  const end = validateXlabsDate(endDate);
  const days = inclusiveDays(start, end);
  if (days < 1 || days > MAX_RANGE_DAYS) throw new Error(`X-Labs historical range must contain between 1 and ${MAX_RANGE_DAYS} days`);
  return { start, end, days };
}

async function loadJob(env, jobId) {
  const id = String(jobId || '').trim();
  if (!id) throw new Error('job_id is required');
  return env.DB.prepare('SELECT * FROM xlabs_backfill_jobs WHERE id = ? LIMIT 1').bind(id).first();
}

export async function getXlabsBackfill(env, jobId) {
  const row = await loadJob(env, jobId);
  if (!row) throw new Error('X-Labs backfill job was not found');
  const { lease_token: _leaseToken, ...visible } = row;
  return visible;
}

async function startScopedXlabsBackfill(env, scope, startDate, endDate, { resume = false } = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const range = validateRange(startDate, endDate);
  const id = stableId('xlabsbackfill', BACKFILL_VERSION, scope, range.start, range.end);
  await env.DB.prepare(`
    INSERT OR IGNORE INTO xlabs_backfill_jobs (id, scope, start_date, end_date, next_date, status)
    VALUES (?, ?, ?, ?, ?, 'running')
  `).bind(id, scope, range.start, range.end, range.end).run();
  if (resume) {
    await env.DB.prepare(`
      UPDATE xlabs_backfill_jobs
      SET status = CASE WHEN next_date >= start_date THEN 'running' ELSE status END,
          consecutive_errors = 0, last_error = NULL, retry_after = NULL,
          lease_token = NULL, lease_until = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'failed' AND (lease_until IS NULL OR lease_until < ?)
    `).bind(id, new Date().toISOString()).run();
  }
  return getXlabsBackfill(env, id);
}

export async function startXlabsBackfill(env, startDate, endDate, options = {}) {
  return startScopedXlabsBackfill(env, HISTORICAL_SCOPE, startDate, endDate, options);
}

export async function ensureXlabsDailyDateJob(env, date, options = {}) {
  const normalized = validateXlabsDate(date);
  let job = await startScopedXlabsBackfill(env, DAILY_SCOPE, normalized, normalized, options);
  const eligibleRaceCount = (await dailyGameRacesForDate(env, normalized)).length;
  const shouldRestart = job.status === 'failed'
    || (job.status === 'completed' && eligibleRaceCount > Number(job.processed_races || 0));
  if (shouldRestart) {
    await env.DB.prepare(`
      UPDATE xlabs_backfill_jobs
      SET next_date=?,next_race_index=0,status='running',
          consecutive_errors=0,last_error=NULL,retry_after=NULL,
          lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND status=? AND (lease_until IS NULL OR lease_until < ?)
    `).bind(normalized,job.id,job.status,new Date().toISOString()).run();
    job = await getXlabsBackfill(env, job.id);
  }
  return job;
}

export async function ensureDailyXlabsJob(env, scheduledTime = Date.now()) {
  const instant = new Date(scheduledTime);
  if (Number.isNaN(instant.getTime())) throw new Error('scheduled time is invalid');
  const yesterday = addDays(instant.toISOString().slice(0, 10), -1);
  return ensureXlabsDailyDateJob(env, yesterday);
}

export async function ensureRecentDailyXlabsJobs(env, scheduledTime = Date.now(), lookbackDays = 3) {
  const instant = new Date(scheduledTime);
  if (Number.isNaN(instant.getTime())) throw new Error('scheduled time is invalid');
  const days = Number(lookbackDays);
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new Error('lookbackDays must be between 1 and 7');
  const today = instant.toISOString().slice(0, 10);
  const jobs = [];
  for (let offset = 1; offset <= days; offset += 1) {
    jobs.push(await ensureXlabsDailyDateJob(env, addDays(today, -offset)));
  }
  // Continue at most one already-established daily job beyond the discovery
  // window. This must not activate arbitrary historical or empty old dates.
  const { results: continuationJobs } = await env.DB.prepare(`
    SELECT j.* FROM xlabs_backfill_jobs j
    WHERE j.scope=? AND j.status='running'
      AND j.start_date=j.end_date AND j.next_date=j.start_date
      AND j.next_date<?
      AND (j.retry_after IS NULL OR j.retry_after<=?)
      AND (j.lease_until IS NULL OR j.lease_until<?)
      AND (
        j.processed_races>0 OR EXISTS (
          SELECT 1 FROM game_rounds gr
          WHERE gr.round_date=j.next_date AND gr.game_type IN ('V75','V86','GS75')
            AND (gr.game_type<>'V75' OR gr.round_date>=?)
            AND (SELECT COUNT(*) FROM game_legs gl WHERE gl.game_round_id=gr.id)=${gameLegCountSql()}
            AND EXISTS (
              SELECT 1 FROM source_records sr INDEXED BY idx_source_records_unique_external
              WHERE sr.source_type='official_provider' AND sr.external_id='game:' || gr.id
                AND sr.quality_status='normalized_verified_subset' AND sr.raw_object_key IS NOT NULL
            )
        )
      )
    ORDER BY julianday(COALESCE(j.last_run_at,j.created_at)),j.next_date DESC,j.id
    LIMIT 1
  `).bind(DAILY_SCOPE, addDays(today, -days), instant.toISOString(), instant.toISOString(), V75_RELAUNCH_DATE).all();
  return {
    lookbackDays: days,
    jobs,
    continuationJobs: (continuationJobs || []).map(({ lease_token: _token, ...job }) => job)
  };
}

async function acquireLease(env, job) {
  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + 4 * 60_000).toISOString();
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET lease_token = ?, lease_until = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'running' AND (lease_until IS NULL OR lease_until < ?)
  `).bind(token, leaseUntil, job.id, now).run();
  return Number(result.meta?.changes ?? 0) === 1 ? token : null;
}

async function deferJob(env, job, leaseToken, delayMs) {
  const retryAfter = new Date(Date.now() + delayMs).toISOString();
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET lease_token = NULL, lease_until = NULL, retry_after = ?, last_run_at = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND lease_token = ?
  `).bind(retryAfter, new Date().toISOString(), job.id, leaseToken).run();
  if (Number(result.meta?.changes ?? 0) !== 1) throw new Error('X-Labs backfill lease was lost while deferring checkpoint');
  return retryAfter;
}

function dailyPrerequisiteExpired(job, now = Date.now()) {
  if (job.scope !== DAILY_SCOPE) return false;
  const instant = new Date(now);
  if (Number.isNaN(instant.getTime())) throw new Error('current time is invalid');
  // Keep the official prerequisite open while the date remains in the
  // automatic three-day active-game window. Expire on its final lookback day
  // rather than silently closing it on day two.
  const finalLookbackDate = addDays(instant.toISOString().slice(0, 10),
    -(DAILY_PREREQUISITE_LOOKBACK_DAYS - 1));
  return job.next_date < finalLookbackDate;
}

async function completeExpiredDailyPrerequisite(env, job, leaseToken) {
  const next = addDays(job.next_date, -1);
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET next_date = ?, next_race_index = 0, status = 'completed',
        consecutive_errors = 0, last_error = NULL, retry_after = NULL, last_run_at = ?,
        lease_token = NULL, lease_until = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND lease_token = ? AND scope = ?
  `).bind(next, new Date().toISOString(), job.id, leaseToken, DAILY_SCOPE).run();
  if (Number(result.meta?.changes ?? 0) !== 1) throw new Error('X-Labs daily prerequisite lease was lost while completing stale job');
}

async function officialDateReady(env, date) {
  const row = await env.DB.prepare(`
    SELECT id
    FROM historical_backfill_jobs
    WHERE start_date <= ? AND end_date >= ?
      AND (status = 'completed' OR next_date < ?)
    ORDER BY created_at DESC
    LIMIT 1
  `).bind(date, date, date).first();
  return Boolean(row?.id);
}

async function advanceDate(env, job, leaseToken, { unavailableDate = false } = {}) {
  const next = addDays(job.next_date, -1);
  const completed = next < job.start_date;
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET next_date = ?, next_race_index = 0, processed_dates = processed_dates + 1,
        unavailable_dates = unavailable_dates + ?, status = ?, consecutive_errors = 0,
        last_error = NULL, retry_after = NULL, last_run_at = ?, lease_token = NULL, lease_until = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND lease_token = ?
  `).bind(next, Number(unavailableDate), completed ? 'completed' : 'running', new Date().toISOString(), job.id, leaseToken).run();
  if (Number(result.meta?.changes ?? 0) !== 1) throw new Error('X-Labs backfill lease was lost while advancing date');
  return completed;
}

function validRaceRows(results) {
  return results.filter((row) => {
    const trackId = Number(row.track_id);
    const raceNumber = Number(row.race_number);
    return Number.isInteger(trackId) && trackId >= 1 && trackId <= 99 &&
      Number.isInteger(raceNumber) && raceNumber >= 1 && raceNumber <= 99;
  });
}

async function historicalRacesForDate(env, date) {
  const { results } = await env.DB.prepare(`
    SELECT r.id AS race_id, tx.external_id AS track_id, r.race_number
    FROM races r
    JOIN tracks t ON t.id = r.track_id
    JOIN track_external_ids tx ON tx.track_id = r.track_id
    WHERE r.race_date = ?
      AND t.country_code = 'SE'
      AND tx.source_type = 'official'
      AND r.race_number IS NOT NULL
      AND EXISTS (SELECT 1 FROM race_entries re WHERE re.race_id = r.id)
    ORDER BY CAST(tx.external_id AS INTEGER), r.race_number, r.id
  `).bind(date).all();
  return validRaceRows(results);
}

async function dailyGameRacesForDate(env, date) {
  const { results } = await env.DB.prepare(`
    SELECT DISTINCT r.id AS race_id, tx.external_id AS track_id, r.race_number
    FROM game_rounds gr
    JOIN game_legs gl ON gl.game_round_id = gr.id
    JOIN races r ON r.id = gl.race_id
    JOIN track_external_ids tx ON tx.track_id = r.track_id
    WHERE gr.round_date = ?
      AND r.race_date = ?
      AND gr.game_type IN ('V75', 'V85', 'V86', 'GS75')
      AND (gr.game_type <> 'V75' OR gr.round_date >= ?)
      AND (
        gr.game_type IN ('V75', 'V86', 'GS75')
        OR EXISTS (SELECT 1 FROM systems s WHERE s.game_round_id=gr.id)
        OR EXISTS (SELECT 1 FROM travdata_manual_systems tm WHERE tm.game_round_id=gr.id AND tm.deleted_at IS NULL)
      )
      AND tx.source_type = 'official'
      AND r.race_number IS NOT NULL
      AND EXISTS (SELECT 1 FROM race_entries re WHERE re.race_id = r.id)
      AND (
        EXISTS (
          SELECT 1 FROM source_records sr
          WHERE sr.source_type = 'official_provider'
            AND sr.external_id = 'game:' || gr.id
            AND sr.quality_status = 'normalized_verified_subset'
            AND sr.raw_object_key IS NOT NULL
        )
        OR EXISTS (SELECT 1 FROM systems s WHERE s.game_round_id=gr.id)
        OR EXISTS (SELECT 1 FROM travdata_manual_systems tm WHERE tm.game_round_id=gr.id AND tm.deleted_at IS NULL)
      )
    ORDER BY CAST(tx.external_id AS INTEGER), r.race_number, r.id
  `).bind(date, date, V75_RELAUNCH_DATE).all();
  return validRaceRows(results);
}

async function racesForJobDate(env, job) {
  if (job.scope === DAILY_SCOPE) return dailyGameRacesForDate(env, job.next_date);
  if (job.scope === HISTORICAL_SCOPE) return historicalRacesForDate(env, job.next_date);
  throw new Error(`unsupported X-Labs backfill scope: ${job.scope}`);
}

async function latestSource(env, sourceType, externalId) {
  return env.DB.prepare(`
    SELECT id, quality_status, raw_object_key, metadata_json, fetched_at
    FROM source_records
    WHERE source_type = ? AND external_id = ? AND raw_object_key IS NOT NULL
    ORDER BY CASE quality_status WHEN 'normalized_verified_subset' THEN 0 ELSE 1 END, fetched_at DESC, id DESC
    LIMIT 1
  `).bind(sourceType, externalId).first();
}

async function latestSourceByTime(env, sourceType, externalId) {
  return env.DB.prepare(`
    SELECT id, quality_status, raw_object_key, metadata_json, fetched_at
    FROM source_records
    WHERE source_type = ? AND external_id = ? AND raw_object_key IS NOT NULL
    ORDER BY fetched_at DESC, id DESC
    LIMIT 1
  `).bind(sourceType, externalId).first();
}

async function readJsonSource(env, source, label) {
  if (!source?.raw_object_key) throw new Error(`${label} source record was not found`);
  const object = await env.RAW_BUCKET.get(source.raw_object_key);
  if (!object) throw new Error(`${label} raw object was not found`);
  let payload;
  try { payload = JSON.parse(await object.text()); } catch { throw new Error(`${label} raw object was not valid JSON`); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error(`${label} payload must be an object`);
  return payload;
}

async function storedSettledRoundReadiness(env, date, roundId = null) {
  const filter=roundId?'AND gr.id=?':'';
  const statement=env.DB.prepare(`
    SELECT gr.id, gr.game_type,
      (SELECT COUNT(*) FROM game_legs gl WHERE gl.game_round_id=gr.id) leg_count,
      (SELECT COUNT(*) FROM game_legs gl
       WHERE gl.game_round_id=gr.id
         AND (SELECT COUNT(*) FROM race_entries re
              JOIN race_results rr ON rr.race_entry_id=re.id AND rr.placing=1
              WHERE re.race_id=gl.race_id)=1) settled_legs
    FROM game_rounds gr
    WHERE gr.round_date=? AND gr.game_type IN ('V75','V85','V86','GS75')
      AND (gr.game_type <> 'V75' OR gr.round_date >= ?)
      AND (
        EXISTS (SELECT 1 FROM systems s WHERE s.game_round_id=gr.id)
        OR EXISTS (SELECT 1 FROM travdata_manual_systems tm WHERE tm.game_round_id=gr.id AND tm.deleted_at IS NULL)
      )
      ${filter}
    ORDER BY gr.id
  `);
  const { results } = roundId ? await statement.bind(date,V75_RELAUNCH_DATE,roundId).all() : await statement.bind(date,V75_RELAUNCH_DATE).all();
  if (!(results || []).length) return null;
  const isReady = row => Number(row.leg_count) === getGameLegCount(row.game_type) && Number(row.settled_legs) === getGameLegCount(row.game_type);
  const ready=(results || []).every(isReady);
  return {
    ready,
    reason:ready?null:'saved_round_settlement_pending',
    gameCount:(results || []).length,
    pendingGameCount:ready?0:(results || []).filter(row=>!isReady(row)).length,
    gameIds:results.map(row=>row.id),
    pendingGameIds:results.filter(row=>!isReady(row)).map(row=>row.id)
  };
}

async function dailyOfficialReadiness(env, date) {
  const stored=await storedSettledRoundReadiness(env,date);
  const calendar = await latestSourceByTime(env, 'official_provider', `calendar:${date}`);
  if (!calendar) {
    return stored || { ready:false,reason:'calendar_missing',gameCount:null,pendingGameCount:null };
  }
  const payload = await readJsonSource(env, calendar, 'official calendar');
  // A published V75/V86/GS75 with unknown sport is not an empty racing day.
  // Wait within the existing bounded daily prerequisite policy; never mark it
  // completed and never issue an X-Labs request for unverified racing.
  for (const type of ['V75','V86','GS75']) {
    const listed = payload.games?.[type];
    if (listed == null) continue;
    if (!Array.isArray(listed)) throw new Error('official calendar game list is unverified');
    for (const game of listed) {
      if (!game?.id) continue; // scheduled but not yet published
      if (classifyCalendarGameSport(payload, game).status === 'unverified') {
        return { ready:false, reason:'calendar_sport_unverified',
          gameCount:null, pendingGameCount:null };
      }
    }
  }
  const gameIds = activeGameIdsFromCalendar(payload, date);
  if (gameIds.length === 0) return stored || { ready:true,gameCount:0,pendingGameCount:0 };

  const pendingGameIds = new Set(stored?.pendingGameIds || []);
  const knownGameIds = new Set([...(stored?.gameIds || []), ...gameIds]);
  for (const gameId of gameIds) {
    const source = await latestSourceByTime(env, 'official_provider', `game:${gameId}`);
    if (!source || source.quality_status !== NORMALIZED_QUALITY) {
      const settled = await storedSettledRoundReadiness(env,date,gameId);
      if (settled?.ready) continue;
      pendingGameIds.add(gameId);
      continue;
    }
    const round = await env.DB.prepare(`
      SELECT game_type, round_date,
        (SELECT COUNT(*) FROM game_legs gl WHERE gl.game_round_id = gr.id) AS leg_count
      FROM game_rounds gr
      WHERE gr.id = ?
      LIMIT 1
    `).bind(gameId).first();
    if (!round || !isSupportedGameDate(round.game_type, date) || round.round_date !== date || Number(round.leg_count) !== getGameLegCount(round.game_type)) {
      throw new Error('normalized official round is missing its verified game-specific leg structure');
    }
    // A verified active start list already supplies the identities needed by
    // X-Labs. Saved-round settlement is a fallback when that source is absent.
    pendingGameIds.delete(gameId);
  }
  const pendingGameCount = pendingGameIds.size;
  const savedRoundPending = (stored?.pendingGameIds || []).some(gameId => pendingGameIds.has(gameId));
  return {
    ready: pendingGameCount === 0,
    reason: pendingGameCount ? (savedRoundPending ? 'saved_round_settlement_pending' : 'game_normalization_pending') : null,
    gameCount: knownGameIds.size,
    pendingGameCount
  };
}

function missingRequiredScriptWithNoAlternatives(error, scriptName) {
  const expected = `requested X-Labs script was not referenced by the captured page [selector=${XLABS_SCRIPT_SELECTOR_VERSION}; requested=${scriptName}; available=none]`;
  return String(error?.message || '') === expected;
}

async function historicalStaticPageGap(env, parentSourceRecordId, scriptName, error, scope) {
  if (scope !== HISTORICAL_SCOPE || !missingRequiredScriptWithNoAlternatives(error, scriptName)) return null;
  let inspected;
  try {
    inspected = await inspectCapturedXlabs(env, parentSourceRecordId);
  } catch {
    return null;
  }
  const inspection = inspected?.inspection;
  const channels = Array.isArray(inspection?.candidateDataChannels) ? inspection.candidateDataChannels : [];
  const noDataChannel = channels.length === 1 && channels[0] === 'static_html_or_unknown';
  const noScriptTags = Number(inspection?.scripts?.total || 0) === 0;
  const noTables = Number(inspection?.counts?.tables || 0) === 0;
  const noIframes = Number(inspection?.counts?.iframes || 0) === 0;
  if (!noDataChannel || !noScriptTags || !noTables || !noIframes) return null;
  return {
    unavailable: true,
    unavailableReason: 'historical_static_page_without_supported_data_channel',
    selectorVersion: XLABS_SCRIPT_SELECTOR_VERSION
  };
}

async function ensureDateContext(env, date, options, counts, scope) {
  let parent = await latestSource(env, 'xlabs', `date:${date}`);
  if (!parent) {
    try {
      const captured = await captureXlabsDate(env, date, { fetchImpl: options.dateFetchImpl ?? options.fetchImpl });
      parent = { id: captured.sourceRecordId };
      counts.inserted += Number(!captured.reused);
      counts.skipped += Number(captured.reused);
    } catch (error) {
      if (error?.code === 'XLABS_NOT_FOUND') return { unavailable: true, unavailableReason: 'date_page_not_found' };
      throw error;
    }
  } else counts.skipped += 1;

  const captures = {};
  for (const scriptName of ['calculate.js', 'main.js']) {
    let script = await latestSource(env, 'xlabs_script', `${parent.id}:${scriptName}`);
    if (!script) {
      try {
        const captured = await captureReferencedXlabsScript(env, parent.id, scriptName, {
          fetchImpl: options.scriptFetchImpl ?? options.fetchImpl
        });
        script = { id: captured.sourceRecordId };
        counts.inserted += Number(!captured.reused);
        counts.skipped += Number(captured.reused);
      } catch (error) {
        const gap = await historicalStaticPageGap(env, parent.id, scriptName, error, scope);
        if (gap) return gap;
        throw error;
      }
    } else counts.skipped += 1;
    captures[scriptName] = script;
  }
  return { unavailable: false, calculateSourceRecordId: captures['calculate.js'].id };
}

async function sourceForRace(env, date, trackId, raceNumber) {
  return latestSource(env, 'xlabs_race_json', `${date}:${trackId}:${raceNumber}`);
}

async function recordUnavailableRace(env, job, leaseToken) {
  const nextIndex = job.next_race_index + 1;
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET next_race_index = ?, processed_races = processed_races + 1,
        unavailable_races = unavailable_races + 1, consecutive_errors = 0,
        last_error = NULL, retry_after = NULL, last_run_at = ?, lease_token = NULL, lease_until = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND lease_token = ?
  `).bind(nextIndex, new Date().toISOString(), job.id, leaseToken).run();
  if (Number(result.meta?.changes ?? 0) !== 1) throw new Error('X-Labs backfill lease was lost while recording unavailable race');
  return nextIndex;
}

async function recordCompletedRace(env, job, leaseToken, reused) {
  const nextIndex = job.next_race_index + 1;
  const result = await env.DB.prepare(`
    UPDATE xlabs_backfill_jobs
    SET next_race_index = ?, processed_races = processed_races + 1,
        reused_races = reused_races + ?, consecutive_errors = 0,
        last_error = NULL, retry_after = NULL, last_run_at = ?, lease_token = NULL, lease_until = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND lease_token = ?
  `).bind(nextIndex, Number(reused), new Date().toISOString(), job.id, leaseToken).run();
  if (Number(result.meta?.changes ?? 0) !== 1) throw new Error('X-Labs backfill lease was lost before checkpoint update');
  return nextIndex;
}

async function selectAutomaticJob(env) {
  return env.DB.prepare(`
    SELECT * FROM xlabs_backfill_jobs
    WHERE status = 'running' AND (retry_after IS NULL OR retry_after <= ?)
    ORDER BY CASE scope WHEN 'daily_v85_v86' THEN 0 ELSE 1 END,
             CASE scope WHEN 'daily_v85_v86' THEN next_date ELSE NULL END DESC,
             created_at
    LIMIT 1
  `).bind(new Date().toISOString()).first();
}

function sourceGapResult(run, job, race, source, nextIndex, sourceGap) {
  return {
    importRunId: run.id,
    jobId: job.id,
    scope: job.scope,
    status: 'running',
    checkpoint: { date: job.next_date, nextRaceIndex: nextIndex },
    raceId: race.race_id,
    sourceRecordId: source.id,
    sourceGap,
    unavailableRace: true,
    done: false
  };
}

export async function runXlabsBackfillStep(env, jobId = null, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!env.RAW_BUCKET?.get || !env.RAW_BUCKET?.put) throw new Error('RAW_BUCKET read/write access is not configured');
  const job = jobId ? await loadJob(env, jobId) : await selectAutomaticJob(env);
  if (!job) return { status: 'idle', done: true };
  if (job.status !== 'running') return { jobId: job.id, status: job.status, done: job.status === 'completed', reused: true };
  const leaseToken = await acquireLease(env, job);
  if (!leaseToken) return { jobId: job.id, status: 'busy', done: false, reused: true };

  const run = await startImportRun(env, 'xlabs_historical_backfill_step', {
    jobId: job.id,
    scope: job.scope,
    date: job.next_date,
    raceIndex: job.next_race_index,
    direction: 'newest_first',
    version: BACKFILL_VERSION
  });
  const counts = { inserted: 0, updated: 0, skipped: 0, errors: 0 };
  try {
    if (job.scope === HISTORICAL_SCOPE && !(await officialDateReady(env, job.next_date))) {
      const retryAfter = await deferJob(env, job, leaseToken, HISTORICAL_RETRY_DELAY_MS);
      await finishImportRun(env, run.id, counts);
      return {
        importRunId: run.id,
        jobId: job.id,
        scope: job.scope,
        status: 'waiting_for_official',
        retryAfter,
        checkpoint: { date: job.next_date, nextRaceIndex: job.next_race_index },
        done: false
      };
    }

    let dailyReadiness = null;
    if (job.scope === DAILY_SCOPE) {
      dailyReadiness = await dailyOfficialReadiness(env, job.next_date);
      if (!dailyReadiness.ready) {
        if (options.allowPrerequisiteExpiry !== false && dailyPrerequisiteExpired(job, options.now ?? Date.now())) {
          await completeExpiredDailyPrerequisite(env, job, leaseToken);
          await finishImportRun(env, run.id, counts);
          return {
            importRunId: run.id,
            jobId: job.id,
            scope: job.scope,
            status: 'completed',
            reason: dailyReadiness.reason,
            prerequisiteExpired: true,
            checkpoint: { date: addDays(job.next_date, -1), nextRaceIndex: 0 },
            done: true
          };
        }
        const retryAfter = await deferJob(env, job, leaseToken, DAILY_RETRY_DELAY_MS);
        await finishImportRun(env, run.id, counts);
        return {
          importRunId: run.id,
          jobId: job.id,
          scope: job.scope,
          status: 'waiting_for_official_live',
          reason: dailyReadiness.reason,
          gameCount: dailyReadiness.gameCount,
          pendingGameCount: dailyReadiness.pendingGameCount,
          retryAfter,
          checkpoint: { date: job.next_date, nextRaceIndex: job.next_race_index },
          done: false
        };
      }
      if (dailyReadiness.gameCount === 0) {
        const completed = await advanceDate(env, job, leaseToken);
        await finishImportRun(env, run.id, counts);
        return {
          importRunId: run.id,
          jobId: job.id,
          scope: job.scope,
          status: completed ? 'completed' : 'running',
          advancedDate: job.next_date,
          noScheduledGame: true,
          done: completed
        };
      }
    }

    const races = await racesForJobDate(env, job);
    if (job.scope === DAILY_SCOPE && dailyReadiness?.gameCount > 0 && races.length === 0) {
      throw new Error('normalized official rounds have no eligible linked race entries');
    }
    if (races.length === 0 || job.next_race_index >= races.length) {
      const completed = await advanceDate(env, job, leaseToken);
      await finishImportRun(env, run.id, counts);
      return {
        importRunId: run.id,
        jobId: job.id,
        scope: job.scope,
        status: completed ? 'completed' : 'running',
        advancedDate: job.next_date,
        done: completed
      };
    }

    const context = await ensureDateContext(env, job.next_date, options, counts, job.scope);
    if (context.unavailable) {
      const completed = await advanceDate(env, job, leaseToken, { unavailableDate: true });
      await finishImportRun(env, run.id, counts);
      return {
        importRunId: run.id,
        jobId: job.id,
        scope: job.scope,
        status: completed ? 'completed' : 'running',
        unavailableDate: job.next_date,
        unavailableReason: context.unavailableReason || 'unknown',
        done: completed
      };
    }

    const race = races[job.next_race_index];
    const trackId = Number(race.track_id);
    const raceNumber = Number(race.race_number);
    let source = await sourceForRace(env, job.next_date, trackId, raceNumber);
    let reused = Boolean(source?.quality_status === NORMALIZED_QUALITY);

    if (source?.quality_status === XLABS_SOURCE_GAP_QUALITY) {
      counts.skipped += 1;
      const nextIndex = await recordUnavailableRace(env, job, leaseToken);
      await finishImportRun(env, run.id, counts);
      return sourceGapResult(run, job, race, source, nextIndex, { qualityStatus: XLABS_SOURCE_GAP_QUALITY, gap: null, reused: true });
    }

    if (!source) {
      try {
        const captured = await captureXlabsRaceJson(env, context.calculateSourceRecordId, trackId, raceNumber, {
          fetchImpl: options.raceFetchImpl ?? options.fetchImpl,
          timeoutMs: options.timeoutMs
        });
        source = { id: captured.sourceRecordId, quality_status: captured.qualityStatus };
        counts.inserted += Number(!captured.reused);
        counts.skipped += Number(captured.reused);
      } catch (error) {
        if (error?.code === 'XLABS_NOT_FOUND') {
          const nextIndex = await recordUnavailableRace(env, job, leaseToken);
          await finishImportRun(env, run.id, counts);
          return {
            importRunId: run.id,
            jobId: job.id,
            scope: job.scope,
            status: 'running',
            checkpoint: { date: job.next_date, nextRaceIndex: nextIndex },
            raceId: race.race_id,
            unavailableRace: true,
            done: false
          };
        }
        throw error;
      }
    }

    if (source.quality_status !== NORMALIZED_QUALITY) {
      try {
        const normalized = await normalizeCapturedXlabsRace(env, source.id);
        counts.updated += 1;
        reused = normalized.counts.inserted === 0;
      } catch (error) {
        const gap = xlabsTelemetrySourceGap(error);
        if (!gap) throw error;
        const sourceGap = await markXlabsSourceGap(env, source.id, gap);
        counts.skipped += 1;
        const nextIndex = await recordUnavailableRace(env, job, leaseToken);
        await finishImportRun(env, run.id, counts);
        return sourceGapResult(run, job, race, source, nextIndex, sourceGap);
      }
    } else counts.skipped += 1;

    await ensureXlabsIntervalsForSource(env, source.id);
    await normalizeCapturedXlabsPositionReconstruction(env, source.id);

    const nextIndex = await recordCompletedRace(env, job, leaseToken, reused);
    await finishImportRun(env, run.id, counts);
    return {
      importRunId: run.id,
      jobId: job.id,
      scope: job.scope,
      status: 'running',
      checkpoint: { date: job.next_date, nextRaceIndex: nextIndex },
      raceId: race.race_id,
      sourceRecordId: source.id,
      reused,
      done: false
    };
  } catch (error) {
    counts.errors = 1;
    const retryDelayMs = sourceFailureRetryDelayMs(error);
    const retryAfter = retryDelayMs == null ? null : new Date(Date.now() + retryDelayMs).toISOString();
    await env.DB.prepare(`
      UPDATE xlabs_backfill_jobs
      SET consecutive_errors = consecutive_errors + 1,
          status = CASE WHEN consecutive_errors + 1 >= 3 THEN 'failed' ELSE 'running' END,
          last_error = ?, retry_after = ?, last_run_at = ?, lease_token = NULL, lease_until = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND lease_token = ?
    `).bind(String(error.message).slice(0, 1000), retryAfter, new Date().toISOString(), job.id, leaseToken).run();
    await finishImportRun(env, run.id, counts, error);
    throw error;
  }
}

export async function runXlabsBackfillBatch(env, jobId = null, options = {}) {
  const step = options.stepImpl || runXlabsBackfillStep;
  const results = [];
  for (let index = 0; index < MAX_XLABS_CHECKPOINTS_PER_BATCH; index += 1) {
    const result = await step(env, jobId, options);
    results.push(result);
    if (!result || result.done || result.status !== 'running') break;
  }
  const last = results.at(-1) || { status: 'idle', done: true };
  return {
    jobId: last.jobId || jobId || null,
    scope: last.scope || null,
    status: last.status,
    done: Boolean(last.done),
    stepCount: results.length,
    maxCheckpoints: MAX_XLABS_CHECKPOINTS_PER_BATCH,
    results
  };
}
