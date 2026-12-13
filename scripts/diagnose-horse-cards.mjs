// Read-only candidate verification against real private D1/R2 data.
// Public output is restricted to fixed aggregate counters. No payload,
// race/horse/source identifiers, amounts, names or private errors are logged.
import { pathToFileURL } from 'node:url';
import { appendFileSync } from 'node:fs';
import { compareHorseCardSample, diagnoseHorseCards, readIndexedCurrentGameHorseFacts, summarizeHorseCardReports } from '../src/horse-card-verification.js';
export { compareHorseCardSample, diagnoseHorseCards };

const MAX_BYTES=8*1024*1024,MAX_REQUESTS=200,MAX_ROWS=500000;
const failure=()=>new Error('horse_card_diagnostic_unavailable');
async function bytes(response,limit=MAX_BYTES) {
  if (!response.body?.getReader) throw failure();
  const length=response.headers.get('content-length');
  if (length!=null&&(!/^\d+$/.test(length)||Number(length)>limit)) {
    await response.body.cancel();throw failure();
  }
  const reader=response.body.getReader(),chunks=[];
  let size=0,done=false;
  try {
    while (true) {
      const part=await reader.read();
      if (part.done) {done=true;break;}
      size+=part.value.byteLength;
      if (size>limit) throw failure();
      chunks.push(part.value);
    }
    const result=new Uint8Array(size);
    let offset=0;
    for (const chunk of chunks) {result.set(chunk,offset);offset+=chunk.byteLength;}
    return result;
  } finally {if (!done) await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createReadOnlyHorseCardEnv(config,{fetchImpl=fetch}={}) {
  const account=config.CLOUDFLARE_ACCOUNT_ID,db=config.D1_DATABASE_ID,token=config.CLOUDFLARE_API_TOKEN;
  if (!/^[a-f0-9]{32}$/i.test(account||'')||!/^[a-f0-9-]{36}$/i.test(db||'')
    ||typeof token!=='string'||!token||/[\r\n]/.test(token)) throw failure();
  const base='https://api.cloudflare.com/client/v4/accounts/'+account;
  const cost={requests:0,rowsRead:0,rowsWritten:0,rawObjects:0};
  const stages={},errors={};
  let failed=false,queue=Promise.resolve();
  function reject(stage,reason) {
    failed=true;
    errors[stage]??=reason;
    return failure();
  }
  function stageFor(sql) {
    if (sql.includes('stat_events')) return 'statistics';
    if (sql.includes('record_events')) return 'records';
    if (sql.includes('verified_live_age')) return 'entries';
    if (sql.includes('AS money_sek')) return 'money';
    if (sql.includes('prior_race_id')) return 'prior_results';
    if (sql.includes('xd.first_200_time')) return 'telemetry';
    if (sql.includes('eq.verification_status')) return 'equipment';
    if (sql.includes('raw_object_key')) return 'archive_source';
    if (sql.includes('x.external_id')) return 'horse_mapping';
    if (sql.includes('first_leg_start')) return 'sample_round';
    if (sql.includes('active_entries')) return 'round_legs';
    if (sql.includes('system_count')) return 'round';
    return 'other_read';
  }
  async function request(stage,url,method,body) {
    if (++cost.requests>MAX_REQUESTS||cost.rowsRead>MAX_ROWS) throw reject(stage,'budget');
    try {
      return await fetchImpl(url,{method,redirect:'manual',signal:AbortSignal.timeout(25000),
        headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},body});
    } catch (error) {
      throw reject(stage,error?.name==='TimeoutError'||error?.name==='AbortError'?'timeout':'transport');
    }
  }
  const DB={prepare(sql) {
    const stage=stageFor(sql);
    const code=sql.replace(/'(?:''|[^'])*'/g,"''").replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
    if (!/^\s*(SELECT|WITH)\b/i.test(code)||/;|\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM)\b/i.test(code)) throw reject(stage,'not_readonly');
    let params=[];
    async function read() {
      const stageCost=stages[stage]??={requests:0,rowsRead:0};
      stageCost.requests++;
      try {
        const res=await request(stage,base+'/d1/database/'+db+'/query','POST',JSON.stringify({sql,params}));
        if (res.status!==200) {await res.body?.cancel();throw reject(stage,'http_'+res.status);}
        const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bytes(res)));
        const row=doc.result?.[0],meta=row?.meta;
        if (doc.success!==true||doc.result?.length!==1||row?.success!==true||!Array.isArray(row.results)) throw reject(stage,'query_failed');
        if (meta?.rows_written!==0||meta.changed_db===true) throw reject(stage,'write_or_unknown');
        if (!Number.isSafeInteger(meta.rows_read)||meta.rows_read<0) throw reject(stage,'invalid_cost');
        cost.rowsRead+=meta.rows_read;stageCost.rowsRead+=meta.rows_read;
        if (cost.rowsRead>MAX_ROWS) throw reject(stage,'row_budget');
        return {results:row.results};
      } catch {
        if (!errors[stage]) throw reject(stage,'invalid_response');
        throw failure();
      }
    }
    // The D1 REST API is not the in-Worker binding. Avoid simultaneous
    // remote queries contending for the same database.
    function all() {
      const result=queue.then(read);
      queue=result.catch(()=>{});
      return result;
    }
    const statement={bind(...values){params=values;return statement;},all,async first(){return (await all()).results[0]??null;}};
    return statement;
  }};
  return {env:{DB},cost,stages,errors,hasFailed:()=>failed};
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const reader=createReadOnlyHorseCardEnv(process.env);
    const now=new Date(),reports={};
    let passed=true,available=0,sourceVerifiedLegs=0,identityOnlyLegs=0;
    for(const product of ['V75','V86']){
      const legs=[];
      for(let legNumber=1;legNumber<=(product==='V75'?7:8);legNumber++){
        const report=await diagnoseHorseCards(reader.env,now,{product,legNumber,readFacts:readIndexedCurrentGameHorseFacts});
        const item=report[product];
        if(legNumber===1&&item?.sampleAvailable===false&&!item.errorStage){reports[product]={sampleAvailable:false};break;}
        if(legNumber===1){available++;reports[product]={sampleAvailable:true,legs};}
        legs.push({legNumber,...item});
        if(item?.identityOnly) identityOnlyLegs++;
        else if(item?.sourceAvailable&&item?.checks?.money?.matched>0) sourceVerifiedLegs++;
        if(!summarizeHorseCardReports(report).passed){passed=false;break;}
      }
      if(!passed||reader.hasFailed())break;
    }
    // Declared-only legs are verified for visibility, not statistical accuracy.
    // The entire run still needs at least one independent mapped-source proof.
    passed=passed&&!reader.hasFailed()&&available>0&&sourceVerifiedLegs>0;
    const report={readOnly:true,mode:'indexed',passed,reports,
      sourceVerifiedLegs,identityOnlyLegs,cost:reader.cost,stages:reader.stages,errors:reader.errors};
    const output=JSON.stringify(report);
    console.log(output);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Horse-card indexed-source verification (not a raw archive check)\n\n'+output+'\n');
    if (!passed) process.exitCode=1;
  } catch {
    console.error('horse_card_diagnostic_unavailable');
    process.exitCode=1;
  }
}
