import { captureCalendar, captureGame, validateGameId, validateIsoDate } from '../provider/official.js';
import { normalizeCapturedOfficialGameSequential } from './official-live-sequential.js';
import { markOfficialRaceSourceGap, officialGameSourceGap } from './official-source-gap.js';
import { finishImportRun, startImportRun } from './common.js';
import { getGameLegCount } from '../game-types.js';
import { classifyCalendarGameSport } from './official-sport.js';
import { captureRetryPlan, captureRetryScope, retryVerifiedGames, morningFailureReason, morningFailureCounts, morningStageError } from '../morning-recovery.js';

const DEFAULT_DAYS_AHEAD = 6;
const AUTO_NORMALIZE_SOURCE_TYPE = 'official_live_normalize_auto';
const MAX_AUTO_NORMALIZE_FAILURES = 3;
// GS75's ID has a 10-character prefix, V75/V86 a 9-character prefix.
const SOURCE_GAME_DATE_SQL = `(CASE WHEN substr(sr.external_id,1,10)='game:GS75_' THEN substr(sr.external_id,11,10) ELSE substr(sr.external_id,10,10) END)`;
const DEFAULT_NORMALIZE_STEPS_PER_RUN = 8;
const MAX_NORMALIZE_STEPS_PER_RUN = 12;

