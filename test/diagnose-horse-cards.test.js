import test from 'node:test';
import assert from 'node:assert/strict';
import { compareHorseCardSample,createReadOnlyHorseCardEnv } from '../scripts/diagnose-horse-cards.mjs';

test('production horse-card comparison exposes counts and detects mismatches without identities or money',()=>{
  const raw={money:[{horse_id:'private-synthetic',money_sek:240000}],ages:new Map([['private-synthetic',6]]),
    stats:[{horse_id:'private-synthetic',snapshot_scope:'life',starts:24,wins:6},{horse_id:'private-synthetic',snapshot_scope:'year:2099',starts:8,wins:2,seconds:1,thirds:1}]};
  const cards=[{horseId:'private-synthetic',careerEarningsSek:240000,careerWinRate:.25,averageEarningsPerStartSek:10000,age:6,yearStats:{currentYear:{starts:8,wins:2,seconds:1,thirds:1}}}];
  let report=compareHorseCardSample(cards,raw,2099);
  assert.equal(report.checks.money.matched,1);assert.equal(report.checks.winRate.matched,1);
  assert.equal(report.checks.previousYear.unknown,1);assert.equal(report.invariantFailures,0);
  assert.doesNotMatch(JSON.stringify(report),/private-synthetic|240000/);
  cards[0].careerEarningsSek=12;
  report=compareHorseCardSample(cards,raw,2099);
  assert.equal(report.checks.money.mismatched,1);
});

test('production diagnostic rejects writes and arbitrary R2 object keys',async()=>{
  const {env}=createReadOnlyHorseCardEnv({CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),D1_DATABASE_ID:'a'.repeat(36),CLOUDFLARE_API_TOKEN:'synthetic'},{fetchImpl:()=>{throw new Error('must not fetch')}});
  assert.throws(()=>env.DB.prepare('UPDATE horses SET career_earnings_sek=1'),/diagnostic_unavailable/);
  await assert.rejects(()=>env.RAW_BUCKET.get('private/arbitrary.json'),/diagnostic_unavailable/);
});


test('read-only diagnostics classify remote D1 failures without revealing SQL or responses',async()=>{
  const adapter=createReadOnlyHorseCardEnv({CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),D1_DATABASE_ID:'a'.repeat(36),CLOUDFLARE_API_TOKEN:'synthetic'},
    {fetchImpl:async()=>new Response('private error details',{status:504})});
  await assert.rejects(()=>adapter.env.DB.prepare('SELECT 1 AS money_sek').all(),/diagnostic_unavailable/);
  assert.equal(adapter.hasFailed(),true);
  assert.deepEqual(adapter.errors,{money:'http_504'});
  assert.equal(adapter.stages.money.requests,1);
  assert.doesNotMatch(JSON.stringify(adapter.errors),/private error details/);
});
