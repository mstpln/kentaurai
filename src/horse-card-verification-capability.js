import { diagnoseHorseCards, summarizeHorseCardReports } from './horse-card-verification.js';
import { observeD1Operation } from './cost-safety.js';

export const HORSE_CARD_VERIFY_PATH='/v1/diagnostics/horse-cards';
const MAX_AGE_MS=30*60_000;
const MAX_RAW_BYTES=8*1024*1024;
function json(data,status) {
  return new Response(JSON.stringify(data),{status,headers:{
    'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'
  }});
}

// No permanent admin credential, arbitrary query inputs or mutation routes.
// The release injects a short-lived capability bound to the exact code SHA.
// Only fixed product/leg selectors are permitted, never arbitrary IDs or SQL.
function verificationSelection(url){
  if(!url.search)return {};
  const m=/^\?product=(V75|V86)&leg=([1-8])$/.exec(url.search);
  if(!m||m[1]==='V75'&&m[2]==='8')return null;
  return {product:m[1],legNumber:Number(m[2])};
}
export function horseCardVerificationAuthorized(request,env,now=Date.now()) {
  const url=new URL(request.url);
  if (request.method!=='GET'||url.pathname!==HORSE_CARD_VERIFY_PATH||!verificationSelection(url)) return false;
  const raw=env?.HORSE_CARD_VERIFY_CAPABILITY;
  if (typeof raw!=='string'||raw.length>512||!Number.isSafeInteger(now)) return false;
  let c;try {c=JSON.parse(raw);} catch {return false;}
  if (!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==4||
    !/^[a-f0-9]{64}$/.test(c.token||'')||!Number.isSafeInteger(c.issued_at)||!Number.isSafeInteger(c.expires_at)||
    !/^[a-f0-9]{40}$/.test(c.deployment_sha||'')||c.deployment_sha!==env.KENTAURAI_DEPLOY_SHA||
    c.issued_at>now||c.expires_at<=now||c.expires_at-c.issued_at>MAX_AGE_MS) return false;
  const actual=request.headers.get('authorization')||'',expected='Bearer '+c.token;
  if (actual.length!==expected.length) return false;
  let difference=0;
  for(let i=0;i<expected.length;i++) difference|=actual.charCodeAt(i)^expected.charCodeAt(i);
  return difference===0;
}

export async function handleHorseCardVerification(request,env) {
  if (!horseCardVerificationAuthorized(request,env)) return json({error:'unauthorized'},401);
  if (!env.DB||!env.RAW_BUCKET?.get) return json({error:'horse_card_verification_unavailable'},503);
  const selection=verificationSelection(new URL(request.url));
  // One bounded selected leg per request (legacy no-query first-leg mode
  // remains supported). Each object is bounded and
  // content-addressed. No raw bytes or identities can enter the response.
  let rawReads=0;
  const bucket={async get(key){
    if (!/^raw\/official_provider\/[a-f0-9]{64}\.json$/.test(key)||++rawReads>4) return null;
    const object=await env.RAW_BUCKET.get(key);
    if (!object||!Number.isSafeInteger(object.size)||object.size<1||object.size>MAX_RAW_BYTES) return null;
    return object;
  }};
  try {
    const observed=await observeD1Operation({DB:env.DB,RAW_BUCKET:bucket},'horse_card_release_verification',
      safeEnv=>diagnoseHorseCards(safeEnv,new Date(),{...selection,includeExtended:true}));
    const summary=summarizeHorseCardReports(observed.value);
    const safe=!observed.safetyStop&&observed.metrics.rowsWritten===0;
    const passed=summary.passed&&safe;
    const noSample=safe&&selection.product!=null&&selection.legNumber===1
      &&observed.value[selection.product]?.sampleAvailable===false&&!observed.value[selection.product]?.errorStage;
    return json({readOnly:true,mode:'raw',deploymentSha:env.KENTAURAI_DEPLOY_SHA,passed,noSample,
      selection, reports:observed.value,cost:{rowsRead:observed.metrics.rowsRead,rowsWritten:observed.metrics.rowsWritten,rawReads}},passed||noSample?200:409);
  } catch {
    return json({error:'horse_card_verification_unavailable'},503);
  }
}
