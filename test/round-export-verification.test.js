import test from 'node:test';
import assert from 'node:assert/strict';
import {hasValidAppSession} from '../src/app-auth.js';
import {roundExportVerificationAuthorized,handleRoundExportVerification,summarizeRoundExportResponse,ROUND_EXPORT_VERIFY_PATH} from '../src/round-export-verification-capability.js';
const token='a'.repeat(64),sha='b'.repeat(40),now=Date.now();
const env={APP_PASSWORD:'synthetic-secret',KENTAURAI_DEPLOY_SHA:sha,ROUND_EXPORT_VERIFY_CAPABILITY:JSON.stringify({token,issued_at:now-1000,expires_at:now+1000*60,deployment_sha:sha})};
const request=(path=ROUND_EXPORT_VERIFY_PATH,authorization='Bearer '+token,method='GET')=>new Request('https://test.invalid'+path,{method,headers:{authorization}});
test('fixed production export verification denies missing, malformed, expired or out-of-scope capabilities before DB work',async()=>{
  assert.equal(roundExportVerificationAuthorized(request(),env,now),true);
  for(const [req,e,t] of [[request(ROUND_EXPORT_VERIFY_PATH,''),env,now],[request(ROUND_EXPORT_VERIFY_PATH+'?round_id=x'),env,now],[request(ROUND_EXPORT_VERIFY_PATH,'Bearer '+token,'POST'),env,now],[request(),{...env,KENTAURAI_DEPLOY_SHA:'c'.repeat(40)},now],[request(),env,now+60001],[request(),{...env,ROUND_EXPORT_VERIFY_CAPABILITY:undefined},now]])assert.equal(roundExportVerificationAuthorized(req,e,t),false);
  const denied=await handleRoundExportVerification(request(ROUND_EXPORT_VERIFY_PATH,''),{...env,DB:{prepare(){throw new Error('must not read')}}},()=>assert.fail('must not export'));
  assert.equal(denied.status,401);
});
function exportResponse({limited=false,body='{"private":"must never be returned"}',bytes=body.length}={}){
  return new Response(body,{headers:{'x-export-status':limited?'limited':'complete','x-export-bytes':String(bytes),'x-export-rows-read':'1234','x-export-rows-written':'0','x-export-statements':'100','x-export-legs':'7','x-export-entries':'90','x-export-horse-form':'90','x-export-driver-form':'43','x-export-trainer-form':'50','x-export-sections':'17','x-export-duration-ms':'888','x-export-overload-retries':'0','x-export-first-incomplete':limited?'horse_form':'','x-export-first-reason':limited?'database_overloaded':'','x-export-unavailable-sections':limited?'horse_form,driver_form':''}});
}
test('summary rejects limited, wrong byte counts or unknown statuses and never contains the racing payload',async()=>{
  const complete=await summarizeRoundExportResponse(exportResponse());assert.equal(complete.passed,true);assert.doesNotMatch(JSON.stringify(complete),/must never be returned/);
  const limited=await summarizeRoundExportResponse(exportResponse({limited:true}));assert.equal(limited.passed,false);assert.equal(limited.firstReason,'database_overloaded');assert.equal(limited.firstIncomplete,'horse_form');
  assert.equal((await summarizeRoundExportResponse(exportResponse({bytes:9}))).passed,false);
  const fail=await summarizeRoundExportResponse(new Response(JSON.stringify({error:'export_data_unavailable',stage:'relevant_history',reason:'query_quota',private:'must never be returned'}),{status:503}));assert.equal(fail.passed,false);assert.equal(fail.firstReason,'query_quota');assert.doesNotMatch(JSON.stringify(fail),/must never be returned/);
});
test('authorized release verification does one fixed indexed lookup and exercises normal auth and export with no session or raw data exposed',async()=>{
  let lookups=0,actualExports=0;
  const e={...env,DB:{prepare(sql){lookups++;assert.match(sql,/idx_rounds_type_date/);return {bind(...args){assert.deepEqual(args,['V75','2026-12-26']);return {async all(){return {results:[{id:'fixed-round'}],meta:{rows_written:0,rows_read:2}}}}}}}}};
  const response=await handleRoundExportVerification(request(),e,async(r,receivedEnv)=>{
    actualExports++;assert.equal(receivedEnv,e);assert.equal(new URL(r.url).pathname,'/app/api/round-export');assert.equal(new URL(r.url).searchParams.get('round_id'),'fixed-round');assert.equal(await hasValidAppSession(r,e),true);assert.equal(r.headers.get('x-kentaurai-export'),'1');return exportResponse();
  });
  assert.equal(response.status,200);const raw=await response.text();assert.doesNotMatch(raw,/must never be returned|kentaurai_session|synthetic-secret|fixed-round/);
  assert.equal(JSON.parse(raw).passed,true);assert.equal(lookups,1);assert.equal(actualExports,1);
  const duplicate=await handleRoundExportVerification(request(),e,()=>assert.fail('second export'));assert.equal(duplicate.status,429);assert.equal(lookups,1);
});
