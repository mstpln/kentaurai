// Called only after guarded deployment with the exact-SHA temporary capability.
// Public output is allowlisted aggregate counters and fixed failure codes.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// One owner-authorized release can audit at most one round of each product.
// Match the established bounded manual audit envelope per product. The
// Worker still enforces the ordinary 250k/45s per-operation safety stop.
// No automatic retries, continuation, historical scan or write is enabled.
const MAX_PRODUCT_ROWS=1_000_000,MAX_TOTAL_ROWS=2*MAX_PRODUCT_ROWS;
const MAX_LEG_ROWS=250_000,MAX_MS=12*60_000;
const fields=['money','winRate','earningsPerStart','age','currentYear','previousYear','firstPrize','firstPrizeCoverage','first200','last400','record','formSequence','formArithmetic','equipment','market'];
const reasons=['starts_below_known','podium_below_known','capacity_below_known'];
const counters=['matched','mismatched','unknown','sourceConflicts'];
const workerStages=new Set(['sample_round','cutoff','card_read','raw_comparison','extended_comparison']);
class VerificationFailure extends Error {
  constructor(code){super(code);this.code=code;}
}
const fail=code=>{throw new VerificationFailure(code);};
function count(n){if(!Number.isSafeInteger(n)||n<0)fail('invalid_counter');return n;}
function fixedCounts(value,names){return Object.fromEntries(names.map(k=>[k,count(value?.[k])]));}

// Keep separate bounded product, total and per-request gates. In particular,
// a failed source comparison is never converted into a successful release.
export async function verifyDeployedHorseCards({workerUrl,token,deploymentSha,fetchImpl=fetch,now=Date.now,log=()=>{}}){
  let available=0,rowsRead=0,rowsWritten=0,rawReads=0,legsVerified=0;
  let product=null,legNumber=null,httpStatus=null,workerStage=null,productRowsRead=0;
  try {
    let base;
    try{base=new URL(workerUrl);}catch{fail('invalid_configuration');}
    if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||
      !/^[a-f0-9]{64}$/.test(token||'')||!/^[a-f0-9]{40}$/.test(deploymentSha||''))fail('invalid_configuration');
    const deadline=now()+MAX_MS;
    for(const type of ['V75','V86']){
      const legCount=type==='V75'?7:8;
      productRowsRead=0;
      for(let leg=1;leg<=legCount;leg++){
        product=type;legNumber=leg;httpStatus=null;workerStage=null;
        if(now()>deadline)fail('time_budget');
        if(rowsRead>=MAX_TOTAL_ROWS||productRowsRead>=MAX_PRODUCT_ROWS)fail('row_budget');
        const url=new URL('/v1/diagnostics/horse-cards?product='+product+'&leg='+leg,base);
        let response;
        try{response=await fetchImpl(url,{headers:{authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(90000)});}
        catch{fail('request_failed');}
        if(!Number.isSafeInteger(response?.status)||response.status<100||response.status>599)fail('invalid_response');
        httpStatus=response.status;
        let d;
        try{d=await response.json();}catch{fail('invalid_json');}
        if(d?.readOnly!==true||d.mode!=='raw'||d.deploymentSha!==deploymentSha||
          d.selection?.product!==product||d.selection?.legNumber!==leg||typeof d.passed!=='boolean')fail('response_contract');
        const cost={rowsRead:count(d.cost?.rowsRead),rowsWritten:count(d.cost?.rowsWritten),rawReads:count(d.cost?.rawReads)};
        rowsRead+=cost.rowsRead;productRowsRead+=cost.rowsRead;rowsWritten+=cost.rowsWritten;rawReads+=cost.rawReads;
        const report=d.reports?.[product];
        if(workerStages.has(report?.errorStage))workerStage=report.errorStage;
        // Report bounded, aggregate cost and stage before applying the gate.
        // Never print the remote response or exception body.
        log({event:'horse_card_leg_cost',product,legNumber,httpStatus,workerStage,cost,cumulativeRowsRead:rowsRead,productRowsRead});
        if(rowsWritten!==0)fail('unexpected_write');
        if(cost.rawReads>4)fail('raw_read_budget');
        if(cost.rowsRead>MAX_LEG_ROWS)fail('leg_row_budget');
        if(rowsRead>MAX_TOTAL_ROWS||productRowsRead>MAX_PRODUCT_ROWS)fail('row_budget');
        if(leg===1&&httpStatus===200&&d.noSample===true&&report?.sampleAvailable===false&&!report.errorStage){
          log({product,sampleAvailable:false});break;
        }
        if(leg===1)available++;
        if(report?.errorStage)fail('worker_stage_failed');
        if(!report?.sampleAvailable||!report.sourceAvailable)fail('source_unavailable');
        const checks=Object.fromEntries(fields.map(key=>[key,fixedCounts(report.checks?.[key],counters)]));
        const safe={product,legNumber,cards:count(report.cards),checks,
          annualConflictReasons:fixedCounts(report.annualConflictReasons,reasons),
          invariantFailures:count(report.invariantFailures),passed:d.passed};
        log(safe);
        if(safe.cards===0||safe.cards>20||safe.invariantFailures!==0||
          Object.values(checks).some(c=>c.mismatched!==0||c.matched+c.mismatched+c.unknown+c.sourceConflicts!==safe.cards))fail('comparison_failed');
        if(httpStatus!==200||!d.passed)fail('worker_gate_failed');
        legsVerified++;
      }
    }
    if(!available||!legsVerified)fail('no_sample');
    return {readOnly:true,mode:'raw',passed:true,availableProducts:available,legsVerified,rowsRead,rowsWritten,rawReads};
  }catch(error){
    return {readOnly:rowsWritten===0,mode:'raw',passed:false,
      reason:error instanceof VerificationFailure?error.code:'verification_failed',
      product,legNumber,httpStatus,workerStage,availableProducts:available,legsVerified,rowsRead,rowsWritten,rawReads,productRowsRead};
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const token=readFileSync(process.env.RUNNER_TEMP+'/kentaurai-horse-card-verify-token','utf8');
    const result=await verifyDeployedHorseCards({workerUrl:process.env.WORKER_URL,token,deploymentSha:process.env.GITHUB_SHA,
      log:value=>console.log(JSON.stringify(value))});
    console.log(JSON.stringify(result));
    if(!result.passed){console.error('horse_card_raw_verification_unavailable');process.exitCode=1;}
  }catch{
    console.error('horse_card_raw_verification_unavailable');
    process.exitCode=1;
  }
}
