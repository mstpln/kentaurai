import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { NORMALIZATION_CAPACITY as C, NORMALIZATION_CONTINUATION_CRON, runDailyLiveNormalization, readMorningFreshness, readMorningNormalization, recordMorningCapture, runMorningPromotions, withLiveNormalizationLease } from '../src/morning-normalization.js';
import { handleScheduled } from '../src/index.js';
import { guardedScheduledFetch, SCHEDULED_PROVIDER_LIMITS } from '../src/provider/scheduled-guard.js';
import { expectedGameObservations } from '../src/import/official-live-chunked.js';
const DAY='2099-01-15',START=Date.parse(DAY+'T05:15:00Z');
const opts={clock:()=>START,automation:async()=>({enabled:true}),normalize:async(_env,o)=>{assert.equal(o.maxSteps,12);return {status:'running_source'};}};
function seedReceipt(db,id='src_a',day=DAY,quality='captured_unmapped') {
  const game='V75_'+day+'_44_1';
  db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,raw_object_key,quality_status)
    VALUES(?,'official_provider',?,?,?,?)`).run(id,'game:'+game,day+'T05:15:00Z','raw/'+id,quality);
  db.prepare('INSERT INTO morning_capture_receipts(day,game_id,source_record_id,fetched_at) VALUES(?,?,?,?)').run(day,game,id,day+'T05:15:00Z');
  return game;
}
function morningCheckpoint(db,pressure,day=DAY) {
  db.prepare(`INSERT INTO import_runs(id,source_type,started_at,status,metadata_json) VALUES(?,'scheduled_orchestrator',?,'success',?)`)
    .run('cron_'+day.replaceAll('-',''),day+'T05:15:00Z',JSON.stringify({checkpointAt:day+'T05:20:00Z',usagePressure:{day,...pressure}}));
}

test('primary and recovery share a day budget; duplicate and out-of-order slots do not spend it twice',async()=>{
  const {env,db}=createTestEnv();let calls=0;
  const normalize=async()=>{calls++;return {status:'running_source'}};
  const primary=await runDailyLiveNormalization(env,START,{...opts,normalize});assert.equal(primary.runCount,4);
  await runDailyLiveNormalization(env,START,{...opts,normalize});assert.equal(calls,4);
  await runDailyLiveNormalization(env,START+30*60_000,{...opts,normalize});assert.equal(calls,8);
  await runDailyLiveNormalization(env,START+15*60_000,{...opts,normalize});assert.equal(calls,8);
  assert.equal(db.prepare('SELECT batches FROM morning_normalization_daily').get().batches,8);
});

test('64 routine batch cap and 96 only for unfinished current morning captures',async()=>{
  const {env,db}=createTestEnv();
  db.prepare('INSERT INTO morning_normalization_daily(day,batches) VALUES(?,63)').run(DAY);
  const normal=await runDailyLiveNormalization(env,START,{...opts,continuation:true});assert.equal(normal.runCount,1);
  assert.equal(normal.reason,'daily_batch_limit');
  seedReceipt(db);
  for(let i=1;i<=10;i++) await runDailyLiveNormalization(env,START+i*300_000,{...opts,continuation:true});
  assert.equal(db.prepare('SELECT batches FROM morning_normalization_daily').get().batches,C.maximum);
  // New UTC day has an independent cap, no accidental accumulation.
  await runDailyLiveNormalization(env,START+86_400_000,opts);
  assert.equal(db.prepare('SELECT batches FROM morning_normalization_daily ORDER BY day DESC LIMIT 1').get().batches,4);
});

test('an interrupted batch retains its cost reservation and is not replayed for the same delivery',async()=>{
  const {env,db}=createTestEnv();let calls=0;
  const normalize=async()=>{calls++;throw Error('interrupted')};
  await assert.rejects(runDailyLiveNormalization(env,START,{...opts,normalize}),/interrupted/);
  await runDailyLiveNormalization(env,START,{...opts,normalize});assert.equal(calls,1);
  const row=db.prepare('SELECT * FROM morning_normalization_daily').get();
  assert.equal(row.batches,1);assert.equal(row.reserved_reads,C.reserveReads);assert.equal(row.reserved_writes,C.reserveWrites);
  db.prepare('UPDATE morning_normalization_daily SET rows_read=?').run(C.rowsRead-C.reserveReads+1);
  const result=await runDailyLiveNormalization(env,START+300_000,{...opts,continuation:true});
  assert.equal(result.runCount,0);assert.equal(result.reason,'daily_resource_budget');
});

test('global lease denies overlapping normalizations and releases on failure',async()=>{
  const {env,db}=createTestEnv();let release,entered;
  const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
  const active=withLiveNormalizationLease(env,async()=>{entered();await gate;throw Error('fail')});
  await ready;
  const denied=await withLiveNormalizationLease(env,async()=>assert.fail('concurrent work'));
  assert.equal(denied.status,'busy');release();await assert.rejects(active,/fail/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM morning_normalization_lease').get().n,0);
});

test('continuation fails closed without verified account usage; a delayed reading is retried once',async()=>{
  const {env,db}=createTestEnv();morningCheckpoint(db,{level:'unknown',allowExpansion:false});let checks=0;
  const getUsage=async()=>{checks++;return {available:false}};
  for(let i=0;i<2;i++){
    const result=await handleScheduled({cron:NORMALIZATION_CONTINUATION_CRON,scheduledTime:START+(45+i*5)*60_000},env,{getUsage,normalizationOptions:{normalize:async()=>assert.fail('no work')}});
    assert.equal(result.reason,'usage_expansion_not_verified');
  }
  assert.equal(checks,1);assert.equal(db.prepare('SELECT batches FROM morning_normalization_daily').get().batches,0);
});

test('continuation only invokes local normalizer, not any provider or downstream ingestion stage',async()=>{
  const {env,db}=createTestEnv();morningCheckpoint(db,{level:'normal',allowExpansion:true});let calls=0;
  const result=await handleScheduled({cron:NORMALIZATION_CONTINUATION_CRON,scheduledTime:START+45*60_000},env,{
    normalizationOptions:{normalize:async()=>{calls++;return {status:'running_source'}}},getUsage:async()=>assert.fail('unnecessary analytics'),
    stageActions:Object.fromEntries(['live_capture_morning','official_daily_incremental','xlabs_daily_incremental'].map(k=>[k,()=>assert.fail('provider stage')]))});
  assert.equal(result.runCount,4);assert.equal(calls,4);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scheduled_provider_guard').get().n,0);
});

test('promotion pages resume a cursor and cannot mark failed or absent data as complete',async()=>{
  const {env,db}=createTestEnv();seedReceipt(db,'src_a',DAY,'normalized_verified_subset');
  db.prepare("INSERT INTO morning_normalization_daily(day,status) VALUES(?,'idle')").run(DAY);
  let cursors=[];
  const startPoints=async(_env,id,{cursor})=>{cursors.push(cursor);if(cursor===1)throw Error('interrupted');return {done:false,nextCursor:1}};
  await runMorningPromotions(env,START,{...opts,startPoints});
  assert.deepEqual(cursors,[0,1]);assert.equal((await readMorningFreshness(env,DAY)).startPoints,0);
  await runMorningPromotions(env,START+300_000,{...opts,startPoints:async(_env,id,{cursor})=>{
    assert.equal(cursor,1);db.prepare("INSERT INTO horse_start_point_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);return {done:true,nextCursor:2};
  },snapshots:async(_env,id)=>{db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);return {done:true,nextCursor:1,counts:{}}}});
  const f=await readMorningFreshness(env,DAY);assert.equal(f.startPoints,1);assert.equal(f.snapshots,1);
  const d=await readMorningNormalization(env,DAY);assert.equal(d.promotionPages,4);assert.equal(d.reservedWrites,C.reserveWrites);
});

test('provider guard counts actual requests, observes Retry-After and isolates providers',async()=>{
  const {env,db}=createTestEnv();env.SCHEDULED_PROVIDER_GUARD=true;let official=0,xlabs=0;
  const a=guardedScheduledFetch(env,'official',async()=>{official++;return new Response('',{status:429,headers:{'retry-after':'120'}})});
  const b=guardedScheduledFetch(env,'xlabs',async()=>{xlabs++;return new Response('',{status:200})});
  assert.equal((await a('https://example.invalid')).status,429);
  await assert.rejects(a('https://example.invalid'),{code:'SOURCE_RATE_LIMITED'});assert.equal(official,1);
  await b('https://example.invalid');assert.equal(xlabs,1);
  db.prepare('UPDATE scheduled_provider_guard SET requests=? WHERE provider=\'xlabs\'').run(SCHEDULED_PROVIDER_LIMITS.xlabs);
  await assert.rejects(b('https://example.invalid'),{code:'SOURCE_RATE_LIMITED'});assert.equal(xlabs,1);
});

test('403 prevents further automatic provider requests, including a different caller',async()=>{
  const {env}=createTestEnv();env.SCHEDULED_PROVIDER_GUARD=true;
  await guardedScheduledFetch(env,'official',async()=>new Response('',{status:403}))('https://example.invalid');
  await assert.rejects(guardedScheduledFetch(env,'official',async()=>assert.fail('network'))('https://example.invalid'),{code:'SOURCE_RATE_LIMITED'});
});

test('freshness records source-supplied values, not fabricated zeros or older snapshots',async()=>{
  const {env,db}=createTestEnv();const game=seedReceipt(db);
  const payload={races:[{starts:[{horse:{},pools:{V75:{betDistribution:0}}},{horse:{shoes:{}},pools:{vinnare:{odds:300}}}]}]};
  assert.deepEqual(expectedGameObservations(payload,'V75'),{entries:2,betting:1,odds:1,equipment:1});
  await env.RAW_BUCKET.put('raw/src_a',JSON.stringify(payload));
  await recordMorningCapture(env,DAY,game,{sourceRecordId:'src_a',fetchedAt:DAY+'T05:15:00Z',rawObjectKey:'raw/src_a'});
  const f=await readMorningFreshness(env,DAY);assert.equal(f.captured,1);assert.equal(f.normalized,0);assert.equal(f.pending,1);
  assert.equal(f.rounds[0].sourceCoverage.betting,1);assert.equal(f.rounds[0].sourceCoverage.poolTimestamp,null);
});

test('two 90-horse rounds finish across bounded real D1 batches without provider fetches',async()=>{
  const {env,db,d1Metrics}=createTestEnv();let horseId=100000;
  for(const track of [44,45]){
    const gameId=`V75_${DAY}_${track}_1`,id=`src_${track}`,key=`raw/${id}`;
    const payload={id:gameId,status:'upcoming',pools:{V75:{betType:'V75',turnover:0}},races:Array.from({length:7},(_,leg)=>{
      const rid=`${DAY}_${track}_${leg+1}`;
      return {id:rid,date:DAY,number:leg+1,distance:2140,startMethod:'auto',sport:'trot',track:{id:track,name:'Synthetic Track '+track},starts:Array.from({length:leg===6?12:13},(_,i)=>({id:rid+'_'+(i+1),number:i+1,postPosition:i+1,distance:2140,horse:{id:++horseId,name:'Synthetic Horse '+horseId},pools:{V75:{betDistribution:Math.floor(10000/(leg===6?12:13))+(i<10000%(leg===6?12:13)?1:0)},vinnare:{odds:2100}}}))};
    })};
    await env.RAW_BUCKET.put(key,JSON.stringify(payload));
    db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,raw_object_key,quality_status,metadata_json) VALUES(?,'official_provider',?,?,?,'captured_unmapped',?)`)
      .run(id,'game:'+gameId,DAY+'T05:15:00Z',key,JSON.stringify({verifiedCalendarRaceIds:payload.races.map(r=>r.id)}));
    await recordMorningCapture(env,DAY,gameId,{sourceRecordId:id,rawObjectKey:key,fetchedAt:DAY+'T05:15:00Z'});
  }
  const fetchBefore=globalThis.fetch;globalThis.fetch=async()=>assert.fail('local normalization cannot fetch');
  try{
    for(let i=0;i<6;i++){
      const statements=d1Metrics.statements;
      const result=await runDailyLiveNormalization(env,START+i*300_000,{clock:()=>START,continuation:true});
      assert.ok(result.runCount<=4);assert.ok(d1Metrics.statements-statements<10_000,'D1 invocation statement budget');
      if(result.finalStatus==='idle') break;
    }
  }finally{globalThis.fetch=fetchBefore}
  const f=await readMorningFreshness(env,DAY);assert.equal(f.normalized,2);assert.equal(f.pending,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM betting_snapshots").get().n,180);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM odds_snapshots").get().n,180);
});

