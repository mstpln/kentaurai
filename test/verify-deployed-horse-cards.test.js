import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyDeployedHorseCards } from '../scripts/verify-deployed-horse-cards.mjs';

const fields=['money','winRate','earningsPerStart','age','currentYear','previousYear','firstPrize','firstPrizeCoverage','first200','last400','record','formSequence','formArithmetic','equipment','market'];
const sha='a'.repeat(40),token='b'.repeat(64);
function makeResponse(url,{rowsRead=100,status=200,stage=null,mismatch=false,passed=true,bothProducts=false}={}){
  const product=url.searchParams.get('product'),legNumber=Number(url.searchParams.get('leg'));
  const d={readOnly:true,mode:'raw',deploymentSha:sha,selection:{product,legNumber},passed,
    cost:{rowsRead,rowsWritten:0,rawReads:2},privatePayload:'never-log-this'};
  const counter={matched:1,mismatched:0,unknown:0,sourceConflicts:0};
  const checks=Object.fromEntries(fields.map(k=>[k,{...counter}]));
  if(mismatch)checks.money={matched:0,mismatched:1,unknown:0,sourceConflicts:0};
  if(product==='V86'&&!bothProducts){d.noSample=true;d.passed=false;d.reports={V86:{sampleAvailable:false}};}
  else d.reports={[product]:stage?{sampleAvailable:false,errorStage:stage}:
    {sampleAvailable:true,sourceAvailable:true,cards:1,checks,
    annualConflictReasons:{starts_below_known:0,podium_below_known:0,capacity_below_known:0},invariantFailures:0}};
  return new Response(JSON.stringify(d),{status,headers:{'content-type':'application/json'}});
}
async function run(fetchImpl){
  const logs=[];
  const result=await verifyDeployedHorseCards({workerUrl:'https://synthetic.example',token,deploymentSha:sha,fetchImpl,log:x=>logs.push(x)});
  assert.doesNotMatch(JSON.stringify({logs,result}),/never-log-this|synthetic\.example|bbbbbbbbbbbbbbbb/);
  return {logs,result};
}

test('guarded release verification reports all seven legs and unavailable V86 without exposing private response fields',async()=>{
  const {logs,result}=await run(async url=>makeResponse(url));
  assert.equal(result.passed,true);
  assert.equal(result.legsVerified,7);
  assert.equal(result.rowsRead,800);
  assert.equal(logs.filter(x=>x.event==='horse_card_leg_cost').length,8);
});
test('guarded release verification reports the precise leg and cumulative budget when it stops',async()=>{
  const {logs,result}=await run(async url=>makeResponse(url,{rowsRead:180000}));
  assert.equal(result.passed,false);
  assert.equal(result.reason,'row_budget');
  assert.equal(result.product,'V75');
  assert.equal(result.legNumber,6);
  assert.equal(result.legsVerified,5);
  assert.equal(result.rowsRead,1080000);
  assert.equal(result.productRowsRead,1080000);
  assert.equal(logs.at(-1).cumulativeRowsRead,1080000);
});
test('guarded release verification preserves worker error stage and fails closed',async()=>{
  const {result}=await run(async url=>makeResponse(url,{status:409,stage:'extended_comparison',passed:false}));
  assert.equal(result.passed,false);
  assert.equal(result.reason,'worker_stage_failed');
  assert.equal(result.workerStage,'extended_comparison');
  assert.equal(result.httpStatus,409);
});
test('guarded release verification rejects mismatches rather than marking them checked',async()=>{
  const {result}=await run(async url=>makeResponse(url,{status:409,mismatch:true,passed:false}));
  assert.equal(result.passed,false);
  assert.equal(result.reason,'comparison_failed');
  assert.equal(result.legsVerified,0);
});
test('guarded release verification never logs private transport or malformed-response errors',async()=>{
  const transport=await run(async()=>{throw new Error('never-log-this');});
  assert.equal(transport.result.reason,'request_failed');
  const malformed=await run(async()=>new Response('never-log-this',{status:502}));
  assert.equal(malformed.result.reason,'invalid_json');
  assert.equal(malformed.result.httpStatus,502);
});

test('complete owner-authorized V75 round can exceed the old cumulative cap',async()=>{
  const {result}=await run(async url=>makeResponse(url,{rowsRead:100000}));
  assert.equal(result.passed,true);
  assert.equal(result.legsVerified,7);
  assert.equal(result.rowsRead,800000);
  assert.equal(result.rowsWritten,0);
});
test('both active products can be checked once within separate bounded product envelopes',async()=>{
  const {result,logs}=await run(async url=>makeResponse(url,{rowsRead:110000,bothProducts:true}));
  assert.equal(result.passed,true);
  assert.equal(result.legsVerified,15);
  assert.equal(result.availableProducts,2);
  assert.equal(result.rowsRead,1650000);
  assert.equal(logs.filter(x=>x.event==='horse_card_leg_cost').length,15);
});
test('runner cannot accept a leg beyond the unchanged per-operation safety limit',async()=>{
  const {result}=await run(async url=>makeResponse(url,{rowsRead:250001}));
  assert.equal(result.passed,false);
  assert.equal(result.reason,'leg_row_budget');
  assert.equal(result.legsVerified,0);
});
test('a later product never receives an unbounded retry after exhausting its envelope',async()=>{
  let requests=0;
  const {result}=await run(async url=>{requests++;return makeResponse(url,{rowsRead:url.searchParams.get('product')==='V75'?100000:200000,bothProducts:true})});
  assert.equal(result.passed,false);
  assert.equal(result.product,'V86');
  assert.equal(result.reason,'row_budget');
  assert.equal(result.legsVerified,12);
  assert.equal(result.rowsRead,1700000);
  assert.equal(requests,12);
});
