import { observeD1Operation } from './cost-safety.js';
import { expectedGameObservations } from './import/official-live-chunked.js';
import { normalizeNextPendingOfficialGame } from './import/official-live-scheduled.js';
import { syncHorseStartPointsPage } from './import/official-start-points.js';
import { SNAPSHOT_PAGE_MAX_FACTS, syncOfficialSnapshotPage } from './import/official-snapshots.js';
import { getAutomationControl } from './settings-drift.js';

// Four batches per invocation preserve the established Worker execution shape.
// Daily budgets include the primary, recovery, continuations and interrupted attempts.
export const NORMALIZATION_CONTINUATION_CRON = '*/5 6-10 * * *';
export const NORMALIZATION_CAPACITY = Object.freeze({ normal:64, maximum:96, perRun:4,
  rowsRead:5_000_000, rowsWritten:250_000, reserveReads:250_000, reserveWrites:10_000,
  maxRunMs:300_000, maxChunkMs:120_000, promotionPages:384, promotionPagesPerRun:8,
  snapshotFactsPerPage:SNAPSHOT_PAGE_MAX_FACTS });
const C = NORMALIZATION_CAPACITY;
const iso = n => new Date(n).toISOString();
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;

// At most one automatic or operator-triggered live normalization invocation.
// TTL exceeds the scheduled Worker execution window; never steal an active lease.
export async function withLiveNormalizationLease(env, action, now=Date.now) {
  const token=crypto.randomUUID(), at=now();
  const claim=await env.DB.prepare(`INSERT INTO morning_normalization_lease(id,token,until_at)
    VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,until_at=excluded.until_at
    WHERE morning_normalization_lease.until_at<=?`).bind(token,iso(at+25*60_000),iso(at)).run();
  if (Number(claim.meta?.changes)!==1) return {status:'busy',done:false,reason:'normalization_lease_active'};
  try { return await action(token); }
  finally { await env.DB.prepare('DELETE FROM morning_normalization_lease WHERE id=1 AND token=?').bind(token).run(); }
}

