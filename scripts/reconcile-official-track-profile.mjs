// Production-only, idempotent reconciliation for independently verified PUBLIC
// track geometry. Private IDs and all SQL write statements are generated at
// runtime inside an authenticated GitHub Actions runner, never committed.
// Source observations remain intact, preserving conflicting earlier evidence.
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { OFFICIAL_CORRECTIONS, getOfficialTrackCorrection } from '../src/track-official-corrections.js';

const VERIFIED_AT='2026-12-13T18:00:00Z';
const quote=(v)=>"'"+String(v).replaceAll("'","''")+"'";
const digest=(s)=>createHash('sha256').update(s).digest('hex');
const cli=['--yes','wrangler@4.114.0','d1','execute','kentaurai','--remote','--json'];
function execute(args,step){
  const r=spawnSync('npx',[...cli,...args],{encoding:'utf8',timeout:120000,maxBuffer:2000000});
  if(r.error||r.status!==0)throw new Error(step+' failed; refusing unverified production changes');
  return r.stdout;
}
function rows(statement){
  const data=JSON.parse(execute(['--command',statement],'read-only track lookup'));
  if(!Array.isArray(data)||data.some(x=>x.success!==true)||!Array.isArray(data[0]?.results)){
    throw new Error('Production track query did not return verifiable rows');
  }
  return data[0].results;
}
export function generateReconciliationSql(trackRecords){
  const found=new Map();
  for(const record of trackRecords){
    const c=getOfficialTrackCorrection(record);
    if(!c)continue;
    const name=String(record.canonical_name||'').trim().toLocaleLowerCase('sv-SE')
      .replace(/(?:travet|travbana|travbanan)$/,'').trim();
    if(found.has(name))throw new Error('ambiguous track match: refusing data updates');
    found.set(name,record);
  }
  for(const name of Object.keys(OFFICIAL_CORRECTIONS)){
    if(!found.has(name))throw new Error('expected track missing from private database; refusing data updates');
  }
  // D1 prohibits user-managed BEGIN/COMMIT; every statement is replay-safe,
  // and a private receipt is written only after verifying all corrected rows.
  const commands=[];
  for(const [name,correction] of Object.entries(OFFICIAL_CORRECTIONS)){
    const row=found.get(name);
    const id=quote(row.id);
    for(const factType of ['home_stretch_m','angled_mobile_wing']){
      if(!Object.hasOwn(correction,factType))continue;
      const number=Number(correction[factType]);
      if(!Number.isSafeInteger(number)||number<0)throw new Error('invalid correction fact');
      commands.push(
        'UPDATE tracks SET '+factType+'='+number+',updated_at=CURRENT_TIMESTAMP WHERE id='+id+
        " AND country_code='SE' AND NOT EXISTS (SELECT 1 FROM track_profile_fact_observations " +
        "WHERE track_id="+id+" AND fact_type="+quote(factType)+
        " AND evidence_type='verified' AND source_type IN ('official_track','official_sport')"+
        " AND verified_at>"+quote(VERIFIED_AT)+");"
      );
      const observationId=digest(['official-public-track-20261213',row.id,factType,number,correction.source_url].join('|'));
      commands.push(
        'INSERT OR IGNORE INTO track_profile_fact_observations '+
        '(id,track_id,fact_type,numeric_value,evidence_type,source_type,source_url,verified_at,layout_effective_from,status) '+
        'SELECT '+quote(observationId)+',id,'+quote(factType)+','+number+",'verified','official_sport',"+
        quote(correction.source_url)+','+quote(VERIFIED_AT)+",NULL,'active' FROM tracks WHERE id="+id+" AND country_code='SE';"
      );
    }
  }
  // No explicit transaction statements: D1 uses its own transactional execution.
  return {sql:commands.join('\n'),found};
}
async function main(){
  if(process.argv[2]!=='--apply'||!process.env.CLOUDFLARE_API_TOKEN||!process.env.CLOUDFLARE_ACCOUNT_ID){
    throw new Error('Explicit --apply and authenticated Cloudflare production binding required');
  }
  const receipt=rows("SELECT id FROM import_runs WHERE id='official-public-track-20261213' AND status='success' LIMIT 1");
  if(receipt.length){
    process.stdout.write('Official track profile reconciliation: prior successful receipt; no data write needed.\n');
    return;
  }
  const privateRows=rows("SELECT id,canonical_name,country_code FROM tracks WHERE country_code='SE'");
  const {sql,found}=generateReconciliationSql(privateRows);
  const dir=mkdtempSync(join(tmpdir(),'kentaurai-official-track-'));
  try{
    const file=join(dir,'private-reconciliation.sql');
    writeFileSync(file,sql,{mode:0o600});
    execute(['--file',file],'private D1 reconciliation');
  }finally{rmSync(dir,{recursive:true,force:true})}
  const keys=[...found.values()].map(x=>quote(x.id)).join(',');
  const verified=rows('SELECT id,home_stretch_m,angled_mobile_wing FROM tracks WHERE id IN ('+keys+')');
  const byId=new Map(verified.map(x=>[x.id,x]));
  for(const [name,c] of Object.entries(OFFICIAL_CORRECTIONS)){
    const saved=byId.get(found.get(name).id);
    if(!saved)throw new Error('post-write verification missing row');
    for(const field of ['home_stretch_m','angled_mobile_wing']){
      if(Object.hasOwn(c,field)&&Number(saved[field])!==Number(c[field])){
        throw new Error('post-write verification failed on normalized geometry');
      }
    }
  }
  // Keep the one-time release from reapplying stale facts after future official changes.
  execute(['--command',"INSERT OR IGNORE INTO import_runs(id,source_type,started_at,finished_at,status,inserted_count) VALUES ('official-public-track-20261213','official_sport','2026-12-13T18:00:00Z',CURRENT_TIMESTAMP,'success',7)"],'private D1 receipt');
  // Aggregate-only output: no private track IDs, SQL, database contents or payloads.
  process.stdout.write('Official track profile reconciliation: 6 tracks verified; public facts and private provenance stored.\n');
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){
  main().catch(()=>{process.stderr.write('Official track profile reconciliation failed closed.\n');process.exitCode=1});
}
