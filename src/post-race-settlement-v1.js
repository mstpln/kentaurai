import { getGameLegCount, getGameTypeConfig, gameLegCountSql, V75_RELAUNCH_DATE } from './game-types.js';
import { stableId } from './ids.js';
import { normalizeCapturedOfficialRace, officialRaceHasFinalResults } from './import/official-historical-race.js';
import { repairCapturedOfficialClosingMarket } from './import/official-live.js';
import { ensureXlabsDailyDateJob } from './import/xlabs-backfill.js';
import { captureGame, captureRace } from './provider/official.js';
import { getFinalGameResult, hasCompleteFinalGamePayouts, parseFinalGameResultPayload, persistFinalGameResult } from './game-final-result-v1.js';
import { swedenDateKey } from './statistics/core.js';
import { sourceFailureRetryDelayMs } from './provider/source-error.js';
import { verifiedOfficialRaceResultSql } from './official-result-provenance.js';

export const POST_RACE_SETTLEMENT_VERSION = 'post-race-settlement-v1';
export const POST_RACE_SETTLEMENT_DELAY_MINUTES = 45;
export const POST_RACE_NOT_FINAL_RETRY_MS = 5 * 60_000;
export const POST_RACE_DEFAULT_RETRY_MS = 10 * 60_000;
const LEASE_MS = 4 * 60_000;

function exactIso(value = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('settlement time is invalid');
  return date.toISOString();
}

function addMs(iso, ms) {
  return new Date(Date.parse(iso) + ms).toISOString();
}

