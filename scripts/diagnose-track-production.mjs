// Read-only bounded private D1 probe. Never log row values, identifiers or raw errors.
const account=process.env.CLOUDFLARE_ACCOUNT_ID||'';
const token=process.env.CLOUDFLARE_API_TOKEN||'';
const database=process.env.D1_DATABASE_ID||'';
if(!/^[a-f0-9]{32}$/i.test(account)||!/^[a-f0-9-]{36}$/i.test(database)||!token)throw Error('missing_credentials');
const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+database+'/query';
const report={readOnly:true,probe:'track-profile',stages:[],totalRowsRead:0,testsRun:0};
let errors=0;
function classify(value){
 const s=String(value||'').toLowerCase();
 if(/no such table|no such column|sql prepare|syntax error|ambiguous column/.test(s))return 'schema_error';
 if(/over limit|too many requests|usage limit|1102/.test(s))return 'limit';
 if(/timeout|deadline|abort/.test(s))return 'timeout';
 if(/unauthorized|permission|authentication/.test(s))return 'permission';
 return 'query_or_transport_error';
}
async function query(stage,sql,params=[],needRows=false){
 if(report.testsRun>=16||report.totalRowsRead>75000)throw Error('diagnostic_budget');
 if(!/^\s*SELECT\b/i.test(sql)||/;|--|\/\*|\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|PRAGMA|ATTACH|DETACH|CREATE|REPLACE)\b/i.test(sql))throw Error('not_read_only');
 const started=Date.now();report.testsRun++;
 let reason=null;
 try{
  const response=await fetch(base,{method:'POST',signal:AbortSignal.timeout(14000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({sql,params})});
  if(!response.ok){reason='http_'+response.status;throw Error(reason)}
  const body=await response.text();
  if(body.length>300000){reason='response_too_large';throw Error(reason)}
  const doc=JSON.parse(body),x=doc.result?.[0];
  if(doc.success!==true||x?.success!==true||!Array.isArray(x.results)){reason=classify(doc.errors?.[0]?.message||x?.error);throw Error(reason)}
  const meta=x.meta||{};
  if(meta.rows_written!==0||meta.changed_db===true)throw Error('unexpected_write');
  const read=Number(meta.rows_read);
  if(!Number.isFinite(read)||read<0)throw Error('invalid_cost');
  report.totalRowsRead+=read;
  report.stages.push({stage,ok:true,elapsedMs:Date.now()-started,rowsRead:read,resultCount:x.results.length});
  return needRows?x.results:[];
 }catch(e){
  const code=reason||((e.name==='TimeoutError'||e.name==='AbortError')?'timeout':classify(e.message));
  report.stages.push({stage,ok:false,elapsedMs:Date.now()-started,code});
  errors++;
  return null;
 }
}
const samples=await query('choose_two_tracks','SELECT id FROM tracks ORDER BY canonical_name LIMIT 2',[],true);
if(samples?.length){
 for(const [idx,x] of samples.entries()){
  const id=x.id,slot=idx+1;if(typeof id!=='string')continue;
  const core=await query('track_'+slot+'_core','SELECT id,canonical_name,city,country_code,lap_length_m,home_stretch_m,curve_radius_m,banking_degrees,width_m,surface,open_stretch_lanes,angled_mobile_wing,start_notes,track_notes,street_address,postal_code,website_url FROM tracks WHERE id=? LIMIT 1',[id],true);
  if(core&&core.length!==1){report.stages.push({stage:'track_'+slot+'_core_shape',ok:false,code:'not_one_row'});errors++}
  await query('track_'+slot+'_facts','SELECT fact_type,numeric_value,evidence_type,source_type,source_url,verified_at,layout_effective_from FROM (SELECT fact_type,numeric_value,evidence_type,source_type,source_url,verified_at,layout_effective_from,id,ROW_NUMBER() OVER (PARTITION BY fact_type ORDER BY COALESCE(layout_effective_from,SUBSTR(verified_at,1,10)) DESC,CASE evidence_type WHEN \'verified\' THEN 0 ELSE 1 END,verified_at DESC,id DESC) AS row_number FROM track_profile_fact_observations WHERE track_id=? AND status=\'active\') WHERE row_number=1 ORDER BY fact_type ASC',[id]);
  await query('track_'+slot+'_first_turn','SELECT race_distance_m,start_method,distance_to_first_turn_m,evidence_type,source_type,source_url,verified_at,layout_effective_from FROM (SELECT race_distance_m,start_method,distance_to_first_turn_m,evidence_type,source_type,source_url,verified_at,layout_effective_from,id,ROW_NUMBER() OVER (PARTITION BY race_distance_m,start_method ORDER BY COALESCE(layout_effective_from,SUBSTR(verified_at,1,10)) DESC,CASE evidence_type WHEN \'verified\' THEN 0 ELSE 1 END,verified_at DESC,id DESC) AS row_number FROM track_first_turn_distances WHERE track_id=? AND status=\'active\') WHERE row_number=1 ORDER BY race_distance_m ASC,start_method ASC',[id]);
  if(idx===0){
   await query('coverage_races','SELECT COUNT(*) AS races, MIN(race_date) AS first_race_date,MAX(race_date) AS last_race_date,SUM(CASE WHEN EXISTS (SELECT 1 FROM race_entries re JOIN race_results rr ON rr.race_entry_id=re.id AND rr.result_status=\'official\' WHERE re.race_id=r.id AND re.scratched=0) THEN 1 ELSE 0 END) AS races_with_results FROM races r WHERE r.track_id=?',[id]);
   await query('coverage_entries','SELECT COUNT(*) AS starts,COUNT(rr.race_entry_id) AS result_starts FROM races r JOIN race_entries re ON re.race_id=r.id AND re.scratched=0 LEFT JOIN race_results rr ON rr.race_entry_id=re.id AND rr.result_status=\'official\' WHERE r.track_id=?',[id]);
   await query('coverage_distances','SELECT r.distance_m,COUNT(*) AS starts FROM races r JOIN race_entries re ON re.race_id=r.id AND re.scratched=0 WHERE r.track_id=? AND r.distance_m IS NOT NULL GROUP BY r.distance_m ORDER BY r.distance_m',[id]);
  }
 }
}
report.passed=errors===0&&samples?.length>0;
console.log(JSON.stringify(report));
if(process.env.GITHUB_STEP_SUMMARY){const {appendFileSync}=await import('node:fs');appendFileSync(process.env.GITHUB_STEP_SUMMARY,
'## Track production read-only probe\n'+
'Passed: **'+String(report.passed)+'**; tested '+report.testsRun+' bounded SELECT queries; total rows read '+report.totalRowsRead+'.\n\n'+
'| Stage | Status | Elapsed ms | Rows read / error |\n|---|---|---:|---|\n'+
report.stages.map(x=>'| '+x.stage+' | '+(x.ok?'OK':'FAILED')+' | '+x.elapsedMs+' | '+(x.ok?x.rowsRead:x.code)+' |').join('\n')+'\n');}
if(!report.passed)process.exitCode=1;