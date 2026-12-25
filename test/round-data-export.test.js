import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedExportReader, ROUND_EXPORT_LIMITS, ROUND_EXPORT_PATH, buildRoundDataExport } from '../src/round-data-export.js';
import { createTestEnv } from './helpers/d1.js';
import { createAppSessionCookie } from '../src/app-auth.js';
import worker from '../src/worker-v079.js';

test('export meter stops queued concurrent reads after real D1 meta exceeds ceiling', async()=>{
  let statements=0;
  const db={prepare:()=>({all:async()=>{statements++;return{results:[{n:1}],meta:{rows_read:7,rows_written:0}};}})};
  const reader=boundedExportReader(db,{...ROUND_EXPORT_LIMITS,rowsRead:10});
  const rows=await Promise.allSettled(Array.from({length:5},()=>reader.env.DB.prepare('SELECT 1 AS n').first('n')));
  assert.equal(rows[0].value,1);
  assert.ok(rows.slice(1).every(row=>row.status==='rejected'));
  assert.equal(statements,2);
  assert.equal(reader.metrics.rowsRead,14);
});

test('export read-only capability denies mutations and missing metering before any further queries', async()=>{
  let statements=0;
  const db={prepare:()=>({all:async()=>{statements++;return{results:[]};}})};
  const reader=boundedExportReader(db);
  assert.equal(reader.env.DB.batch,undefined);
  assert.equal(reader.env.DB.prepare('SELECT 1').run,undefined);
  assert.throws(()=>reader.env.DB.prepare('DELETE FROM game_rounds'),/read_only/);
  assert.equal(statements,0);
  const other=boundedExportReader(db);
  await assert.rejects(other.env.DB.prepare('SELECT 1').all(),/usage_unavailable/);
  await assert.rejects(other.env.DB.prepare('SELECT 1').all(),/cost_limit/);
  assert.equal(statements,1);
});

test('only explicit D1 queue overload is retried with a globally bounded backoff',async()=>{
  let calls=0;const delays=[];let clock=0;
  const db={prepare:()=>({all:async()=>{calls++;if(calls===1||calls>=3)throw new Error('D1_ERROR: database is overloaded');return{results:[{n:1}],meta:{rows_read:3,rows_written:0}};}})};
  const reader=boundedExportReader(db,{...ROUND_EXPORT_LIMITS,rowsRead:10},()=>clock,async ms=>{delays.push(ms);clock+=ms;});
  assert.equal(await reader.env.DB.prepare('SELECT 1 AS n').first('n'),1);
  await assert.rejects(reader.env.DB.prepare('SELECT 2').all(),/overloaded/);
  await assert.rejects(reader.env.DB.prepare('SELECT 3').all(),/cost_limit/);
  assert.deepEqual(delays,[1000,2500,5000,8000,12000,16000]);assert.equal(reader.metrics.overloadRetries,6);
  assert.equal(reader.metrics.rowsRead,3);assert.equal(reader.metrics.statements,8);assert.equal(calls,8);
  let ambiguous=0;
  const other=boundedExportReader({prepare:()=>({all:async()=>{ambiguous++;throw new Error('HTTP 429 query quota');}})},ROUND_EXPORT_LIMITS,()=>0,async()=>assert.fail('ambiguous quota must never retry'));
  await assert.rejects(other.env.DB.prepare('SELECT 1').all(),/429/);assert.equal(ambiguous,1);assert.equal(other.metrics.overloadRetries,0);
});

test('auth, method, validation and limiter reject before touching D1',async()=>{
  let reads=0,limitCalls=0;
  const env={APP_PASSWORD:'synthetic-test-secret',DB:{prepare(){reads++;throw new Error('must not read');}},APP_LOGIN_RATE_LIMITER:{async limit({key}){limitCalls++;assert.equal(key,'kentaurai-round-data-export');return{success:false};}}};
  const url='https://test.invalid'+ROUND_EXPORT_PATH+'?round_id=test';
  assert.equal((await worker.fetch(new Request(url),env,{})).status,401);
  const cookie=(await createAppSessionCookie(env)).split(';')[0];
  const headers={cookie,'x-kentaurai-export':'1'};
  assert.equal((await worker.fetch(new Request(url,{method:'POST',headers}),env,{})).status,405);
  assert.equal((await worker.fetch(new Request(url+'&as_of=2099',{headers}),env,{})).status,400);
  assert.equal((await worker.fetch(new Request(url,{headers:{...headers,'sec-fetch-site':'cross-site'}}),env,{})).status,403);
  assert.equal((await worker.fetch(new Request(url,{headers:{cookie}}),env,{})).status,403);
  assert.equal((await worker.fetch(new Request(url,{headers:{...headers,'sec-fetch-site':'same-site'}}),env,{})).status,403);
  assert.equal((await worker.fetch(new Request(url,{headers}),env,{})).status,429);
  assert.equal(limitCalls,1);
  assert.equal(reads,0);
});

test('historical and missing round rejected without collecting data',async()=>{
  const {env,db}=createTestEnv();
  db.prepare("INSERT INTO game_rounds (id,game_type,round_date,status) VALUES ('old','V85','2099-01-02','upcoming')").run();
  await assert.rejects(buildRoundDataExport(env,'old',{asOf:'2099-01-01T10:00:00Z'}),/not_found/);
  await assert.rejects(buildRoundDataExport(env,'missing',{asOf:'2099-01-01T10:00:00Z'}),/not_found/);
});

test('export tolerates a late queue-full burst beyond old time and retry limits without changing cost ceilings',async()=>{
  assert.equal(ROUND_EXPORT_LIMITS.rowsRead,4_000_000);assert.equal(ROUND_EXPORT_LIMITS.statements,900);assert.equal(ROUND_EXPORT_LIMITS.durationMs,180_000);
  let clock=0,calls=0;
  const db={prepare:()=>({all:async()=>{calls++;if(calls===1){clock=115_000;return {results:[{n:1}],meta:{rows_read:1234,rows_written:0}};}if(calls<=5)throw new Error('D1_ERROR: database is overloaded');return {results:[{n:2}],meta:{rows_read:4321,rows_written:0}};}})};
  const reader=boundedExportReader(db,ROUND_EXPORT_LIMITS,()=>clock,async ms=>{clock+=ms;});
  assert.equal(await reader.env.DB.prepare('SELECT 1 AS n').first('n'),1);
  assert.equal(await reader.env.DB.prepare('SELECT 2 AS n').first('n'),2);
  assert.equal(reader.metrics.overloadRetries,4);assert.equal(reader.metrics.rowsRead,5555);assert.equal(reader.metrics.statements,6);assert.ok(clock>120_000&&clock<180_000);
});