async function eligibleRounds(env, nowIso, roundId = null) {
  const today = swedenDateKey(new Date(nowIso));
  const recentFrom = new Date(Date.parse(today + 'T12:00:00Z') - 3 * 24 * 60 * 60_000).toISOString().slice(0,10);
  const incompleteSevenLegPayouts = getGameTypeConfig('V75').payoutTiers.map(level => `NOT (
    COALESCE(json_type(gfr.payouts_json,'$.${level}.jackpot')='true',0)
    OR (COALESCE(json_type(gfr.payouts_json,'$.${level}.payoutSek') IN ('integer','real'),0)
        AND json_extract(gfr.payouts_json,'$.${level}.payoutSek')>=0)
  )`).join(' OR ');
  const { results } = await env.DB.prepare(`
    SELECT gr.id,gr.round_date,
      COALESCE(
        (SELECT MAX(r.scheduled_start_at)
         FROM game_legs gl JOIN races r ON r.id=gl.race_id
         WHERE gl.game_round_id=gr.id),
        gr.scheduled_start_at,
        gr.bet_stop_at
      ) AS last_known_start
    FROM game_rounds gr
    WHERE gr.game_type IN ('V75','V85','V86','GS75')
      AND (gr.game_type<>'V75' OR gr.round_date>='${V75_RELAUNCH_DATE}')
      AND (? IS NULL OR gr.id=?)
      AND (
        gr.id=?
        OR (gr.game_type IN ('V75','V86','GS75') AND gr.round_date>=?
          AND EXISTS (
            SELECT 1 FROM source_records sr INDEXED BY idx_source_records_unique_external
            WHERE sr.source_type='official_provider' AND sr.external_id='game:' || gr.id
              AND sr.quality_status='normalized_verified_subset'
              AND EXISTS (
                SELECT 1 FROM normalized_observations no
                WHERE no.entity_type='game_round' AND no.entity_id=gr.id
                  AND no.source_record_id=sr.id AND no.quality_status='normalized_verified_subset'
              )
          ))
        OR EXISTS (SELECT 1 FROM systems s WHERE s.game_round_id=gr.id)
        OR EXISTS (
          SELECT 1 FROM travdata_manual_systems tm
          WHERE tm.game_round_id=gr.id AND tm.deleted_at IS NULL
        )
      )
      AND (SELECT COUNT(*) FROM game_legs gl WHERE gl.game_round_id=gr.id)=${gameLegCountSql()}
      AND (
        (
          SELECT COUNT(*)
          FROM game_legs gl
          WHERE gl.game_round_id=gr.id
            AND (SELECT COUNT(*)
                 FROM race_entries re
                 JOIN race_results rr ON rr.race_entry_id=re.id AND rr.placing=1
                 WHERE re.race_id=gl.race_id
                   AND (gr.game_type NOT IN ('V75','GS75') OR (COALESCE(re.scratched,0)=0
                     AND ${verifiedOfficialRaceResultSql({resultAlias:'rr',raceIdSql:'gl.race_id',roundIdSql:'gr.id'})})))=1
            AND NOT EXISTS (SELECT 1 FROM race_entries active_entry
              WHERE active_entry.race_id=gl.race_id AND COALESCE(active_entry.scratched,0)=0
                AND NOT EXISTS (SELECT 1 FROM race_results active_result
                  WHERE active_result.race_entry_id=active_entry.id
                    AND (gr.game_type NOT IN ('V75','GS75') OR ${verifiedOfficialRaceResultSql({resultAlias:'active_result',raceIdSql:'gl.race_id',roundIdSql:'gr.id'})})))
        )<${gameLegCountSql()}
        OR NOT EXISTS (SELECT 1 FROM game_round_final_results gfr WHERE gfr.game_round_id=gr.id)
        OR (gr.game_type IN ('V75','GS75') AND EXISTS (
          SELECT 1 FROM game_round_final_results gfr WHERE gfr.game_round_id=gr.id
            AND CASE WHEN json_valid(gfr.payouts_json) THEN (${incompleteSevenLegPayouts}) ELSE 1 END
        ))
      )
      AND (
        gr.round_date<?
        OR (
          gr.round_date=?
          AND COALESCE(
            (SELECT MAX(r2.scheduled_start_at)
             FROM game_legs gl2 JOIN races r2 ON r2.id=gl2.race_id
             WHERE gl2.game_round_id=gr.id),
            gr.scheduled_start_at,
            gr.bet_stop_at
          ) IS NOT NULL
          AND datetime(COALESCE(
            (SELECT MAX(r3.scheduled_start_at)
             FROM game_legs gl3 JOIN races r3 ON r3.id=gl3.race_id
             WHERE gl3.game_round_id=gr.id),
            gr.scheduled_start_at,
            gr.bet_stop_at
          ), '+45 minutes')<=datetime(?)
        )
      )
    ORDER BY gr.round_date ASC,gr.id ASC
  `).bind(roundId,roundId,roundId,recentFrom,today,today,nowIso).all();
  return results || [];
}

export async function ensurePostRaceSettlementJobs(env, scheduledTime = Date.now(), { roundId = null } = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const nowIso = exactIso(scheduledTime);
  const rounds = await eligibleRounds(env, nowIso, roundId);
  let created = 0;
  for (const round of rounds) {
    const id = stableId('post-race-settlement', POST_RACE_SETTLEMENT_VERSION, round.id);
    const write = await env.DB.prepare(`
      INSERT OR IGNORE INTO post_race_settlement_jobs
        (id,game_round_id,status,settled_legs,next_check_at,started_at)
      VALUES (?,?,'pending',0,?,?)
    `).bind(id,round.id,nowIso,nowIso).run();
    created += Number(write.meta?.changes ?? 0);
    await env.DB.prepare(`
      UPDATE post_race_settlement_jobs
      SET status='pending',next_check_at=?,completed_at=NULL,updated_at=CURRENT_TIMESTAMP
      WHERE game_round_id=? AND status='completed'
    `).bind(nowIso,round.id).run();
  }
  return { version:POST_RACE_SETTLEMENT_VERSION, eligible:rounds.length, created };
}

