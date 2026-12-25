import {readFileSync} from 'node:fs';
const raw=JSON.parse(readFileSync(process.env.REPORT_FILE,'utf8'));if(!Array.isArray(raw)||raw.some(r=>r.success!==true))throw new Error('morning_audit_unavailable');
const allow=new Set(['live_capture_morning','live_normalize_morning','official_daily_incremental','post_race_settlement','manual_system_settlement','xlabs_daily_incremental','recent_start_points_promotion','recent_official_snapshot_promotion']);
const states=new Set(['success','failed','running']);const statusSet=new Set(['idle','running_source','completed_source','source_gap','unknown']);
const numeric=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
const cost=m=>m&&typeof m==='object'?{rowsRead:numeric(m.rowsRead),rowsWritten:numeric(m.rowsWritten),durationMs:numeric(m.durationMs),d1DurationMs:numeric(m.d1DurationMs)}:null;
const parse=x=>typeof x==='string'?JSON.parse(x):x;
for(const r of raw.flatMap(x=>x.results||[])){
 if(!/^20\d\d-\d\d-\d\d$/.test(r.day)||!states.has(r.status))throw Error('invalid_orchestrator_record');
 const parts=parse(r.parts)||[];
 const stages=parts.filter(p=>allow.has(p.name)).map(p=>{const x={name:p.name,ok:p.ok===true,skipped:Boolean(p.skipped),safetyStop:Boolean(p.safetyStop),cost:cost(p.cost)};
 if(p.name==='live_normalize_morning'){const v=p.result||{};Object.assign(x,{runCount:numeric(v.runCount),maxRuns:numeric(v.maxRuns),completedSources:numeric(v.completedSources),sourceGaps:numeric(v.sourceGaps),finalStatus:statusSet.has(v.finalStatus)?v.finalStatus:null,pausedByBudget:Boolean(v.pausedByBudget),budgetMetrics:cost(v.budgetMetrics)});}return x;});
 console.log('USAGE_AUDIT '+JSON.stringify({kind:'morning',data:{day:r.day,status:r.status,recovery:Boolean(r.recovery),safetyStopped:Boolean(r.stopped),total:cost(parse(r.total)),stages}}));
}
console.log('USAGE_AUDIT '+JSON.stringify({kind:'morning_meta',data:{rows:raw.reduce((n,r)=>n+(r.results?.length||0),0),sqlRowsRead:raw.reduce((n,r)=>n+(r.meta?.rows_read||0),0),sqlRowsWritten:raw.reduce((n,r)=>n+(r.meta?.rows_written||0),0)}}));
