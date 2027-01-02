import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { NORMALIZATION_CAPACITY as C, runMorningPromotions, readMorningFreshness } from '../src/morning-normalization.js';
import { collectOfficialSnapshotFacts, syncOfficialSnapshotPage } from '../src/import/official-snapshots.js';

const day = '2099-01-15', slot = Date.parse(day+'T06:00:00Z');
const opts = { clock:()=>slot, automation:async()=>({enabled:true}) };

async function denseReceipts(env, db, rounds=4) {
  let totalFacts=0, oldPages=0, horses=0;
  for(let i=0;i<rounds;i++){
    const source='synthetic-source-'+i, game='V75_'+day+'_synthetic_'+i;
    const starts=[];
    for(let n=0;n<90;n++){
      const horseId=String(1000+i*90+n), canonical='synthetic-horse-'+horseId;
      db.prepare('INSERT INTO horses(id,canonical_name) VALUES(?,?)').run(canonical,canonical);
      db.prepare("INSERT INTO horse_external_ids(horse_id,source_type,external_id) VALUES(?,'official',?)").run(canonical,horseId);
      const record={time:{minutes:1,seconds:14,tenths:5}};
      const years=Object.fromEntries(Array.from({length:5},(_,k)=>[String(2094+k),{starts:3,records:[record]}]));
      starts.push({horse:{id:horseId,age:8,record,statistics:{life:{starts:15,startPoints:50,records:[record]},years}}});
      horses++;
    }
    const payload={races:[{starts}]};
    const facts=Object.values(collectOfficialSnapshotFacts(payload)).reduce((count,field)=>count+field.size,0);
    totalFacts+=facts; oldPages+=Math.ceil(facts/8)+Math.ceil(starts.length/8);
    await env.RAW_BUCKET.put(source,JSON.stringify(payload));
    db.prepare(`INSERT INTO source_records(id,source_type,external_id,fetched_at,raw_object_key,quality_status)
      VALUES(?,'official_provider',?,?,?,'normalized_verified_subset')`).run(source,'game:'+game,day+'T05:15:00Z',source);
    db.prepare('INSERT INTO morning_capture_receipts(day,game_id,source_record_id,fetched_at) VALUES(?,?,?,?)')
      .run(day,game,source,day+'T05:15:00Z');
  }
  db.prepare("INSERT INTO morning_normalization_daily(day,status) VALUES(?,'idle')").run(day);
  return {totalFacts,oldPages,horses};
}

test('dense four-round workload completes within the original local page cap and scheduled slots',async()=>{
  const {env,db,d1Metrics}=createTestEnv();
  const {totalFacts,oldPages,horses}=await denseReceipts(env,db);
  assert.ok(oldPages>C.promotionPages,'old page size could not finish this workload');
  assert.ok(totalFacts>=4000);
  const oldFetch=globalThis.fetch; globalThis.fetch=async()=>assert.fail('provider fetch forbidden');
  try {
    let result;
    for(let i=0;i<60;i++){
      const before=d1Metrics.statements;
      result=await runMorningPromotions(env,slot+i*300_000,opts);
      assert.ok(d1Metrics.statements-before<10_000,'D1 invocation statement budget');
      assert.ok(result.pages<=C.promotionPagesPerRun);
      if(result.freshness?.snapshots===4)break;
    }
    assert.equal(result.freshness.startPoints,4);
    assert.equal(result.freshness.snapshots,4);
    const d=db.prepare('SELECT * FROM morning_normalization_daily WHERE day=?').get(day);
    assert.ok(d.promotion_pages<C.promotionPages);
    assert.equal(d.reserved_reads,0); assert.equal(d.reserved_writes,0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM official_snapshot_observations').get().n,totalFacts);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM horse_start_points').get().n,horses);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scheduled_provider_guard').get().n,0);
    const next=await runMorningPromotions(env,slot+60*300_000,opts);
    assert.equal(next.reason,'promotion_queue_empty');
    assert.equal(db.prepare('SELECT promotion_pages FROM morning_normalization_daily').get().promotion_pages,d.promotion_pages);
  }finally{globalThis.fetch=oldFetch}
});

test('older eight-fact checkpoint resumes at the same cursor using larger pages without duplicate observations',async()=>{
  const {env,db}=createTestEnv();
  const {totalFacts}=await denseReceipts(env,db,1);
  const source='synthetic-source-0';
  const first=await syncOfficialSnapshotPage(env,source);
  assert.equal(first.nextCursor,8);
  assert.equal(first.done,false);
  db.prepare("INSERT INTO morning_promotion_progress(source_record_id,kind,cursor,counts_json) VALUES(?,'snapshots',?,?)")
    .run(source,first.nextCursor,JSON.stringify(first.counts));
  let sawCurrentCursor=false;
  for(let i=0;i<60;i++){
    const r=await runMorningPromotions(env,slot+i*300_000,{...opts,snapshots:async(e,id,o)=>{
      if(!sawCurrentCursor){assert.equal(o.cursor,8); assert.deepEqual(o.counts,first.counts); sawCurrentCursor=true;}
      assert.equal(o.maxFacts,C.snapshotFactsPerPage);
      return syncOfficialSnapshotPage(e,id,o);
    }});
    if(r.freshness?.snapshots===1)break;
  }
  assert.equal(sawCurrentCursor,true);
  assert.equal((await readMorningFreshness(env,day)).snapshots,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM official_snapshot_observations').get().n,totalFacts);
});

test('primary promotes one bounded page and a later idle morning resumes that exact source',async()=>{
  const {env,db}=createTestEnv();
  const {totalFacts}=await denseReceipts(env,db,1);
  const primary=slot-45*60_000,source='synthetic-source-0';
  db.prepare('UPDATE morning_normalization_daily SET last_slot=?').run(new Date(primary).toISOString());
  const first=await runMorningPromotions(env,primary,{...opts,primarySnapshot:true});
  assert.equal(first.pages,1);
  assert.equal(first.freshness.snapshots,0);
  const checkpoint=()=>db.prepare("SELECT cursor FROM morning_promotion_progress WHERE kind='snapshots'").get().cursor;
  assert.equal(checkpoint(),C.snapshotFactsPerPage);
  const later=slot+3*86400000;
  db.prepare("INSERT INTO morning_normalization_daily(day,status) VALUES('2099-01-18','idle')").run();
  const recovery={...opts,allowSpare:true,currentComplete:true};
  const realFetch=globalThis.fetch;
  globalThis.fetch=async()=>assert.fail('provider fetch forbidden');
  try {
    for(let i=0;i<30;i++) {
      const r=await runMorningPromotions(env,later+i*300000,recovery);
      if(r.skipped) break;
      assert.equal(r.freshness.captured,0);
      assert.ok(r.pages<=C.promotionPagesPerRun);
    }
    assert.equal(db.prepare('SELECT status FROM official_snapshot_source_sync WHERE source_record_id=?').get(source)?.status,'complete');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM official_snapshot_observations').get().n,totalFacts);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM horse_start_points').get().n,90);
    assert.equal(db.prepare('SELECT promotion_pages FROM morning_normalization_daily WHERE day=?').get(day).promotion_pages,1);
    assert.equal(db.prepare("SELECT reserved_reads FROM morning_normalization_daily WHERE day='2099-01-18'").get().reserved_reads,0);
  } finally {globalThis.fetch=realFetch}
});