async function roundState(env, roundId) {
  const { results } = await env.DB.prepare(`
    SELECT gl.leg_number,gl.race_id,r.race_date,r.scheduled_start_at,gr.game_type,
      (SELECT COUNT(*)
       FROM race_entries re
       JOIN race_results rr ON rr.race_entry_id=re.id AND rr.placing=1
       WHERE re.race_id=gl.race_id
         AND (gr.game_type NOT IN ('V75','GS75') OR (COALESCE(re.scratched,0)=0
           AND ${verifiedOfficialRaceResultSql({resultAlias:'rr',raceIdSql:'gl.race_id',roundIdSql:'gr.id'})}))) AS winner_count,
      (SELECT COUNT(*) FROM race_entries active_entry
       WHERE active_entry.race_id=gl.race_id AND COALESCE(active_entry.scratched,0)=0
         AND NOT EXISTS (SELECT 1 FROM race_results active_result
           WHERE active_result.race_entry_id=active_entry.id
             AND (gr.game_type NOT IN ('V75','GS75') OR ${verifiedOfficialRaceResultSql({resultAlias:'active_result',raceIdSql:'gl.race_id',roundIdSql:'gr.id'})}))) AS missing_result_count
    FROM game_legs gl
    JOIN game_rounds gr ON gr.id=gl.game_round_id
    JOIN races r ON r.id=gl.race_id
    WHERE gl.game_round_id=?
    ORDER BY gl.leg_number
  `).bind(roundId).all();
  const expectedLegs = getGameLegCount(results?.[0]?.game_type);
  if (!expectedLegs || results.length !== expectedLegs || results.some((row, index) => Number(row.leg_number) !== index + 1)) {
    throw new Error(`round ${roundId} does not have exactly ${expectedLegs || 'the required'} ordered legs`);
  }
  return results.map(row=>({
    legNumber:Number(row.leg_number),
    raceId:row.race_id,
    raceDate:row.race_date,
    scheduledStartAt:row.scheduled_start_at || null,
    winnerCount:Number(row.winner_count || 0),
    missingResultCount:Number(row.missing_result_count || 0)
  }));
}

function legComplete(leg) {
  return leg.winnerCount===1 && leg.missingResultCount===0;
}

async function selectJob(env, roundId, nowIso) {
  const filter = roundId ? 'AND j.game_round_id=?' : '';
  const sql = `
    SELECT j.*,gr.round_date
    FROM post_race_settlement_jobs j
    JOIN game_rounds gr ON gr.id=j.game_round_id
    WHERE j.status IN ('pending','waiting')
      AND (gr.game_type<>'V75' OR gr.round_date>='${V75_RELAUNCH_DATE}')
      AND (j.next_check_at IS NULL OR j.next_check_at<=?)
      AND (j.lease_until IS NULL OR j.lease_until<?)
      ${filter}
    ORDER BY gr.round_date DESC,j.created_at ASC,j.id ASC
    LIMIT 1
  `;
  return roundId
    ? env.DB.prepare(sql).bind(nowIso,nowIso,roundId).first()
    : env.DB.prepare(sql).bind(nowIso,nowIso).first();
}

async function acquireLease(env, job, nowIso) {
  const token = crypto.randomUUID();
  const result = await env.DB.prepare(`
    UPDATE post_race_settlement_jobs
    SET lease_token=?,lease_until=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND status IN ('pending','waiting')
      AND (lease_until IS NULL OR lease_until<?)
  `).bind(token,addMs(nowIso,LEASE_MS),job.id,nowIso).run();
  return Number(result.meta?.changes ?? 0)===1 ? token : null;
}

async function releaseWaiting(env, job, token, settledLegs, nowIso, delayMs, message = null) {
  const result = await env.DB.prepare(`
    UPDATE post_race_settlement_jobs
    SET status='waiting',settled_legs=?,attempt_count=attempt_count+1,
        next_check_at=?,last_error=?,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND lease_token=?
  `).bind(settledLegs,addMs(nowIso,delayMs),message,job.id,token).run();
  if (Number(result.meta?.changes ?? 0)!==1) throw new Error('post-race settlement lease was lost while waiting');
}

