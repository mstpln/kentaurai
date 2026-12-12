import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { renderAppPage } from '../src/app-page-aligned.js';
import { enhanceEntityDetailStatisticsHtmlV2 } from '../src/entity-detail-statistics-ui-v2.js';
import { enhanceHorseStatisticsHtml } from '../src/horse-statistics-ui.js';
import { enhanceDriverStatisticsHtml } from '../src/driver-statistics-ui.js';
import { enhanceTrainerStatisticsHtml } from '../src/trainer-statistics-ui.js';
import { enhanceMobileLayoutPolish } from '../src/mobile-layout-polish.js';

// Actual app CSS, synthetic result rows only; no private data or API.
let html=renderAppPage();
for(const enhance of [enhanceEntityDetailStatisticsHtmlV2,enhanceHorseStatisticsHtml,enhanceDriverStatisticsHtml,enhanceTrainerStatisticsHtml,enhanceMobileLayoutPolish])html=enhance(html);
const styles=[...html.matchAll(/<style[^>]*>[\s\S]*?<\/style>/g)].map(x=>x[0]).join('');
assert.ok(styles.length>1000);
const syntheticRow='<tr><td>2140 m synthetic long distance label</td><td>12345</td><td>321</td><td>17,8 %</td><td>29,6 %</td><td>4,2 %</td></tr>';
const trackRows='<tr><td>1</td><td>800</td><td>17,8 %</td><td>29,6 %</td><td>4,2 %</td></tr>'.repeat(8);
const rankings=(kind)=>'<div class="'+kind+'-ranking-grid">'+Array.from({length:4},()=>'<section class="'+kind+'-ranking-card"><div class="'+kind+'-ranking-head"><h2>Vinstprocent</h2><span>Senaste året</span></div><button class="'+kind+'-ranking-row"><span class="'+kind+'-ranking-rank">1</span><span class="'+kind+'-ranking-name">Synthetic Long Racehorse or Person Name</span><span class="'+kind+'-ranking-value">29,7 %</span></button></section>').join('')+'</div>';
const frame='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
'<style>html,body{margin:0;width:100%;max-width:100%}body{box-sizing:border-box;padding:8px}main{min-width:0;max-width:100%}.qa-section{margin:8px 0 22px;max-width:100%;min-width:0}</style></head><body><main>'+
'<section class="qa-section" id="track-analysis"><div class="card track-analysis-table-wrap"><table class="track-analysis-table"><thead><tr><th>Spår</th><th>Spets, 200 m</th><th>Topp 3, 200 m</th><th>Spets vs. snittet</th><th>Underlag</th></tr></thead><tbody>'+trackRows+'</tbody></table></div></section>'+
'<section class="qa-section" id="track-lanes"><div class="card"><table class="track-lane-table"><thead><tr><th>Spår</th><th>Starter</th><th>Vinst %</th><th>Topp 3 %</th><th>Galopp %</th></tr></thead><tbody>'+trackRows+'</tbody></table></div></section>'+
'<section class="qa-section entity-detail-v2" id="detail-table"><div class="entity-detail-table-wrap"><table class="entity-detail-table"><thead><tr><th>Grupp</th><th>Starter</th><th>Vinster</th><th>Seger %</th><th>Topp 3 %</th><th>Galopp %</th></tr></thead><tbody>'+syntheticRow.repeat(5)+'</tbody></table></div></section>'+
'<section class="qa-section" id="horse-ranking">'+rankings('horse')+'</section>'+
'<section class="qa-section" id="driver-ranking">'+rankings('driver')+'</section>'+
'<section class="qa-section" id="trainer-ranking">'+rankings('trainer')+'</section></main></body></html>';

const widths=[320,360,375,390,768,1280];
async function browserCheck(){
 const rows=[];
 for(const width of WIDTHS){
   const f=document.createElement('iframe');f.style.cssText='display:block;width:'+width+'px;height:1200px;border:0';
   const ready=new Promise(resolve=>f.onload=resolve);f.srcdoc=FRAME;document.body.append(f);await ready;
   const d=f.contentDocument,w=f.contentWindow,sections=[...d.querySelectorAll('.qa-section')];
   const wide=sections.filter(s=>s.getBoundingClientRect().right>width+1||s.getBoundingClientRect().left< -1).map(s=>s.id);
   const detail=d.querySelector('.entity-detail-table-wrap'),track=d.querySelector('.track-analysis-table-wrap');
   const rankNames=[...d.querySelectorAll('[class$="-ranking-name"]')];
   rows.push({width,viewport:w.innerWidth,overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth+1,wide,
     detailScroll:detail.scrollWidth>=detail.clientWidth,trackScroll:track.scrollWidth>=track.clientWidth,
     rankOverflow:rankNames.filter(n=>n.getBoundingClientRect().right>width+1).length,
     tableRows:d.querySelectorAll('tbody tr').length});
   f.remove();
 }
 document.getElementById('qa').textContent=JSON.stringify(rows);
}
const browserCode='const WIDTHS='+JSON.stringify(widths)+';const FRAME='+JSON.stringify(frame).replace(/</g,'\\u003c')+';('+browserCheck.toString()+')().catch(()=>{document.getElementById("qa").textContent="error"})';
const page='<!doctype html><html><head><meta charset="utf-8"></head><body><pre id="qa">pending</pre><script>'+browserCode+'</script></body></html>';
const dir=mkdtempSync(join(tmpdir(),'kentaurai-statistics-layout-'));
try{
 const path=join(dir,'layout.html');writeFileSync(path,page);
 const executable=process.env.CHROME_BIN||'google-chrome';
 const run=spawnSync(executable,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--no-first-run',
   '--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--window-size=1440,1200',
   '--virtual-time-budget=12000','--dump-dom',pathToFileURL(path).href],
   {encoding:'utf8',timeout:45000,maxBuffer:5*1024*1024});
 if(run.error)throw run.error;
 assert.equal(run.status,0,'Chrome statistics layout execution failed');
 const match=run.stdout.match(/<pre id="qa">([^<]+)<\/pre>/);
 assert.ok(match?.[1]?.startsWith('['),'Chrome did not finish statistics measurement');
 const rows=JSON.parse(match[1]);
 assert.deepEqual(rows.map(x=>x.width),widths);
 for(const row of rows){
   console.log(JSON.stringify(row));
   assert.equal(row.viewport,row.width);
   assert.equal(row.overflow,false,'body overflow at '+row.width);
   assert.deepEqual(row.wide,[],'section overflow at '+row.width);
   assert.equal(row.rankOverflow,0,'ranking overflow at '+row.width);
   assert.equal(row.tableRows,21);
   assert.equal(row.detailScroll,true);
   assert.equal(row.trackScroll,true);
 }
}finally{rmSync(dir,{recursive:true,force:true});}