test('continuation puts today first and resumes prior receipts only with spare budget',async()=>{
  const {env,db}=createTestEnv();
  morningCheckpoint(db,{level:'normal',allowExpansion:true});
  for(const [id,date] of [['old','2099-01-12'],['expired','2099-01-11'],['current',DAY]]) {
    seedReceipt(db,id,date,'normalized_verified_subset');
  }
  db.prepare("INSERT INTO morning_normalization_daily(day,status,promotion_pages) VALUES(?,'idle',?)").run(DAY,C.promotionPages-3);
  const seen=[];
  const promotionOptions={...opts,
    startPoints:async(e,id)=>{
      seen.push('points:'+id);
      db.prepare("INSERT INTO horse_start_point_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);
      return {done:true};
    },
    snapshots:async(e,id)=>{
      seen.push('snapshot:'+id);
      db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);
      return {done:true};
    }};
  const run=i=>handleScheduled({cron:NORMALIZATION_CONTINUATION_CRON,scheduledTime:START+(45+i*5)*60000},env,{promotionOptions});
  assert.equal((await run(0)).reason,'daily_promotion_budget');
  assert.deepEqual(seen,['points:current','snapshot:current','points:old']);
  assert.equal((await run(0)).reason,'promotion_slot_unavailable');
  assert.equal((await run(1)).reason,'daily_promotion_budget');
  assert.equal(seen.length,3);
  assert.equal((await readMorningNormalization(env,DAY)).promotionPages,C.promotionPages);
});