async function releasePending(env, job, token, settledLegs, nowIso) {
  const result = await env.DB.prepare(`
    UPDATE post_race_settlement_jobs
    SET status='pending',settled_legs=?,attempt_count=attempt_count+1,
        next_check_at=?,last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND lease_token=?
  `).bind(settledLegs,nowIso,job.id,token).run();
  if (Number(result.meta?.changes ?? 0)!==1) throw new Error('post-race settlement lease was lost while checkpointing');
}

async function markManualReview(env, job, token, settledLegs, message) {
  const result = await env.DB.prepare(`
    UPDATE post_race_settlement_jobs
    SET status='manual_review',settled_legs=?,attempt_count=attempt_count+1,
        next_check_at=NULL,last_error=?,lease_token=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND lease_token=?
  `).bind(settledLegs,message,job.id,token).run();
  if (Number(result.meta?.changes ?? 0)!==1) throw new Error('post-race settlement lease was lost while marking manual review');
}

async function markCompleted(env, job, token, roundDate, nowIso, legCount) {
  const xlabsJob = await ensureXlabsDailyDateJob(env, roundDate);
  const result = await env.DB.prepare(`
    UPDATE post_race_settlement_jobs
    SET status='completed',settled_legs=?,attempt_count=attempt_count+1,
        next_check_at=NULL,last_error=NULL,lease_token=NULL,lease_until=NULL,
        completed_at=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND lease_token=?
  `).bind(legCount,nowIso,job.id,token).run();
  if (Number(result.meta?.changes ?? 0)!==1) throw new Error('post-race settlement lease was lost while completing');
  return xlabsJob;
}

async function readCapturedJson(env, rawObjectKey, label='post-race') {
  const object = await env.RAW_BUCKET?.get?.(rawObjectKey);
  if (!object) throw new Error(`captured ${label} raw object was not found`);
  let payload;
  try { payload=JSON.parse(await object.text()); }
  catch { throw new Error(`captured ${label} raw object is invalid JSON`); }
  return payload;
}

async function finalizeRoundGame(env, roundId, options = {}) {
  const existing = await getFinalGameResult(env, roundId);
  if (existing && (!['V75','GS75'].includes(existing.gameType) || hasCompleteFinalGamePayouts(existing))) {
    return { ready:true, reused:true, finalResult:existing };
  }
  // Existing normalized game legs are a cached calendar-verified sport proof.
  // Reuse them rather than issuing another calendar API request at settlement.
  const { results: verifiedLegs } = await env.DB.prepare(
    'SELECT race_id FROM game_legs WHERE game_round_id=? ORDER BY leg_number'
  ).bind(roundId).all();
  const captured = await captureGame(env, roundId, {
    fetchImpl:options.fetchImpl,
    verifiedCalendarRaceIds: verifiedLegs.map(leg => leg.race_id),
    metadata:{ normalizationOwner:'post_race_settlement_final' }
  });
  const payload = await readCapturedJson(env, captured.rawObjectKey, 'final game');
  const parsed = parseFinalGameResultPayload(payload);
  if (!parsed.ready) {
    return { ready:false, reused:false, sourceRecordId:captured.sourceRecordId, status:parsed.status, reason:parsed.reason || null };
  }

  const closingMarket = await repairCapturedOfficialClosingMarket(env, captured.sourceRecordId);
  if (!closingMarket.complete) {
    throw new Error('closing_market_manual_review: final game closing market could not be matched completely');
  }

  const source = await env.DB.prepare('SELECT fetched_at FROM source_records WHERE id=? LIMIT 1')
    .bind(captured.sourceRecordId).first();
  const finalResult = await persistFinalGameResult(env, payload, {
    sourceRecordId:captured.sourceRecordId,
    capturedAt:source?.fetched_at || new Date().toISOString()
  });
  await env.DB.prepare(`
    UPDATE source_records
    SET quality_status='normalized_verified_subset'
    WHERE id=? AND source_type='official_provider'
  `).bind(captured.sourceRecordId).run();
  return {
    ready:true,
    reused:false,
    sourceRecordId:captured.sourceRecordId,
    closingMarket,
    finalResult
  };
}

