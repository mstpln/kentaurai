import {createAppSessionCookie} from './app-auth.js';
import {ROUND_EXPORT_PATH,ROUND_EXPORT_LIMITS} from './round-data-export.js';

// Release-only fixed target. No arbitrary round, date or SQL input. The
// capability is short-lived, release-bound, and returns aggregate counts only.
export const ROUND_EXPORT_VERIFY_PATH='/v1/diagnostics/round-export';
const TARGET_DATE='2026-12-26',TARGET_GAME='V75';
const MAX_AGE_MS=15*60_000;
let used=false;
const json=(data,status)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
export function roundExportVerificationAuthorized(request,env,now=Date.now()){
  const url=new URL(request.url);
  if(request.method!=='GET'||url.pathname!==ROUND_EXPORT_VERIFY_PATH||url.search||!Number.isSafeInteger(now))return false;
  const raw=env.ROUND_EXPORT_VERIFY_CAPABILITY;
  if(typeof raw!=='string'||raw.length>512)return false;
  let c;try{c=JSON.parse(raw)}catch{return false}
  if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==4||!/^[a-f0-9]{40}$/.test(c.deployment_sha||'')||!/^[a-f0-9]{64}$/.test(c.token||'')||c.deployment_sha!==env.KENTAURAI_DEPLOY_SHA||!Number.isSafeInteger(c.issued_at)||!Number.isSafeInteger(c.expires_at)||c.issued_at>now||c.expires_at<=now||c.expires_at-c.issued_at>MAX_AGE_MS)return false;
  const expected='Bearer '+c.token,actual=request.headers.get('authorization')||'';
  if(actual.length!==expected.length)return false;
  let diff=0;for(let i=0;i<expected.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
const allowedReasons=new Set(['read_budget','statement_budget','time_budget','advanced_read_headroom','cost_or_time_guard','database_overloaded','database_rate_limit','invocation_query_limit','daily_query_quota','query_quota','query_timeout','query_limit','schema','missing_observation','missing_cutoff','unavailable']);
const allowedStages=new Set(['current_facts','market','start_points','conditions','official_driver_stats','official_trainer_stats','relevant_history','track_analysis','race_priors','performance_features','horse_form','driver_form','trainer_form','equipment_response','person_context','xlabs_profiles','trajectory_trip']);
export async function summarizeRoundExportResponse(response){
  const numeric=key=>{const s=response.headers.get('x-export-'+key);return s!==null&&/^[0-9]+$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):null;};
  const stage=response.headers.get('x-export-first-incomplete'),reason=response.headers.get('x-export-first-reason');
  const status=response.headers.get('x-export-status');
  const report={httpStatus:response.status,collectionStatus:status==='complete'||status==='limited'?status:null,firstIncomplete:allowedStages.has(stage)?stage:null,firstReason:allowedReasons.has(reason)?reason:null,missing:(response.headers.get('x-export-unavailable-sections')||'').split(',').filter(s=>allowedStages.has(s)),bytes:numeric('bytes'),rowsRead:numeric('rows-read'),rowsWritten:numeric('rows-written'),statements:numeric('statements'),durationMs:numeric('duration-ms'),overloadRetries:numeric('overload-retries'),legs:numeric('legs'),entries:numeric('entries'),horseForm:numeric('horse-form'),driverForm:numeric('driver-form'),trainerForm:numeric('trainer-form'),sections:numeric('sections'),receivedBytes:0};
  // Count the exact output stream without retaining, parsing or logging raw data.
  if(response.ok&&response.body){
    const reader=response.body.getReader();try{for(;;){const part=await reader.read();if(part.done)break;report.receivedBytes+=part.value.byteLength;if(report.receivedBytes>ROUND_EXPORT_LIMITS.bytes){await reader.cancel();break;}}}finally{reader.releaseLock();}
  }else if(response.body){
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>4096){await reader.cancel();break;}chunks.push(part.value);}}finally{reader.releaseLock();}
    if(size<=4096){try{const error=JSON.parse(await new Blob(chunks).text());if(allowedStages.has(error.stage))report.firstIncomplete=error.stage;if(allowedReasons.has(error.reason))report.firstReason=error.reason;if(typeof error.error==='string'&&/^(?:export_[a-z_]+|unauthorized|service_unavailable|forbidden)$/.test(error.error))report.error=error.error;}catch{}}
  }
  report.passed=response.ok&&report.collectionStatus==='complete'&&report.missing.length===0&&report.bytes===report.receivedBytes&&report.bytes>0&&report.bytes<=ROUND_EXPORT_LIMITS.bytes&&report.rowsWritten===0&&report.rowsRead>0&&report.rowsRead<=ROUND_EXPORT_LIMITS.rowsRead&&report.statements>0&&report.statements<=ROUND_EXPORT_LIMITS.statements&&report.legs===7&&report.entries>=7&&report.horseForm>0&&report.driverForm>0&&report.trainerForm>0&&report.sections===17;
  return report;
}
export async function handleRoundExportVerification(request,env,runAuthenticatedExport){
  if(!roundExportVerificationAuthorized(request,env))return json({error:'unauthorized'},401);
  if(used)return json({error:'verification_already_attempted'},429);
  used=true;
  try{
    const lookup=await env.DB.prepare("SELECT id FROM game_rounds INDEXED BY idx_rounds_type_date WHERE game_type=? AND round_date=? LIMIT 2").bind(TARGET_GAME,TARGET_DATE).all();
    if(lookup.results?.length!==1||lookup.meta?.rows_written!==0||!Number.isSafeInteger(lookup.meta?.rows_read)||lookup.meta.rows_read>10)return json({error:'fixed_round_unavailable'},409);
    // This cookie is generated and consumed entirely inside the Worker. It is
    // never returned, logged, saved, or sent over the network. The exact normal
    // app authentication and export handler are exercised, with the original
    // budget and rate limiter. No API authorization is granted to the caller.
    const cookie=(await createAppSessionCookie(env)).split(';')[0];
    const url=new URL(ROUND_EXPORT_PATH,request.url);url.searchParams.set('round_id',lookup.results[0].id);
    const response=await runAuthenticatedExport(new Request(url,{headers:{cookie,'x-kentaurai-export':'1','sec-fetch-site':'same-origin'}}),env);
    const report=await summarizeRoundExportResponse(response);
    return json({deploymentSha:env.KENTAURAI_DEPLOY_SHA,target:{game:TARGET_GAME,date:TARGET_DATE},lookupRowsRead:lookup.meta.rows_read,...report},report.passed?200:409);
  }catch{return json({error:'verification_unavailable'},503);}
}
