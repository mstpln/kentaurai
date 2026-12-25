// Fixed, one-shot, read-only diagnostic; no identities, SQL, payloads, or raw errors logged.
import { getUpcomingLegHorseForms } from '../src/routes/upcoming-games.js';
import { loadMarketDeadlineV3 } from '../src/analysis-market-pack-v3.js';
import { collectPreMarketAnalysisDataV3 } from '../src/analysis-pack-v3.js';
const CAP=250000, REQUESTS=100, MAX_MS=120000;
const AS_OF='2026-12-25T12:30:00Z';
const cost={requests:0,rowsRead:0,rowsWritten:0,unknownReadCost:false};
const stages=[];
let stopped=false,tail=Promise.resolve(),active='select_round',lastQuery=null;
const started=Date.now();
function classify(error){
 const s=String(error?.message||error||'').toLowerCase();
 if(s.includes('missing') && s.includes('observation') || s.includes('without an as-of official observation'))return 'missing_official_observation';
 if(s.includes('no verified')&&s.includes('cutoff'))return 'missing_cutoff';
 if(s.includes('too many sql variables')||s.includes('too many bound')||s.includes('parameter count'))return 'bind_limit';
 if(s.includes('no such index'))return 'missing_index';
 if(s.includes('no such table')||s.includes('no such column'))return 'schema_missing';
 if(s.includes('quota')||s.includes('daily row')||s.includes('too many requests')||s.includes('rate limit'))return 'quota_or_rate_limit';
 if(s.includes('cpu')||s.includes('too many steps')||s.includes('timed out')||s.includes('timeout')||s.includes('abort'))return 'query_timeout_or_cpu';
 if(s.includes('malformed json'))return 'malformed_json';
 if(s.includes('database is locked')||s.includes('database is busy'))return 'database_busy';
 if(s.includes('not authorized')||s.includes('authentication')||s.includes('permission'))return 'permission';
 if(s.includes('readonly')||s.includes('read_only'))return 'read_only_rejected';
 if(s.includes('diagnostic_budget'))return 'budget';
 if(s.includes('diagnostic_metadata'))return 'metadata_unavailable';
 if(s.includes('round must contain'))return 'round_shape';
 if(s.includes('not found'))return 'not_found';
 if(s.includes('market leak')||s.includes('market-blind'))return 'market_leak';
 return 'other';
}
function kind(sql){
 if(sql.includes('WITH distinct_candidates'))return 'horse_form_targets';
 if(sql.includes('WITH latest_x AS')&&sql.includes('earnings_sek'))return 'horse_form_field';
 if(sql.includes('idx_normalized_observations_entity')&&sql.includes('careerEarningsSek'))return 'historical_earnings';
 if(sql.includes('system_count'))return 'round_summary';
 if(sql.includes('active_entries'))return 'round_legs';
 if(sql.includes('first_leg_start'))return 'round_cutoff';
 if(sql.includes('ROW_NUMBER')&&sql.includes('normalized_observations'))return 'read_observations';
 if(sql.includes('horse_stat_snapshots'))return 'horse_snapshots';
 if(sql.includes('race_result'))return 'result_context';
 return 'indexed_read';
}
const account=process.env.CLOUDFLARE_ACCOUNT_ID||'',token=process.env.CLOUDFLARE_API_TOKEN||'',database=process.env.D1_DATABASE_ID||'';
if(!/^[a-f0-9]{32}$/i.test(account)||!/^[a-f0-9-]{36}$/i.test(database)||!token||/[\r\n]/.test(token))throw Error('diagnostic_configuration');
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+database+'/query';
function prepare(sql){
 const clean=sql.trim().replace(/;\s*$/,'').replace(/'(?:''|[^'])*'/g,"''").replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
 if(!/^(SELECT|WITH)\b/i.test(clean)||/;|\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b/i.test(clean)){stopped=true;throw Error('read_only_rejected')}
 function bound(params=[]){
  function all(){
   const job=tail.then(async()=>{
    if(stopped||cost.rowsRead>=CAP||cost.requests>=REQUESTS||Date.now()-started>MAX_MS){stopped=true;throw Error('diagnostic_budget')}
    if(params.length>100){stopped=true;throw Error('too many bound parameters')}
    cost.requests++;
    const label=kind(sql),before=cost.rowsRead;
    lastQuery={stage:active,query:label,request:cost.requests,rowsReadBefore:before};
    try{
     const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(20000)});
     // The endpoint is fixed and only decoded in memory. Guard output size.
     const stream=response.body?.getReader();
     if(!stream)throw Error('diagnostic_metadata');
     const parts=[];let n=0;
     try{for(;;){const {done,value}=await stream.read();if(done)break;n+=value.byteLength;if(n>8*1024*1024){await stream.cancel();throw Error('diagnostic_metadata')}parts.push(value)}}finally{stream.releaseLock()}
     const buffer=new Uint8Array(n);let offset=0;for(const part of parts){buffer.set(part,offset);offset+=part.byteLength}
     const payload=JSON.parse(new TextDecoder().decode(buffer)),row=payload.result?.[0],meta=row?.meta;
     if(!response.ok||payload.success!==true||row?.success!==true){
      const errorText=[response.status,...(payload.errors||[]).map(e=>e.message),row?.error].filter(Boolean).join(' ');
      lastQuery.failure=classify(errorText);lastQuery.httpStatus=response.status;
      if(response.status===429)lastQuery.failure='quota_or_rate_limit';
      throw Error(errorText);
     }
     if(!Array.isArray(row.results)||!Number.isSafeInteger(meta?.rows_read)||meta.rows_read<0||meta.rows_written!==0||meta.changed_db===true)throw Error('diagnostic_metadata');
     cost.rowsRead+=meta.rows_read;
     lastQuery.rowsRead=meta.rows_read;
     if(cost.rowsRead>CAP){stopped=true;throw Error('diagnostic_budget')}
     return {results:row.results,meta};
    }catch(error){
     stopped=true; // Unknown cost of a failed D1 statement: no further queries.
     if(!Object.hasOwn(lastQuery,'rowsRead'))cost.unknownReadCost=true;
     lastQuery.failure??=classify(error);
     throw error;
    }
   });
   tail=job.catch(()=>{});return job;
  }
  return {bind:(...args)=>bound(args),all,first:async column=>{const row=(await all()).results[0]??null;return row&&column!==undefined?row[column]:row}};
 }
 return bound();
}
const env={DB:{prepare}};
async function step(name,fn){
 active=name;const before=cost.rowsRead;
 try {const value=await fn();stages.push({stage:name,ok:true,rowsRead:cost.rowsRead-before});return value}
 catch(error){stages.push({stage:name,ok:false,reason:classify(error),rowsRead:cost.rowsRead-before});return null}
}
const target=await step('select_round',async()=> {
 const {results}=await env.DB.prepare(`SELECT gr.id FROM game_rounds gr INDEXED BY idx_rounds_type_date
  JOIN game_legs gl ON gl.game_round_id=gr.id AND gl.leg_number=1
  JOIN races r ON r.id=gl.race_id JOIN tracks t ON t.id=r.track_id
  WHERE gr.game_type='V75' AND gr.round_date='2026-12-25' AND lower(t.canonical_name)=lower('Umåker') LIMIT 2`).all();
 return results.length===1 ? results[0] : null;
});
let cutoff=null,coverage=null,form=null,collector=null;
if(target&&!stopped){
 const deadline=await step('cutoff',()=>loadMarketDeadlineV3(env,target.id,AS_OF));
 if(deadline)cutoff={quality:deadline.deadline_quality,source:deadline.deadline_source};
 coverage=await step('coverage',async()=>{
  const counts=await env.DB.prepare(`WITH target AS (
    SELECT gl.race_id,re.id entry_id FROM game_legs gl
    JOIN race_entries re INDEXED BY idx_entries_race ON re.race_id=gl.race_id WHERE gl.game_round_id=?
  ), facts AS (
    SELECT race_id,entry_id,EXISTS(SELECT 1 FROM normalized_observations o INDEXED BY idx_normalized_observations_entity
     JOIN source_records sr ON sr.id=o.source_record_id WHERE o.entity_type='race_entry' AND o.entity_id=target.entry_id
      AND sr.source_type='official_provider' AND julianday(o.observed_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)) has_entry,
     EXISTS(SELECT 1 FROM normalized_observations o INDEXED BY idx_normalized_observations_entity JOIN source_records sr ON sr.id=o.source_record_id
      WHERE o.entity_type='race' AND o.entity_id=target.race_id AND sr.source_type='official_provider'
       AND julianday(o.observed_at)<=julianday(?) AND julianday(sr.fetched_at)<=julianday(?)) has_race FROM target
  ) SELECT COUNT(*) entries,SUM(has_entry) observed_entries,COUNT(DISTINCT race_id) races,
      COUNT(DISTINCT CASE WHEN has_race THEN race_id END) observed_races FROM facts`).bind(target.id,AS_OF,AS_OF,AS_OF,AS_OF).first();
  return counts;
 });
 if(!stopped){
  form=await step('first_leg_form',async()=>{
   const data=await getUpcomingLegHorseForms(env,target.id,1,{asOfInstant:AS_OF});
   return data?{starters:data.forms.length,scored:data.forms.filter(f=>f.score!=null).length}:null;
  });
 }
 if(!stopped&&cutoff&&coverage?.entries===coverage?.observed_entries&&coverage?.races===coverage?.observed_races){
  collector=await step('export_sports_collector',async()=>{
   const data=await collectPreMarketAnalysisDataV3(env,target.id,{asOf:AS_OF,standaloneRoundExport:true,onStage:info=>{
    active='collector_'+info.stage;
    stages.push({stage:active,ok:info.ok});
   }});
   return {legs:data.legs.length,entries:data.legs.reduce((n,leg)=>n+leg.entries.length,0)};
  });
 }
}
await tail;
console.log(JSON.stringify({diagnostic:'umaker_2026_12_25',asOf:AS_OF,targetFound:!!target,cutoff,coverage,form,collector,stages,cost,lastQuery,stopped}));
