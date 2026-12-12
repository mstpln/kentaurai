// Called only after guarded deployment with the exact-SHA temporary capability.
// All printed values are aggregate counters from the reviewed private Worker.
import { readFileSync } from 'node:fs';
const fail=()=>new Error('horse_card_raw_verification_unavailable');
try {
  const base=new URL(process.env.WORKER_URL);
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)throw fail();
  const token=readFileSync(process.env.RUNNER_TEMP+'/kentaurai-horse-card-verify-token','utf8');
  if(!/^[a-f0-9]{64}$/.test(token))throw fail();
  let available=0,rowsRead=0,rawReads=0,legsVerified=0;
  const deadline=Date.now()+12*60_000;
  const fields=['money','winRate','earningsPerStart','age','currentYear','previousYear','firstPrize','firstPrizeCoverage','first200','last400','record','formSequence','formArithmetic','equipment','market'];
  const reasons=['starts_below_known','podium_below_known','capacity_below_known'];
  const counters=['matched','mismatched','unknown','sourceConflicts'];
  function count(n){if(!Number.isSafeInteger(n)||n<0)throw fail();return n;}
  function fixedCounts(value,names){return Object.fromEntries(names.map(k=>[k,count(value?.[k])]));}
  for(const product of ['V75','V86']){
    const legCount=product==='V75'?7:8;
    for(let leg=1;leg<=legCount;leg++){
      if(Date.now()>deadline||rowsRead>500000)throw fail();
      const url=new URL('/v1/diagnostics/horse-cards?product='+product+'&leg='+leg,base);
      const response=await fetch(url,{headers:{authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(90000)});
      const d=await response.json();
      if(d.readOnly!==true||d.mode!=='raw'||d.deploymentSha!==process.env.GITHUB_SHA
        ||d.selection?.product!==product||d.selection?.legNumber!==leg||typeof d.passed!=='boolean')throw fail();
      if(count(d.cost?.rowsWritten)!==0)throw fail();
      rowsRead+=count(d.cost?.rowsRead);rawReads+=count(d.cost?.rawReads);
      if(rowsRead>500000)throw fail();
      const report=d.reports?.[product];
      if(leg===1&&response.status===200&&d.noSample===true&&report?.sampleAvailable===false&&!report.errorStage){
        console.log(JSON.stringify({product,sampleAvailable:false}));break;
      }
      if(leg===1)available++;
      if(!report?.sampleAvailable||!report.sourceAvailable)throw fail();
      const checks=Object.fromEntries(fields.map(key=>[key,fixedCounts(report.checks?.[key],counters)]));
      const safe={product,legNumber:leg,cards:count(report.cards),checks,
        annualConflictReasons:fixedCounts(report.annualConflictReasons,reasons),
        invariantFailures:count(report.invariantFailures),passed:d.passed};
      console.log(JSON.stringify(safe));
      if(response.status!==200||!d.passed||safe.cards===0||safe.invariantFailures!==0
        ||Object.values(checks).some(c=>c.mismatched!==0||c.matched+c.mismatched+c.unknown+c.sourceConflicts!==safe.cards))throw fail();
      legsVerified++;
    }
  }
  if(!available||!legsVerified)throw fail();
  console.log(JSON.stringify({readOnly:true,mode:'raw',passed:true,availableProducts:available,legsVerified,rowsRead,rowsWritten:0,rawReads}));
} catch {
  console.error('horse_card_raw_verification_unavailable');
  process.exitCode=1;
}
