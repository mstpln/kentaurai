import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { captureUpcomingOfficialGames } from '../src/import/official-live-scheduled.js';
import { handleScheduled } from '../src/index.js';

const day = '2099-01-01', nextDay = '2099-01-02';
const time = `${day}T05:15:00Z`;
const good = `V75_${day}_synthetic-a`, bad = `GS75_${day}_synthetic-b`;
const goodRaces = Array.from({length:7},(_,i)=>`${day}_1_${i+1}`);
const badRaces = Array.from({length:7},(_,i)=>`${day}_2_${i+1}`);

function response(payload) {
  return new Response(JSON.stringify(payload), {headers:{'content-type':'application/json'}});
}

function source({ conflict = false, missing = false } = {}) {
  const calls = [];
  const fetchImpl = async url => {
    const path = new URL(url).pathname;
    calls.push(path.split('/').pop());
    if (path.endsWith(`/calendar/day/${nextDay}`)) return response({date:nextDay,tracks:[],games:{}});
    if (path.endsWith(`/calendar/day/${day}`)) return response({date:day,
      tracks:[{sport:'trot',races:goodRaces},{sport:missing?'gallop':'trot',races:badRaces}],
      games:{V75:[{id:good,races:goodRaces}],GS75:[{id:bad,races:badRaces}]}});
    if (path.endsWith(`/games/${good}`)) return response({id:good,races:goodRaces.map(id=>({id,sport:'trot'}))});
    if (path.endsWith(`/games/${bad}`)) return response({id:bad,races:badRaces.map((id,i)=>({id,sport:conflict&&i===0?'gallop':'trot'}))});
    throw new Error('unexpected synthetic provider URL');
  };
  return {calls,fetchImpl};
}

test('real capture flow recovers only failed game with fresh calendar proof; missing proof remains failed', async () => {
  const {env,db} = createTestEnv();
  const primary = source({conflict:true});
  const captured = [];
  let plan;
  await assert.rejects(captureUpcomingOfficialGames(env,time,{daysAhead:1,fetchImpl:primary.fetchImpl,onCapture:id=>captured.push(id)}),error=>{
    assert.deepEqual(error.morningDetails.failureCounts,{sport_declaration_conflict:1});
    assert.equal(db.prepare("SELECT COUNT(*) n FROM source_records WHERE external_id=?").get(`game:${bad}`).n,0);
    plan = error.morningDetails.captureRetryPlan;
    assert.deepEqual(plan,[{date:day,gameIds:[bad]}]);
    return true;
  });
  assert.deepEqual(primary.calls,[day,good,bad,nextDay]);
  assert.deepEqual(captured,[good]);

  const invalid = source({missing:true});
  await assert.rejects(captureUpcomingOfficialGames(env,time,{daysAhead:1,fetchImpl:invalid.fetchImpl,retryPlan:plan}),error=>{
    assert.deepEqual(error.morningDetails.failureCounts,{retry_target_unverified:1});
    assert.deepEqual(error.morningDetails.captureRetryPlan,plan);
    return true;
  });
  assert.deepEqual(invalid.calls,[day]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM source_records WHERE external_id=?").get(`game:${bad}`).n,0);

  const stillConflicting = source({conflict:true});
  await assert.rejects(captureUpcomingOfficialGames(env,time,{daysAhead:1,fetchImpl:stillConflicting.fetchImpl,retryPlan:plan}),error=>{
    assert.deepEqual(error.morningDetails.failureCounts,{sport_declaration_conflict:1});
    assert.deepEqual(error.morningDetails.captureRetryPlan,plan);
    return true;
  });
  assert.deepEqual(stillConflicting.calls,[day,bad]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM source_records WHERE external_id=?").get(`game:${bad}`).n,0);

  const recovery = source();
  const result = await captureUpcomingOfficialGames(env,time,{daysAhead:1,fetchImpl:recovery.fetchImpl,retryPlan:plan,onCapture:id=>captured.push(id)});
  assert.deepEqual(recovery.calls,[day,bad]);
  assert.deepEqual(result.capturedGameIds,[bad]);
  assert.deepEqual(captured,[good,bad]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM source_records WHERE external_id=?").get(`game:${bad}`).n,1);
});

test('scheduled recovery uses persisted retry plan and retains primary failure after final success', async () => {
  const {env,db} = createTestEnv();
  const parts = ['live_normalize_morning','official_daily_incremental','post_race_settlement','manual_system_settlement','xlabs_daily_incremental']
    .map(name=>({name,ok:true,result:{finalStatus:'idle'}}));
  parts.push({name:'live_capture_morning',ok:false,error:'1 scheduled live capture operation(s) failed',
    failureCounts:{sport_validation:1},cost:{rowsRead:2,rowsWritten:1,durationMs:3},
    captureRetryPlan:[{date:day,gameIds:[bad]}]});
  const checkpoint = '2000-01-01T05:30:00Z';
  const id = 'cron_'+day.replaceAll('-','');
  db.prepare("INSERT INTO import_runs(id, source_type, started_at, status, error_count, metadata_json) VALUES(?, 'scheduled_orchestrator', ?, 'failed', 1, ?)")
    .run(id,checkpoint,JSON.stringify({checkpointAt:checkpoint,parts}));
  const retry = source();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = retry.fetchImpl;
    const result = await handleScheduled({cron:'45 5 * * *',scheduledTime:Date.parse(`${day}T05:45:00Z`)},env);
    assert.equal(result.recovery,true);
    assert.deepEqual(retry.calls,[day,bad]);
    const row = db.prepare('SELECT status,metadata_json FROM import_runs WHERE id=?').get(id);
    assert.equal(row.status,'success');
    const saved = JSON.parse(row.metadata_json).parts.find(part=>part.name==='live_capture_morning');
    assert.equal(saved.ok,true);
    assert.equal(saved.previousAttempt.ok,false);
    assert.deepEqual(saved.previousAttempt.failureCounts,{sport_validation:1});
    assert.deepEqual(saved.previousAttempt.cost,{rowsRead:2,rowsWritten:1,durationMs:3});
    assert.equal(db.prepare('SELECT COUNT(*) n FROM morning_capture_receipts WHERE day=? AND game_id=?').get(day,bad).n,1);
    const duplicate = await handleScheduled({cron:'45 5 * * *',scheduledTime:Date.parse(`${day}T05:45:00Z`)},env);
    assert.equal(duplicate.skipped,true);
    assert.deepEqual(retry.calls,[day,bad]);
  } finally { globalThis.fetch = originalFetch; }
});
