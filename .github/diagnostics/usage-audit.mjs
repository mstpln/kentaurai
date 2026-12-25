import {getCloudflareUsage} from '../../src/settings-drift.js';
import {loadWorkersAccountUsage} from '../../src/cloudflare-workers-usage.js';
import {readFileSync} from 'node:fs';
const out=(kind,data)=>console.log('USAGE_AUDIT '+JSON.stringify({kind,data}));
const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
const dateKey=d=>d.toISOString().slice(0,10);
const dayMs=86400000,now=new Date(),today=new Date(now.toISOString().slice(0,10)+'T00:00:00Z');
const start=new Date(+today-28*dayMs),lastComplete=new Date(+today-dayMs);
const accountId=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_USAGE_API_TOKEN;
const databaseId='d8189e0e-6127-4ef2-88cc-534cb2217340';
const finite=(x)=>{if(num(x)===null)throw new Error('invalid_metric');return x};
async function graphql(query,variables){
  const res=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(25000)});
  const data=await res.json();if(!res.ok||data.errors?.length||!data.data)throw new Error('graphql_unavailable');return data;
}
function account(data){const a=data.data?.viewer?.accounts;if(!Array.isArray(a)||a.length!==1)throw new Error('account_unavailable');return a[0];}
function daily(rows,kind){
 if(!Array.isArray(rows)||rows.length>=10000)throw new Error('incomplete_groups');
 const map=new Map();for(const row of rows){const date=row.dimensions?.date;if(!/^20\d\d-\d\d-\d\d$/.test(date))throw new Error('invalid_date');const v=map.get(date)||{date,rowsRead:0,rowsWritten:0,operations:0};if(kind==='d1'){v.rowsRead+=finite(row.sum?.rowsRead);v.rowsWritten+=finite(row.sum?.rowsWritten);}else v.operations+=finite(row.sum?.requests);map.set(date,v);}
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(x=>kind==='d1'?{date:x.date,rowsRead:x.rowsRead,rowsWritten:x.rowsWritten}:{date:x.date,operations:x.operations});
}
const safeErr=(section)=>out(section,{available:false});
if(!accountId||!token)throw new Error('usage_configuration_missing');
out('window',{from:dateKey(start),through:dateKey(lastComplete),today:dateKey(today),observedAt:now.toISOString(),todayIncomplete:true});
const usage=await getCloudflareUsage(process.env,{now,includeDailyUsage:true,includeWorkersUsage:true,includeR2DailyUsage:true,includeQueryInsights:false});
if(usage.available===false||!usage.billingPeriod){safeErr('billing');}else{
 out('billing',{period:usage.billingPeriod,metrics:usage.metrics.map(m=>({id:m.id,used:num(m.used),limit:num(m.limit),unit:m.unit,billingCost:num(m.billingCost),billingCurrency:m.billingCurrency||null,billingCostSource:m.billingCostSource||null,scope:m.scope||'project_or_bucket',approximate:Boolean(m.approximate)})),additional:usage.additional,dailyProject:usage._dailyUsage});
}
const cycleStart=usage.billingPeriod?.start?new Date(usage.billingPeriod.start):start;
const queryStart=new Date(Math.min(+start,+cycleStart));
try{
 const report=account(await graphql(`query AuditD1($accountTag:string!,$databaseId:string!,$start:Date,$end:Date){viewer{accounts(filter:{accountTag:$accountTag}){all:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$end}){dimensions{date} sum{rowsRead rowsWritten}} project:d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$end,databaseId:$databaseId}){dimensions{date} sum{rowsRead rowsWritten}}}}}`,{accountTag:accountId,databaseId,start:dateKey(queryStart),end:dateKey(today)}));
 out('d1_daily',{all:daily(report.all,'d1'),project:daily(report.project,'d1')});
}catch{safeErr('d1_daily');}
try{
 const report=account(await graphql(`query AuditD1Storage($accountTag:string!,$start:Date,$end:Date){viewer{accounts(filter:{accountTag:$accountTag}){d1StorageAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$end},orderBy:[date_DESC]){dimensions{date databaseId} max{databaseSizeBytes}}}}}`,{accountTag:accountId,start:dateKey(new Date(+today-6*dayMs)),end:dateKey(today)}));
 const latest=new Map();for(const row of report.d1StorageAdaptiveGroups||[]){const dt=row.dimensions?.date,id=row.dimensions?.databaseId;if(!id||!/^20\d\d-\d\d-\d\d$/.test(dt))throw Error('storage_unavailable');const bytes=finite(row.max?.databaseSizeBytes);if(!latest.has(id)||latest.get(id).date<dt)latest.set(id,{date:dt,bytes});} if(!latest.size||report.d1StorageAdaptiveGroups.length>=10000)throw Error('storage_unavailable');
 out('d1_account_storage',{bytes:[...latest.values()].reduce((sum,x)=>sum+x.bytes,0),databases:latest.size,earliestObservation:[...latest.values()].map(x=>x.date).sort()[0]});
}catch{safeErr('d1_account_storage');}
try{
 const report=account(await graphql(`query AuditR2Ops($accountTag:string!,$start:Date!,$end:Date!){viewer{accounts(filter:{accountTag:$accountTag}){r2OperationsAdaptiveGroups(limit:10000,filter:{date_geq:$start,date_leq:$end}){dimensions{date} sum{requests}}}}}`,{accountTag:accountId,start:dateKey(start),end:dateKey(today)}));
 out('r2_daily',daily(report.r2OperationsAdaptiveGroups,'r2'));
}catch{safeErr('r2_daily');}
for(let i=0;i<4;i++){
 const from=new Date(+start+i*7*dayMs),end=new Date(+from+7*dayMs-1);
 try{const r=await loadWorkersAccountUsage(graphql,{accountId,periodStart:from.toISOString(),dayStart:dateKey(end)+'T00:00:00Z',end:end.toISOString()});out('workers_week',{from:dateKey(from),through:dateKey(end),requests:r.period.requests,errors:r.period.errors,cpuMs:r.period.cpuMs,approximate:true});}catch{out('workers_week',{from:dateKey(from),through:dateKey(end),available:false});}
}