export async function getPostRaceSettlementJob(env, roundId) {
  const id=String(roundId || '').trim();
  if (!id) throw new Error('round_id is required');
  const row=await env.DB.prepare(`
    SELECT id,game_round_id,status,settled_legs,attempt_count,next_check_at,last_error,
           started_at,completed_at,created_at,updated_at
    FROM post_race_settlement_jobs
    WHERE game_round_id=?
    LIMIT 1
  `).bind(id).first();
  return row || null;
}

export async function runNextPostRaceSettlement(env, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!env.RAW_BUCKET?.get || !env.RAW_BUCKET?.put) throw new Error('RAW_BUCKET read/write access is not configured');
  const nowIso=exactIso(options.now ?? Date.now());
  await ensurePostRaceSettlementJobs(env, nowIso, { roundId: options.roundId == null ? null : String(options.roundId).trim() });

  const requestedRoundId=options.roundId == null ? null : String(options.roundId).trim();
  const existing=requestedRoundId ? await getPostRaceSettlementJob(env, requestedRoundId) : null;
  if (existing?.status==='completed' || existing?.status==='manual_review') {
    return { status:existing.status,roundId:requestedRoundId,settledLegs:Number(existing.settled_legs || 0),reused:true };
  }

  const job=await selectJob(env,requestedRoundId,nowIso);
  if (!job) return { status:'idle',roundId:requestedRoundId,settledLegs:0 };
  const token=await acquireLease(env,job,nowIso);
  if (!token) return { status:'busy',roundId:job.game_round_id,settledLegs:Number(job.settled_legs || 0) };

  try {
    let state=await roundState(env,job.game_round_id);
    const expectedLegs=state.length;
    const ambiguous=state.find(leg=>leg.winnerCount>1);
    if (ambiguous) {
      const settled=state.filter(legComplete).length;
      const message=`leg ${ambiguous.legNumber} has ambiguous factual winners`;
      await markManualReview(env,job,token,settled,message);
      return { status:'manual_review',roundId:job.game_round_id,settledLegs:settled,legNumber:ambiguous.legNumber,reason:'ambiguous_winner' };
    }

    let settled=state.filter(legComplete).length;
    if (settled===expectedLegs) {
      const finalGame=await finalizeRoundGame(env,job.game_round_id,options);
      if (!finalGame.ready) {
        await releaseWaiting(env,job,token,expectedLegs,nowIso,POST_RACE_NOT_FINAL_RETRY_MS,'official game results are not final');
        return { status:'waiting',roundId:job.game_round_id,settledLegs:expectedLegs,nextCheckAt:addMs(nowIso,POST_RACE_NOT_FINAL_RETRY_MS),reason:finalGame.reason || 'game_results_not_final' };
      }
      const xlabsJob=await markCompleted(env,job,token,job.round_date,nowIso,expectedLegs);
      return { status:'completed',roundId:job.game_round_id,settledLegs:expectedLegs,xlabsJobId:xlabsJob.id || null,reused:finalGame.reused,finalGameSourceRecordId:finalGame.sourceRecordId || finalGame.finalResult?.sourceRecordId || null };
    }

    const target=state.find(leg=>!legComplete(leg));
    const captured=await captureRace(env,target.raceId,{
      fetchImpl:options.fetchImpl, verifiedCalendarRaceId:target.raceId
    });
    const payload=await readCapturedJson(env,captured.rawObjectKey,'post-race');
    if (!officialRaceHasFinalResults(payload)) {
      await releaseWaiting(env,job,token,settled,nowIso,POST_RACE_NOT_FINAL_RETRY_MS,'official race results are not final');
      return {
        status:'waiting',
        roundId:job.game_round_id,
        legNumber:target.legNumber,
        raceId:target.raceId,
        settledLegs:settled,
        nextCheckAt:addMs(nowIso,POST_RACE_NOT_FINAL_RETRY_MS),
        reason:'results_not_final'
      };
    }

    await normalizeCapturedOfficialRace(env,captured.sourceRecordId);
    state=await roundState(env,job.game_round_id);
    const afterAmbiguous=state.find(leg=>leg.winnerCount>1);
    if (afterAmbiguous) {
      settled=state.filter(legComplete).length;
      const message=`leg ${afterAmbiguous.legNumber} has ambiguous factual winners`;
      await markManualReview(env,job,token,settled,message);
      return { status:'manual_review',roundId:job.game_round_id,settledLegs:settled,legNumber:afterAmbiguous.legNumber,reason:'ambiguous_winner' };
    }

    settled=state.filter(legComplete).length;
    const normalizedTarget=state.find(leg=>leg.legNumber===target.legNumber);
    if (!normalizedTarget || !legComplete(normalizedTarget)) {
      const missingWinner=normalizedTarget?.winnerCount===0;
      const message=missingWinner
        ? `leg ${target.legNumber} has final official results but no unique factual winner`
        : `leg ${target.legNumber} is missing factual results for active entries`;
      await markManualReview(env,job,token,settled,message);
      return {
        status:'manual_review',
        roundId:job.game_round_id,
        settledLegs:settled,
        legNumber:target.legNumber,
        raceId:target.raceId,
        sourceRecordId:captured.sourceRecordId,
        reason:missingWinner?'missing_unique_winner':'missing_active_entry_results'
      };
    }
    if (settled===expectedLegs) {
      const finalGame=await finalizeRoundGame(env,job.game_round_id,options);
      if (!finalGame.ready) {
        await releaseWaiting(env,job,token,expectedLegs,nowIso,POST_RACE_NOT_FINAL_RETRY_MS,'official game results are not final');
        return { status:'waiting',roundId:job.game_round_id,settledLegs:expectedLegs,nextCheckAt:addMs(nowIso,POST_RACE_NOT_FINAL_RETRY_MS),reason:finalGame.reason || 'game_results_not_final' };
      }
      const xlabsJob=await markCompleted(env,job,token,job.round_date,nowIso,expectedLegs);
      return {
        status:'completed',
        roundId:job.game_round_id,
        legNumber:target.legNumber,
        raceId:target.raceId,
        settledLegs:expectedLegs,
        sourceRecordId:captured.sourceRecordId,
        finalGameSourceRecordId:finalGame.sourceRecordId || finalGame.finalResult?.sourceRecordId || null,
        xlabsJobId:xlabsJob.id || null
      };
    }

    await releasePending(env,job,token,settled,nowIso);
    return {
      status:'running',
      roundId:job.game_round_id,
      legNumber:target.legNumber,
      raceId:target.raceId,
      settledLegs:settled,
      sourceRecordId:captured.sourceRecordId
    };
  } catch (error) {
    const retry=sourceFailureRetryDelayMs(error) ?? POST_RACE_DEFAULT_RETRY_MS;
    const state=await roundState(env,job.game_round_id).catch(()=>[]);
    const settled=Array.isArray(state) ? state.filter(legComplete).length : Number(job.settled_legs || 0);
    await releaseWaiting(env,job,token,settled,nowIso,retry,String(error.message).slice(0,1000));
    throw error;
  }
}


export async function runPostRaceSettlementBatch(env, options = {}) {
  const maxSteps = options.maxSteps == null ? 3 : Number(options.maxSteps);
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 3) throw new Error('maxSteps must be between 1 and 3');
  const results = [];
  for (let index = 0; index < maxSteps; index += 1) {
    const result = await runNextPostRaceSettlement(env, options);
    results.push(result);
    if (!result || ['idle','busy','waiting','manual_review','completed'].includes(result.status)) break;
  }
  const last = results.at(-1) || { status:'idle',settledLegs:0 };
  return {
    status:last.status,
    roundId:last.roundId || options.roundId || null,
    settledLegs:Number(last.settledLegs || 0),
    stepCount:results.length,
    maxSteps,
    results
  };
}
