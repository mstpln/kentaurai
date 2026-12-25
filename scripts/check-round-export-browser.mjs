// Real browser confirmation/download test on generated production HTML; fully synthetic API.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {renderAppPage} from '../src/app-page-aligned.js';
import {enhanceAppHtmlV064} from '../src/app-v064-overlay.js';
import {enhanceDriverStatisticsHtml} from '../src/driver-statistics-ui.js';
import {enhanceTrainerStatisticsHtml} from '../src/trainer-statistics-ui.js';
import {enhanceHorsePatternsHtml} from '../src/horse-patterns-ui.js';
import {enhanceMobileLayoutPolish} from '../src/mobile-layout-polish.js';
import {enhanceSettingsDriftHtml} from '../src/settings-drift-ui.js';
import {enhancePhase1Html} from '../src/phase1-ui.js';
import {enhanceTravdataHtml} from '../src/travdata-brand.js';
let html=renderAppPage();
for(const f of [enhanceAppHtmlV064,enhanceDriverStatisticsHtml,enhanceTrainerStatisticsHtml,
  enhanceHorsePatternsHtml,enhanceMobileLayoutPolish,enhanceSettingsDriftHtml])html=f(html);
html=enhancePhase1Html(html,{allowDemo:false});
html=enhanceTravdataHtml(html);


function mocks(){
  window.__qaErrors=[];window.__qaExportCalls=[];window.__qaDownloads=[];
  window.addEventListener('error',e=>window.__qaErrors.push(String(e.message||'error').slice(0,200)));
  window.addEventListener('unhandledrejection',e=>window.__qaErrors.push(String(e.reason?.message||e.reason||'unhandled').slice(0,200)));
  const round={id:'synthetic-round',gameType:'V75',roundDate:'2099-12-12',trackNames:'Synthetic Track',scheduledStartAt:'2099-12-12T12:10:00Z',betStopAt:'2099-12-12T12:00:00Z',
    legs:Array.from({length:7},(_,i)=>({number:i+1,distanceM:2140,startMethod:'auto',trackName:'Synthetic Track'}))};
  const realClick=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){if(this.download&&this.download.startsWith('kentaurai-')){window.__qaDownloads.push(this.download);return;}return realClick.call(this)};
  window.fetch=async(input,options={})=>{
    const url=new URL(typeof input==='string'?input:input.url,location.href),path=url.pathname;
    if(path==='/app/api/round-export'){
      window.__qaExportCalls.push({id:url.searchParams.get('round_id'),header:options.headers?.['x-kentaurai-export']});
      return new Promise(resolve=>{window.__qaResolveExport=()=>resolve(new Response(JSON.stringify({synthetic:true}),{status:200,headers:{'content-type':'application/json'}}))});
    }
    let body={items:[],total:0,limit:20,offset:0,rounds:[],games:[],summary:{}};
    if(path==='/app/api/games/upcoming')body={items:[round]};
    else if(path==='/app/api/games/upcoming/synthetic-round')body=round;
    else if(/\/legs\/\d+$/.test(path))body={leg:round.legs[0],entries:[]};
    else if(path.endsWith('/forms'))body={forms:[]};
    else if(path==='/app/api/travdata/personal')body={notes:[],systems:[],tombstones:[]};
    return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
  };
}
async function run(){
 const result={checks:[],errors:[]};
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const until=async(purpose,fn)=>{for(let i=0;i<60;i++){let x;try{x=fn()}catch{}if(x)return x;await sleep(100)}throw Error('missing_'+purpose)};
 try{
  (await until('spel_nav',()=>document.querySelector('[data-p1-nav="spel"]'))).click();
  (await until('round',()=>document.querySelector('[data-p1-round="synthetic-round"]'))).click();
  const button=await until('export',()=>document.querySelector('[data-p1-action="export-round"]'));
  if(getComputedStyle(button).backgroundColor!=='rgba(0, 0, 0, 0)')throw Error('export_not_ghost');
  button.click();
  const dialog=await until('dialog',()=>document.querySelector('[data-p1-export-confirm][open]'));
  const r=dialog.getBoundingClientRect();
  if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)throw Error('dialog_overflow');
  if(window.__qaExportCalls.length!==0)throw Error('request_before_confirmation');
  if(document.activeElement!==dialog.querySelector('[data-p1-export-cancel]'))throw Error('cancel_not_focused');
  result.checks.push('ghost_and_modal_layout');
  dialog.querySelector('[data-p1-export-cancel]').click();
  await until('cancelled',()=>!document.querySelector('[data-p1-export-confirm]'));
  if(window.__qaExportCalls.length!==0)throw Error('cancel_started_export');
  button.click();
  const second=await until('second_dialog',()=>document.querySelector('[data-p1-export-confirm][open]'));
  second.dispatchEvent(new Event('cancel',{cancelable:true}));
  await until('escape',()=>!document.querySelector('[data-p1-export-confirm]'));
  if(window.__qaExportCalls.length!==0)throw Error('escape_started_export');
  result.checks.push('cancel_and_escape_no_request');
  button.click();
  const third=await until('third_dialog',()=>document.querySelector('[data-p1-export-confirm][open]'));
  const submit=third.querySelector('[data-p1-export-submit]');
  submit.click();submit.click();
  await until('pending',()=>window.__qaResolveExport&&button.disabled);
  if(window.__qaExportCalls.length!==1||window.__qaExportCalls[0].id!=='synthetic-round'||window.__qaExportCalls[0].header!=='1')throw Error('wrong_export_request');
  window.__qaResolveExport();
  await until('download',()=>window.__qaDownloads.length===1&&!button.disabled);
  if(window.__qaDownloads[0]!=='kentaurai-V75-2099-12-12.json')throw Error('wrong_filename');
  result.checks.push('confirmed_one_download');
 }catch(e){result.failure=String(e.message).slice(0,150);}
 result.errors=window.__qaErrors.slice(0,10);
 result.passed=!result.failure&&result.errors.length===0&&result.checks.length===3;
 document.getElementById('qa-result').textContent=JSON.stringify(result);
}
html=html.replace('</head>','<script>('+mocks.toString()+')();</script></head>');
html=html.replace('</body>','<pre id="qa-result">pending</pre><script>('+run.toString()+')();</script></body>');
const dir=mkdtempSync(join(tmpdir(),'kentaurai-export-browser-'));
try{
 const path=join(dir,'index.html');writeFileSync(path,html);
 const browser=process.env.CHROME_BIN||'google-chrome';
 for(const width of [375,1280]){
  const r=spawnSync(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--disable-background-networking','--no-first-run','--user-data-dir='+join(dir,'chrome-'+width),'--window-size='+width+',900','--virtual-time-budget=16000','--dump-dom',pathToFileURL(path).href],{encoding:'utf8',timeout:45000,maxBuffer:10000000});
  if(r.error)throw r.error;
  assert.equal(r.status,0,'Chrome failed to render export at '+width+'px');
  const match=r.stdout.match(/<pre id="qa-result">([^<]+)<\/pre>/);
  assert.ok(match,'browser test result missing at '+width+'px');
  const data=JSON.parse(match[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&'));
  console.log(JSON.stringify({width,...data}));
  assert.equal(data.passed,true,'actual browser export failed at '+width+'px');
 }
}finally{rmSync(dir,{recursive:true,force:true});}