test('idle scheduler restores a prior receipt but excludes failures, active backfills and expired sources',async()=>{
  const {env,db}=createTestEnv();
  morningCheckpoint(db,{level:'normal',allowExpansion:true});
  db.prepare("INSERT INTO morning_normalization_daily(day,status) VALUES(?,'idle')").run(DAY);
  for(const [id,date] of [['old','2099-01-12'],['expired','2099-01-11'],['blocked','2099-01-14'],['capped','2099-01-13']]) {
    seedReceipt(db,id,date,'normalized_verified_subset');
    db.prepare("INSERT INTO horse_start_point_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);
  }
  db.prepare("INSERT INTO v75_backfill_jobs(id,start_date,end_date,next_date,status,game_source_record_id) VALUES('job',?,?,?,'running','blocked')").run(DAY,DAY,DAY);
  db.prepare("INSERT INTO morning_promotion_progress(source_record_id,kind,failures) VALUES('capped','snapshots',3)").run();
  const seen=[];
  const promotionOptions={...opts,snapshots:async(e,id)=>{
    seen.push(id);
    db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES(?,'complete')").run(id);
    return {done:true};
  }};
  const run=i=>handleScheduled({cron:NORMALIZATION_CONTINUATION_CRON,scheduledTime:START+(45+i*5)*60000},env,{promotionOptions});
  assert.equal((await run(0)).pages,1);
  assert.deepEqual(seen,['old']);
  assert.equal((await run(1)).reason,'normalization_and_promotions_idle');
  assert.equal((await readMorningFreshness(env,DAY)).captured,0);
});

test('unreceipted game resumes within 72h while unrelated raw objects stay untouched',async()=>{
  const {env,db}=createTestEnv();
  morningCheckpoint(db,{level:'normal',allowExpansion:true});
  for(const [id,date] of [['game','2099-01-14'],['other','2099-01-13'],['stale','2099-01-12']])
    seedReceipt(db,id,date,'normalized_verified_subset');
  db.prepare('DELETE FROM morning_capture_receipts').run();
  db.prepare("UPDATE source_records SET external_id='calendar:synthetic' WHERE id='other'").run();
  db.prepare("INSERT INTO morning_normalization_daily(day,status) VALUES(?,'idle')").run(DAY);
  const seen=[];
  const promotionOptions={...opts,snapshots:async(e,id,{cursor})=>{
    seen.push([id,cursor]);
    if(seen.length===1)return {done:false,nextCursor:8,counts:{}};
    if(seen.length===2){
      db.prepare("INSERT INTO official_snapshot_source_sync(source_record_id,status) VALUES(?,'failed')").run(id);
      throw new Error('interrupted');
    }
    db.prepare("UPDATE official_snapshot_source_sync SET status='complete' WHERE source_record_id=?").run(id);
    return {done:true};
  }};
  const run=i=>handleScheduled({cron:NORMALIZATION_CONTINUATION_CRON,scheduledTime:START+(45+i*5)*60000},env,{promotionOptions});
  assert.equal((await run(0)).reason,'promotion_page_failed');
  assert.equal((await run(1)).pages,1);
  assert.deepEqual(seen,[['game',0],['game',8],['game',8]]);
  assert.equal((await run(2)).reason,'normalization_and_promotions_idle');
});