export async function recordMorningCapture(env, day, gameId, captured) {
  if (!captured?.sourceRecordId || !captured.fetchedAt || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  let coverage=null;
  if(captured.rawObjectKey) {
    const raw=await env.RAW_BUCKET.get(captured.rawObjectKey);
    if(!raw) throw new Error('morning capture raw object missing');
    const payload=JSON.parse(await raw.text()),gameType=gameId.split('_')[0];
    coverage={...expectedGameObservations(payload,gameType),poolTimestamp:typeof payload.pools?.[gameType]?.timestamp==='string'?payload.pools[gameType].timestamp:null};
  }
  await env.DB.prepare(`INSERT INTO morning_capture_receipts(day,game_id,source_record_id,fetched_at,coverage_json)
    VALUES(?,?,?,?,?) ON CONFLICT(day,game_id) DO UPDATE SET source_record_id=excluded.source_record_id,fetched_at=excluded.fetched_at,coverage_json=excluded.coverage_json
    WHERE excluded.fetched_at>=morning_capture_receipts.fetched_at`)
    .bind(day,gameId,captured.sourceRecordId,captured.fetchedAt,coverage?JSON.stringify(coverage):null).run();
}

// Source-specific receipts distinguish fetched, normalized and promoted data.
// Counts do not infer missing provider fields or the provider's market timestamp.
export async function readMorningFreshness(env, day) {
  const {results=[]}=await env.DB.prepare(`SELECT mr.game_id,mr.fetched_at,mr.coverage_json,s.quality_status,
    COALESCE(ns.status,'pending') AS normalize_status,
    hs.status AS start_points_status,ss.status AS snapshot_status
    FROM morning_capture_receipts mr JOIN source_records s ON s.id=mr.source_record_id
    LEFT JOIN official_live_normalization_state ns ON ns.source_record_id=mr.source_record_id
    LEFT JOIN horse_start_point_source_sync hs ON hs.source_record_id=mr.source_record_id
    LEFT JOIN official_snapshot_source_sync ss ON ss.source_record_id=mr.source_record_id
    WHERE mr.day=? ORDER BY mr.game_id`).bind(day).all();
  const captured=results.length;
  const normalized=results.filter(x=>x.quality_status==='normalized_verified_subset' && x.fetched_at.slice(0,10)===day).length;
  const startPoints=results.filter(x=>x.start_points_status==='complete').length;
  const snapshots=results.filter(x=>x.snapshot_status==='complete').length;
  const coverage=x=>{try{return JSON.parse(x.coverage_json||'null')}catch{return null}};
  const marketUnpublished=results.filter(x=>{const c=coverage(x);return c&&c.betting===0}).length;
  const oddsUnpublished=results.filter(x=>{const c=coverage(x);return c&&c.odds===0}).length;
  const marketPartial=results.filter(x=>{const c=coverage(x);return c&&c.betting>0&&c.betting<c.entries}).length;
  const todayMarketMissing=results.filter(x=>{const c=coverage(x);return x.game_id.includes('_'+day+'_')&&(!c||c.betting<c.entries||c.odds===0)}).length;
  const todayPoolStale=results.filter(x=>{const c=coverage(x),ts=Date.parse(c?.poolTimestamp||'');return x.game_id.includes('_'+day+'_')&&Number.isFinite(ts)&&ts<Date.parse(day+'T00:00:00Z')}).length;
  return {captured,normalized,startPoints,snapshots,marketUnpublished,oddsUnpublished,marketPartial,todayMarketMissing,todayPoolStale,
    pending:captured-normalized,sourceGaps:results.filter(x=>x.quality_status==='captured_source_gap'||x.normalize_status==='failed'||x.normalize_status==='source_gap').length,
    rounds:results.map(x=>({gameId:x.game_id,fetchedAt:x.fetched_at,normalized:x.quality_status==='normalized_verified_subset',startPoints:x.start_points_status||'pending',snapshots:x.snapshot_status||'pending',sourceCoverage:coverage(x)}))};
}

export async function readMorningNormalization(env, day) {
  const row=await env.DB.prepare('SELECT * FROM morning_normalization_daily WHERE day=?').bind(day).first();
  if (!row) return null;
  const freshness=await readMorningFreshness(env,day);
  return {day,batches:row.batches,promotionPages:row.promotion_pages,rowsRead:row.rows_read,rowsWritten:row.rows_written,
    reservedReads:row.reserved_reads,reservedWrites:row.reserved_writes,completedSources:row.completed_sources,
    sourceGaps:row.source_gaps,status:row.status,reason:row.stop_reason,promotionReason:row.promotion_reason,updatedAt:row.updated_at,freshness};
}

export async function runDailyLiveNormalization(env, scheduledTime, options={}) {
  const slot=iso(scheduledTime),day=slot.slice(0,10),now=options.clock||Date.now;
  const started=now(), continuation=options.continuation===true;
  const cap=continuation ? C.maximum : 8; // two existing morning slots maximum, even without analytics
  const maxRuns=C.perRun;
  const run=await withLiveNormalizationLease(env,async token=>{
    await env.DB.prepare('INSERT OR IGNORE INTO morning_normalization_daily(day) VALUES(?)').bind(day).run();
    const claimed=await env.DB.prepare(`UPDATE morning_normalization_daily SET last_slot=?, updated_at=?
      WHERE day=? AND (last_slot IS NULL OR last_slot<?)`).bind(slot,iso(now()),day,slot).run();
    if(Number(claimed.meta?.changes)!==1) return {runCount:0,maxRuns,finalStatus:'duplicate',pausedByBudget:false};
    let runCount=0, completedSources=0, sourceGaps=0, finalStatus='idle', reason=null;
    const spent={rowsRead:0,rowsWritten:0,durationMs:0};
    for(let i=0;i<maxRuns;i++) {
      if(now()-started>=C.maxRunMs-C.maxChunkMs) {reason='invocation_time';break;}
      if (!(await (options.automation||getAutomationControl)(env)).enabled) {reason='automation_paused';break;}
      const current=await env.DB.prepare('SELECT * FROM morning_normalization_daily WHERE day=?').bind(day).first();
      if(current.stop_reason==='abnormal_chunk') {reason='abnormal_chunk';break;}
      // 64 routine attempts; allow the final 32 only while verified same-morning
      // captures remain unnormalized. No expansion for old unrelated backlog.
      let limit=Math.min(C.normal,cap);
      if(continuation && current.batches>=C.normal && current.batches<C.maximum) {
        const freshness=await readMorningFreshness(env,day);
        if(freshness.pending>freshness.sourceGaps) limit=C.maximum;
      }
      if(current.batches>=limit) {reason='daily_batch_limit';break;}
      const reservation=await env.DB.prepare(`UPDATE morning_normalization_daily
        SET batches=batches+1,reserved_reads=reserved_reads+?,reserved_writes=reserved_writes+?,status='running',updated_at=?
        WHERE day=? AND batches<? AND rows_read+reserved_reads+?<=? AND rows_written+reserved_writes+?<=?
        AND EXISTS(SELECT 1 FROM morning_normalization_lease WHERE id=1 AND token=? AND until_at>?)`)
        .bind(C.reserveReads,C.reserveWrites,iso(now()),day,limit,C.reserveReads,C.rowsRead,C.reserveWrites,C.rowsWritten,token,iso(now())).run();
      if(Number(reservation.meta?.changes)!==1) {reason='daily_resource_budget';break;}
      let observed;
      try {
        observed=await observeD1Operation(env,'morning_cron:live_normalize_chunk',
          chunkEnv=>(options.normalize||normalizeNextPendingOfficialGame)(chunkEnv,{maxSteps:12}),
          {rowsRead:C.reserveReads,rowsWritten:C.reserveWrites,durationMs:C.maxChunkMs});
      } catch(error) {
        // Retain the reserved amount when the outcome is uncertain; a crash
        // cannot refund capacity. Distinguish a source error from missing data.
        const cost=error.costSafety?.metrics||{},extraRead=Math.max(0,(count(cost.rowsRead)||0)-C.reserveReads),extraWrite=Math.max(0,(count(cost.rowsWritten)||0)-C.reserveWrites);
        await env.DB.prepare(`UPDATE morning_normalization_daily SET status='failed',stop_reason=?,rows_read=rows_read+?,rows_written=rows_written+?,updated_at=? WHERE day=?`)
          .bind(extraRead||extraWrite?'abnormal_chunk':'chunk_failed',extraRead,extraWrite,iso(now()),day).run();
        throw error;
      }
      const metrics=observed.metrics, result=observed.value;
      const actualRead=count(metrics.rowsRead),actualWrite=count(metrics.rowsWritten);
      if(actualRead===null||actualWrite===null) {reason='abnormal_chunk';break;}
      runCount++;spent.rowsRead+=actualRead;spent.rowsWritten+=actualWrite;spent.durationMs+=metrics.durationMs;
      finalStatus=result?.status||'unknown';
      const completed=Number(finalStatus==='completed_source'),gap=Number(finalStatus==='source_gap');
      completedSources+=completed;sourceGaps+=gap;
      const abnormal=actualRead>C.reserveReads||actualWrite>C.reserveWrites;
      await env.DB.prepare(`UPDATE morning_normalization_daily SET rows_read=rows_read+?,rows_written=rows_written+?,
        reserved_reads=reserved_reads-?,reserved_writes=reserved_writes-?,completed_sources=completed_sources+?,source_gaps=source_gaps+?,
        status=?,stop_reason=?,updated_at=? WHERE day=? AND EXISTS(SELECT 1 FROM morning_normalization_lease WHERE id=1 AND token=?)`)
        .bind(actualRead,actualWrite,C.reserveReads,C.reserveWrites,completed,gap,finalStatus,abnormal?'abnormal_chunk':null,iso(now()),day,token).run();
      if(abnormal){reason='abnormal_chunk';break;}
      if(finalStatus==='idle') break;
      if(observed.safetyStop){reason='chunk_time';break;}
    }
    if(reason) await env.DB.prepare('UPDATE morning_normalization_daily SET status=?,stop_reason=?,updated_at=? WHERE day=? AND stop_reason IS NOT \'abnormal_chunk\'')
      .bind('paused',reason,iso(now()),day).run();
    return {runCount,maxRuns,completedSources,sourceGaps,finalStatus,pausedByBudget:Boolean(reason),reason,budgetMetrics:spent};
  },now);
  return run.status==='busy'?{runCount:0,maxRuns,finalStatus:'busy',pausedByBudget:true,reason:run.reason}:run;
}

// Keep current receipts first. Only the pressure-approved continuation may
// spend spare capacity on the previous three UTC capture days. Restrict
// recovery to the recorded game and source, never the latest version of it.
async function receiptTarget(env, day, { older=false, snapshotOnly=false }={}) {
  // CROSS JOIN pins the indexed receipt range before the source PK lookup.
  const firstDay=older ? iso(Date.parse(day)-3*86_400_000).slice(0,10) : day;
  const needsPoints="COALESCE(hs.status,'pending')<>'complete' AND COALESCE(hp.failures,0)<3";
  const needsSnapshots="COALESCE(ss.status,'pending')<>'complete' AND COALESCE(sp.failures,0)<3";
  return env.DB.prepare(`SELECT mr.source_record_id,
      CASE WHEN ${snapshotOnly?'0':needsPoints} THEN 'start_points' ELSE 'snapshots' END AS kind
    FROM morning_capture_receipts mr CROSS JOIN source_records sr ON sr.id=mr.source_record_id
    LEFT JOIN horse_start_point_source_sync hs ON hs.source_record_id=sr.id
    LEFT JOIN official_snapshot_source_sync ss ON ss.source_record_id=sr.id
    LEFT JOIN morning_promotion_progress hp ON hp.source_record_id=sr.id AND hp.kind='start_points'
    LEFT JOIN morning_promotion_progress sp ON sp.source_record_id=sr.id AND sp.kind='snapshots'
    WHERE mr.day>=? AND mr.day ${older?'<':'<='} ? AND sr.quality_status='normalized_verified_subset'
      AND sr.source_type='official_provider' AND sr.raw_object_key IS NOT NULL
      AND sr.external_id='game:'||mr.game_id AND sr.fetched_at=mr.fetched_at AND substr(sr.fetched_at,1,10)=mr.day
      AND sr.id NOT IN (SELECT j.game_source_record_id FROM v75_backfill_jobs j
        WHERE j.game_source_record_id IS NOT NULL AND j.status IN ('running','failed'))
      AND ((${snapshotOnly?'0':needsPoints}) OR (${needsSnapshots}))
    ORDER BY mr.day, CASE WHEN instr(mr.game_id,?)>0 THEN 0 ELSE 1 END,mr.game_id LIMIT 1`)
    .bind(firstDay,day,day).first();
}

// Preserve the original rolling 72h sweep for normalized games without a
// morning receipt. Never sweep calendar, race or other non-game payloads.
async function spareTarget(env, slot) {
  const day=slot.slice(0,10);
  const receipt=await receiptTarget(env,day,{older:true});
  if(receipt) return receipt;
  return env.DB.prepare(`SELECT sr.id AS source_record_id,'snapshots' AS kind
    FROM source_records sr
    LEFT JOIN official_snapshot_source_sync ss ON ss.source_record_id=sr.id
    LEFT JOIN morning_promotion_progress sp ON sp.source_record_id=sr.id AND sp.kind='snapshots'
    WHERE sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
      AND sr.raw_object_key IS NOT NULL AND sr.fetched_at>=? AND sr.fetched_at<=?
      AND sr.external_id GLOB 'game:*' AND COALESCE(sp.failures,0)<3
      AND (ss.source_record_id IS NULL OR (ss.status='failed' AND sp.failures>0))
      AND NOT EXISTS (SELECT 1 FROM morning_capture_receipts mr WHERE mr.day=substr(sr.fetched_at,1,10)
        AND mr.game_id=substr(sr.external_id,6) AND mr.source_record_id=sr.id)
      AND sr.id NOT IN (SELECT j.game_source_record_id FROM v75_backfill_jobs j
        WHERE j.game_source_record_id IS NOT NULL AND j.status IN ('running','failed'))
    ORDER BY sr.fetched_at,sr.id LIMIT 1`).bind(iso(Date.parse(slot)-3*86_400_000),slot).first();
}

export async function runMorningPromotions(env, scheduledTime, options={}) {
  const slot=iso(scheduledTime),day=slot.slice(0,10),now=options.clock||Date.now,started=now();
  const primary=options.primarySnapshot===true;
  const spare=!primary && options.allowSpare===true;
  if(spare && options.currentComplete && !(await spareTarget(env,slot)))
    return {skipped:true,reason:'normalization_and_promotions_idle'};
  return withLiveNormalizationLease(env,async token=>{
    // The primary orchestrator already claimed this slot for normalization.
    // Its durable stage checkpoint prevents redelivery. Never advance last_slot here.
    if(primary) {
      const row=await env.DB.prepare(`SELECT 1 AS allowed FROM morning_normalization_daily
        WHERE day=? AND last_slot=? AND stop_reason IS NOT 'abnormal_chunk'`).bind(day,slot).first();
      if(!row) return {skipped:true,reason:'promotion_slot_unavailable'};
    } else {
      const claimed=await env.DB.prepare(`UPDATE morning_normalization_daily SET last_slot=?,updated_at=?
        WHERE day=? AND (last_slot IS NULL OR last_slot<?) AND stop_reason IS NOT 'abnormal_chunk'`)
        .bind(slot,iso(now()),day,slot).run();
      if(Number(claimed.meta?.changes)!==1) return {skipped:true,reason:'promotion_slot_unavailable'};
    }
    let pages=0,reason=null;
    for(let i=0;i<(primary?1:C.promotionPagesPerRun);i++) {
      if(now()-started>=C.maxRunMs-C.maxChunkMs){reason='invocation_time';break;}
      if(!(await (options.automation||getAutomationControl)(env)).enabled){reason='automation_paused';break;}
      let target=await receiptTarget(env,day,{snapshotOnly:primary});
      if(!target && spare) {
        const f=await readMorningFreshness(env,day);
        if(f.pending<=f.sourceGaps && f.startPoints===f.normalized && f.snapshots===f.normalized)
          target=await spareTarget(env,slot);
        else {reason='current_capture_incomplete';break;}
      }
      if(!target){reason='promotion_queue_empty';break;}
      const reservation=await env.DB.prepare(`UPDATE morning_normalization_daily SET promotion_pages=promotion_pages+1,
        reserved_reads=reserved_reads+?,reserved_writes=reserved_writes+?,updated_at=? WHERE day=? AND promotion_pages<?
        AND rows_read+reserved_reads+?<=? AND rows_written+reserved_writes+?<=?
        AND EXISTS(SELECT 1 FROM morning_normalization_lease WHERE id=1 AND token=? AND until_at>?)`)
        .bind(C.reserveReads,C.reserveWrites,iso(now()),day,C.promotionPages,C.reserveReads,C.rowsRead,C.reserveWrites,C.rowsWritten,token,iso(now())).run();
      if(Number(reservation.meta?.changes)!==1){reason='daily_promotion_budget';break;}
      const id=target.source_record_id,kind=target.kind;
      const old=await env.DB.prepare('SELECT cursor,counts_json FROM morning_promotion_progress WHERE source_record_id=? AND kind=?').bind(id,kind).first();
      const cursor=old?.cursor||0;
      let observed;
      try {
        const counts=old?.counts_json?JSON.parse(old.counts_json):undefined;
        observed=await observeD1Operation(env,'morning_cron:promotion_page',async pageEnv=>kind==='start_points'
          ?(options.startPoints||syncHorseStartPointsPage)(pageEnv,id,{cursor})
          :(options.snapshots||syncOfficialSnapshotPage)(pageEnv,id,{cursor,counts,maxFacts:C.snapshotFactsPerPage}),
          {rowsRead:C.reserveReads,rowsWritten:C.reserveWrites,durationMs:C.maxChunkMs});
        const result=observed.value;
        if(!result || (!result.done && (!Number.isInteger(result.nextCursor)||result.nextCursor<=cursor))) throw new Error('promotion cursor did not advance');
        await env.DB.prepare(`INSERT INTO morning_promotion_progress(source_record_id,kind,cursor,counts_json,failures)
          VALUES(?,?,?,?,0) ON CONFLICT(source_record_id,kind) DO UPDATE SET cursor=excluded.cursor,counts_json=excluded.counts_json,failures=0`)
          .bind(id,kind,result.nextCursor??cursor,result.counts?JSON.stringify(result.counts):null).run();
        const m=observed.metrics,abnormal=m.rowsRead>C.reserveReads||m.rowsWritten>C.reserveWrites;
        await env.DB.prepare(`UPDATE morning_normalization_daily SET reserved_reads=reserved_reads-?,reserved_writes=reserved_writes-?,
          rows_read=rows_read+?,rows_written=rows_written+?,stop_reason=CASE WHEN ? THEN 'abnormal_chunk' ELSE stop_reason END,updated_at=? WHERE day=?`)
          .bind(C.reserveReads,C.reserveWrites,m.rowsRead,m.rowsWritten,Number(abnormal),iso(now()),day).run();
        pages++;
        if(abnormal||observed.safetyStop){reason=abnormal?'abnormal_chunk':'chunk_time';break;}
      } catch(error) {
        // A failed/uncertain page retains its reservation and cursor.
        await env.DB.prepare(`INSERT INTO morning_promotion_progress(source_record_id,kind,cursor,counts_json,failures)
          VALUES(?,?,?,?,1) ON CONFLICT(source_record_id,kind) DO UPDATE SET failures=failures+1`)
          .bind(id,kind,cursor,old?.counts_json??null).run();
        const cost=observed?.metrics||error.costSafety?.metrics||{},extraRead=Math.max(0,(count(cost.rowsRead)||0)-C.reserveReads),extraWrite=Math.max(0,(count(cost.rowsWritten)||0)-C.reserveWrites);
        if(extraRead||extraWrite) await env.DB.prepare(`UPDATE morning_normalization_daily SET stop_reason='abnormal_chunk',rows_read=rows_read+?,rows_written=rows_written+? WHERE day=?`).bind(extraRead,extraWrite,day).run();
        reason=extraRead||extraWrite?'abnormal_chunk':'promotion_page_failed';break;
      }
    }
    await env.DB.prepare('UPDATE morning_normalization_daily SET promotion_reason=?,updated_at=? WHERE day=?').bind(reason,iso(now()),day).run();
    return {pages,reason,freshness:await readMorningFreshness(env,day)};
  },now);
}