function dateFromInstant(value) {
  const instant = new Date(value ?? Date.now());
  if (Number.isNaN(instant.getTime())) throw new Error('scheduled time is invalid');
  return instant.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const value = new Date(`${validateIsoDate(date)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function scheduledLiveDates(scheduledTime, { includeToday = true, daysAhead = DEFAULT_DAYS_AHEAD } = {}) {
  const horizon = Number(daysAhead);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 14) throw new Error('daysAhead must be between 1 and 14');
  const today = dateFromInstant(scheduledTime);
  const firstOffset = includeToday ? 0 : 1;
  const dates = [];
  for (let offset = firstOffset; offset <= horizon; offset += 1) dates.push(addDays(today, offset));
  return dates;
}

function gameEntriesFromCalendar(payload, expectedDate, gameTypes, onSkip = () => {}) {
  const date = validateIsoDate(expectedDate);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.date !== date) {
    throw new Error('official calendar payload does not match the scheduled date');
  }
  if (!payload.games || typeof payload.games !== 'object' || Array.isArray(payload.games)) {
    throw new Error('official calendar payload games must be an object');
  }

  const ids = [];
  const seen = new Set();
  for (const gameType of gameTypes) {
    const games = payload.games[gameType];
    if (games == null) continue;
    if (!Array.isArray(games)) throw new Error(`official calendar ${gameType} games must be an array`);
    for (const game of games) {
      const id = typeof game?.id === 'string' ? game.id.trim() : '';
      const unpublishedScheduled = game?.status === 'scheduled' && !id && Array.isArray(game.races) && game.races.length === 0;
      if (unpublishedScheduled) continue;
      if (!new RegExp(`^${gameType}_${date}_[A-Za-z0-9_-]+$`).test(id)) {
        throw new Error(`official calendar ${gameType} game id does not match the scheduled date`);
      }
      validateGameId(id);
      const legCount = getGameLegCount(gameType);
      if (!Array.isArray(game.races) || game.races.length !== legCount || game.races.some((raceId) => typeof raceId !== 'string' || !raceId.startsWith(`${date}_`)) || new Set(game.races).size !== legCount) {
        throw new Error(`official calendar ${gameType} game must contain exactly ${legCount === 7 ? 'seven' : 'eight'} unique same-date race ids`);
      }
      if (!seen.has(id)) {
        seen.add(id);
        const check = classifyCalendarGameSport(payload, game);
        if (check.status === 'trot') ids.push({ id, raceIds: check.verifiedRaceIds });
        else onSkip(check.status);
      }
    }
  }
  return ids;
}

// A single existing calendar snapshot now supplies discipline proof for GS75 too.
const SCHEDULED_INGESTION_GAME_TYPES = Object.freeze(['V75', 'V86', 'GS75']);
const SUPPORTED_INGESTION_GAME_TYPES = Object.freeze(['V75', 'V85', 'V86', 'GS75']);

export function activeGameIdsFromCalendar(payload, expectedDate) {
  return gameEntriesFromCalendar(payload, expectedDate, SCHEDULED_INGESTION_GAME_TYPES).map(game => game.id);
}

export function supportedGameIdsFromCalendar(payload, expectedDate) {
  return gameEntriesFromCalendar(payload, expectedDate, SUPPORTED_INGESTION_GAME_TYPES).map(game => game.id);
}

// Retained for callers verifying archived rounds. Automatic collection uses
// activeGameIdsFromCalendar so paused V85 games are never newly tracked.
export const v85V86GameIdsFromCalendar = supportedGameIdsFromCalendar;

async function loadJsonObject(env, objectKey, label) {
  if (!env.RAW_BUCKET?.get) throw new Error('RAW_BUCKET read access is not configured');
  const object = await env.RAW_BUCKET.get(objectKey);
  if (!object) throw new Error(`${label} raw object was not found`);
  let payload;
  try { payload = JSON.parse(await object.text()); } catch { throw new Error(`${label} raw object is invalid JSON`); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error(`${label} payload must be an object`);
  return payload;
}

async function initializeNormalizationStateForCapture(env, captured, gameId) {
  if (!captured?.sourceRecordId || captured.reused) return;
  await env.DB.prepare(`
    INSERT INTO official_live_normalization_state
      (source_record_id, external_id, next_cursor, status)
    VALUES (?, ?, 0, 'running')
    ON CONFLICT(source_record_id) DO NOTHING
  `).bind(captured.sourceRecordId, `game:${gameId}`).run();
}

export async function captureUpcomingOfficialGames(env, scheduledTime, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!env.RAW_BUCKET?.get || !env.RAW_BUCKET?.put) throw new Error('RAW_BUCKET read/write access is not configured');
  const includeToday = options.includeToday !== false;
  const horizon = scheduledLiveDates(scheduledTime, { includeToday, daysAhead: options.daysAhead ?? DEFAULT_DAYS_AHEAD });
  const scope = captureRetryScope(horizon, options.retryPlan);
  const dates = horizon.filter(date => scope.has(date));
  const run = await startImportRun(env, 'official_live_scheduled_capture', {
    mode: includeToday ? 'morning' : 'evening',
    dates
  });
  const counts = { inserted: 0, updated: 0, skipped: 0, errors: 0 };
  const capturedGameIds = [];
  const sportSkips = { gallop: 0, unverified: 0 };
  const failures = [];

  for (const date of dates) {
    try {
      const calendar = await captureCalendar(env, date, { fetchImpl: options.fetchImpl });
      counts.inserted += Number(!calendar.reused);
      counts.skipped += Number(calendar.reused);
      const payload = await loadJsonObject(env, calendar.rawObjectKey, 'official calendar');
      const verified = gameEntriesFromCalendar(payload, date, SCHEDULED_INGESTION_GAME_TYPES, reason => {
        sportSkips[reason === 'gallop' ? 'gallop' : 'unverified'] += 1;
        counts.skipped += 1;
      });
      const { games, unresolved } = retryVerifiedGames(verified, scope.get(date));
      // Revalidate against the new calendar. A missing or no-longer-verified
      // target is not a successful retry and must not trigger a game fetch.
      for (const gameId of unresolved) {
        counts.errors += 1;
        failures.push({ date, gameId, reason: 'retry_target_unverified' });
      }
      for (const { id: gameId, raceIds } of games) {
        try {
          const game = await captureGame(env, gameId, {
            fetchImpl: options.fetchImpl, verifiedCalendarRaceIds: raceIds
          });
          counts.inserted += Number(!game.reused);
          counts.skipped += Number(game.reused);
          await initializeNormalizationStateForCapture(env, game, gameId);
          capturedGameIds.push(gameId);
          if (options.onCapture) await options.onCapture(gameId, game);
        } catch (error) {
          counts.errors += 1;
          failures.push({ date, gameId, reason: morningFailureReason(error) });
        }
      }
    } catch (error) {
      counts.errors += 1;
      failures.push({ date, reason: morningFailureReason(error) });
    }
  }

  const aggregateError = failures.length ? morningStageError(`${failures.length} scheduled live capture operation(s) failed`, {
    failureCounts: morningFailureCounts(failures.map(failure => failure.reason)),
    captureRetryPlan: captureRetryPlan(failures)
  }) : null;
  await finishImportRun(env, run.id, counts, aggregateError);
  if (aggregateError) throw aggregateError;
  return {
    importRunId: run.id,
    mode: includeToday ? 'morning' : 'evening',
    dates,
    capturedGameIds,
    skippedGallopRounds: sportSkips.gallop,
    skippedUnverifiedSportRounds: sportSkips.unverified,
    failureCount: 0,
    failures: []
  };
}

async function legacyNormalizationCursor(env, sourceId) {
  const { results } = await env.DB.prepare(`
    SELECT DISTINCT CAST(json_extract(metadata_json, '$.cursor') AS INTEGER) AS cursor
    FROM import_runs
    WHERE source_type = 'official_provider_normalize'
      AND status = 'success'
      AND json_extract(metadata_json, '$.stage') = 'entry'
      AND json_extract(metadata_json, '$.sourceRecordId') = ?
    ORDER BY cursor
  `).bind(sourceId).all();

  for (let index = 0; index < results.length; index += 1) {
    if (Number(results[index].cursor) !== index) {
      throw new Error('stored live normalization checkpoints are not contiguous');
    }
  }
  return results.length;
}

async function legacyAutoNormalizationFailureCount(env, sourceId) {
  const row = await env.DB.prepare(`
    SELECT COUNT(*) AS failure_count
    FROM import_runs
    WHERE source_type = 'official_live_normalize_auto'
      AND status = 'failed'
      AND json_extract(metadata_json, '$.sourceRecordId') = ?
  `).bind(sourceId).first();
  return Math.max(0, Number(row?.failure_count || 0));
}

export async function completedNormalizationCursor(env, sourceRecordId, externalIdValue = null) {
  if (!env.DB) throw new Error('DB is not configured');
  const sourceId = String(sourceRecordId || '').trim();
  if (!sourceId) throw new Error('source_record_id is required');

  const state = await env.DB.prepare(`
    SELECT next_cursor
    FROM official_live_normalization_state
    WHERE source_record_id = ?
    LIMIT 1
  `).bind(sourceId).first();
  if (state) return Number(state.next_cursor || 0);

  // Existing deployments may already have partial progress recorded in import_runs.
  // Validate that legacy audit history once before requiring source metadata so
  // the existing fail-closed contiguous-cursor guard remains authoritative.
  const cursor = await legacyNormalizationCursor(env, sourceId);
  const failureCount = await legacyAutoNormalizationFailureCount(env, sourceId);

  let externalId = String(externalIdValue || '').trim();
  if (!externalId) {
    const source = await env.DB.prepare('SELECT external_id FROM source_records WHERE id = ? LIMIT 1').bind(sourceId).first();
    externalId = String(source?.external_id || '').trim();
  }
  if (!externalId) return cursor;

  await env.DB.prepare(`
    INSERT INTO official_live_normalization_state
      (source_record_id, external_id, next_cursor, status, failure_count)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(source_record_id) DO NOTHING
  `).bind(
    sourceId,
    externalId,
    cursor,
    failureCount >= MAX_AUTO_NORMALIZE_FAILURES ? 'failed' : 'running',
    failureCount
  ).run();
  return cursor;
}

async function storeNormalizationProgress(env, source, {
  nextCursor,
  totalEntries = null,
  status = 'running',
  error = null
}) {
  const cursor = Number(nextCursor);
  if (!Number.isInteger(cursor) || cursor < 0) throw new Error('normalization state cursor is invalid');
  const total = totalEntries == null ? null : Number(totalEntries);
  if (total != null && (!Number.isInteger(total) || total < 0)) throw new Error('normalization state total is invalid');
  await env.DB.prepare(`
    INSERT INTO official_live_normalization_state
      (source_record_id, external_id, next_cursor, total_entries, status, failure_count, last_error)
    VALUES (?, ?, ?, ?, ?, 0, ?)
    ON CONFLICT(source_record_id) DO UPDATE SET
      external_id = excluded.external_id,
      next_cursor = excluded.next_cursor,
      total_entries = COALESCE(excluded.total_entries, official_live_normalization_state.total_entries),
      status = excluded.status,
      last_error = excluded.last_error,
      updated_at = CURRENT_TIMESTAMP
  `).bind(source.id, source.external_id, cursor, total, status, error == null ? null : String(error).slice(0, 500)).run();
}

async function recordNormalizationFailure(env, source, error) {
  await env.DB.prepare(`
    INSERT INTO official_live_normalization_state
      (source_record_id, external_id, next_cursor, status, failure_count, last_error)
    VALUES (?, ?, 0, 'running', 1, ?)
    ON CONFLICT(source_record_id) DO UPDATE SET
      failure_count = official_live_normalization_state.failure_count + 1,
      status = CASE WHEN official_live_normalization_state.failure_count + 1 >= ? THEN 'failed' ELSE 'running' END,
      last_error = excluded.last_error,
      updated_at = CURRENT_TIMESTAMP
  `).bind(source.id, source.external_id, String(error?.message || error).slice(0, 500), MAX_AUTO_NORMALIZE_FAILURES).run();
}

export async function selectPendingOfficialGameSource(env) {
  if (!env.DB) throw new Error('DB is not configured');
  const pending = await env.DB.prepare(`
    SELECT sr.id, sr.external_id, sr.fetched_at
    FROM source_records sr INDEXED BY idx_source_records_live_game_pending
    LEFT JOIN official_live_normalization_state ns ON ns.source_record_id = sr.id
    WHERE sr.source_type = 'official_provider'
      AND sr.quality_status IN ('captured_unmapped','captured_source_gap')
      AND (
        sr.quality_status = 'captured_unmapped'
        OR (
          sr.quality_status = 'captured_source_gap'
          AND json_extract(sr.metadata_json, '$.sourceGap.code') = 'missing_horse_identity'
        )
      )
      AND (substr(sr.external_id,1,9) IN ('game:V75_','game:V86_') OR substr(sr.external_id,1,10)='game:GS75_')
      AND ${SOURCE_GAME_DATE_SQL} >= date('now','-3 day')
      AND COALESCE(json_extract(sr.metadata_json, '$.normalizationOwner'),'') NOT IN ('post_race_settlement_final','v75_backfill')
      AND (
        COALESCE(ns.next_cursor,0) > 0
        OR NOT EXISTS (
        SELECT 1
        FROM source_records newer
        WHERE newer.source_type = sr.source_type
          AND newer.external_id = sr.external_id
          AND COALESCE(json_extract(newer.metadata_json, '$.normalizationOwner'),'') NOT IN ('post_race_settlement_final','v75_backfill')
          AND (
            newer.fetched_at > sr.fetched_at
            OR (newer.fetched_at = sr.fetched_at AND newer.id > sr.id)
          )
        )
      )
      AND COALESCE(ns.status, 'running') <> 'source_gap'
      AND (
        sr.quality_status = 'captured_source_gap'
        OR COALESCE(
          ns.failure_count,
          (
            SELECT COUNT(*)
            FROM import_runs ir
            WHERE ir.source_type = 'official_live_normalize_auto'
              AND ir.status = 'failed'
              AND json_extract(ir.metadata_json, '$.sourceRecordId') = sr.id
          ),
          0
        ) < ?
      )
    ORDER BY
      -- Today's races first, then future races, then expired rounds. Keep
      -- partially mapped sources first within each group so a round is not
      -- permanently partial when a new pool snapshot supersedes it.
      CASE WHEN ${SOURCE_GAME_DATE_SQL} = date('now') THEN 0 WHEN ${SOURCE_GAME_DATE_SQL} > date('now') THEN 1 ELSE 2 END,
      CASE WHEN COALESCE(ns.next_cursor,0) > 0 THEN 0 ELSE 1 END,
      -- First create new rounds, then finish incomplete rounds, then refresh
      -- already complete rounds. Existing partial sources with a cursor take
      -- precedence over all three categories (including newer captures).
      CASE
        WHEN NOT EXISTS (
          SELECT 1 FROM game_rounds gr WHERE gr.id = substr(sr.external_id, 6)
        ) THEN 0
        WHEN EXISTS (
          SELECT 1 FROM game_rounds gr
          WHERE gr.id = substr(sr.external_id, 6)
            AND (SELECT COUNT(*) FROM game_legs gl WHERE gl.game_round_id = gr.id)
              = CASE gr.game_type WHEN 'V75' THEN 7 WHEN 'V86' THEN 8 WHEN 'GS75' THEN 7 ELSE 0 END
        ) THEN 2
        ELSE 1
      END,
      CASE WHEN ${SOURCE_GAME_DATE_SQL} >= date('now') THEN ${SOURCE_GAME_DATE_SQL} END ASC,
      CASE WHEN ${SOURCE_GAME_DATE_SQL} < date('now') THEN ${SOURCE_GAME_DATE_SQL} END DESC,
      CASE WHEN COALESCE(ns.next_cursor,0)>0 THEN sr.fetched_at END ASC,
      sr.fetched_at DESC,
      sr.id DESC
    LIMIT 1
  `).bind(MAX_AUTO_NORMALIZE_FAILURES).first();
  return pending || null;
}

function normalizeStepLimit(value) {
  const limit = value == null ? DEFAULT_NORMALIZE_STEPS_PER_RUN : Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_NORMALIZE_STEPS_PER_RUN) {
    throw new Error(`maxSteps must be between 1 and ${MAX_NORMALIZE_STEPS_PER_RUN}`);
  }
  return limit;
}

export async function normalizeNextPendingOfficialGame(env, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const source = await selectPendingOfficialGameSource(env);
  if (!source) return { status: 'idle', done: true };

  const maxSteps = normalizeStepLimit(options.maxSteps);
  const initialCursor = await completedNormalizationCursor(env, source.id, source.external_id);
  let cursor = initialCursor;
  let normalized = null;
  let steps = 0;

  while (steps < maxSteps) {
    const run = await startImportRun(env, AUTO_NORMALIZE_SOURCE_TYPE, {
      sourceRecordId: source.id,
      externalId: source.external_id,
      cursor
    });
    const counts = { inserted: 0, updated: 0, skipped: 0, errors: 0 };
    try {
      normalized = await normalizeCapturedOfficialGameSequential(env, source.id, cursor);
      await finishImportRun(env, run.id, counts);
      steps += 1;

      if (normalized.done === true) {
        const totalEntries = Number(normalized.totalEntries ?? cursor);
        await storeNormalizationProgress(env, source, {
          nextCursor: Number.isInteger(totalEntries) && totalEntries >= 0 ? totalEntries : cursor,
          totalEntries: Number.isInteger(totalEntries) && totalEntries >= 0 ? totalEntries : null,
          status: 'completed'
        });
        return {
          status: 'completed_source',
          done: true,
          sourceRecordId: source.id,
          externalId: source.external_id,
          fetchedAt: source.fetched_at,
          cursor: initialCursor,
          nextCursor: null,
          steps,
          normalized
        };
      }

      const nextCursor = Number(normalized.nextCursor);
      if (!Number.isInteger(nextCursor) || nextCursor <= cursor) {
        throw new Error('live normalization did not advance its cursor');
      }
      cursor = nextCursor;
      await storeNormalizationProgress(env, source, {
        nextCursor: cursor,
        totalEntries: normalized.totalEntries,
        status: 'running'
      });
    } catch (error) {
      const gap = officialGameSourceGap(error);
      if (gap && cursor === 0) {
        const sourceGap = await markOfficialRaceSourceGap(env, source.id, gap);
        counts.skipped = 1;
        await finishImportRun(env, run.id, counts);
        await storeNormalizationProgress(env, source, { nextCursor: cursor, status: 'source_gap' });
        return {
          status: 'source_gap',
          done: true,
          sourceRecordId: source.id,
          externalId: source.external_id,
          fetchedAt: source.fetched_at,
          cursor: initialCursor,
          nextCursor: null,
          steps,
          sourceGap
        };
      }
      counts.errors = 1;
      await finishImportRun(env, run.id, counts, error);
      await recordNormalizationFailure(env, source, error);
      throw error;
    }
  }

  return {
    status: 'running_source',
    done: false,
    sourceRecordId: source.id,
    externalId: source.external_id,
    fetchedAt: source.fetched_at,
    cursor: initialCursor,
    nextCursor: cursor,
    steps,
    normalized
  };
}
