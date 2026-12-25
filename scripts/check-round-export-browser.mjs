// Real browser confirmation/download test on generated production HTML; fully synthetic API.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync,existsSync,mkdirSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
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
  window.__qaErrors=[];window.__qaExportCalls=[];window.__qaShares=[];window.__qaLimited=false;
  window.addEventListener('error',e=>window.__qaErrors.push(String(e.message||'error').slice(0,200)));
  window.addEventListener('unhandledrejection',e=>window.__qaErrors.push(String(e.reason?.message||e.reason||'unhandled').slice(0,200)));
  const round={id:'synthetic-round',gameType:'V75',roundDate:'2099-12-12',trackNames:'Synthetic Track',scheduledStartAt:'2099-12-12T12:10:00Z',betStopAt:'2099-12-12T12:00:00Z',
    legs:Array.from({length:7},(_,i)=>({number:i+1,distanceM:2140,startMethod:'auto',trackName:'Synthetic Track'}))};
  // Share API alone is simulated: downloads use Chromium's real download manager.
  Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files.length===1});
  Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{
    window.__qaShares.push({name:files[0].name,content:await files[0].text()});
  }});
  window.fetch=async(input,options={})=>{
    const url=new URL(typeof input==='string'?input:input.url,location.href),path=url.pathname;
    if(path==='/app/api/round-export'){
      window.__qaExportCalls.push({id:url.searchParams.get('round_id'),header:options.headers?.['x-kentaurai-export']});
      return new Promise(resolve=>{window.__qaResolveExport=()=>resolve(new Response((window.__qaLimited?JSON.stringify({limited:true,data:'x'.repeat(5100000)}):JSON.stringify({synthetic:true})),{status:200,headers:{'content-type':'application/json','content-disposition':'attachment; filename="kentaurai-V75-2099-12-12-'+(window.__qaLimited?'20991211T120001000Z-begransad':'20991211T120000000Z')+'.json"','x-export-bytes':String(window.__qaLimited?JSON.stringify({limited:true,data:'x'.repeat(5100000)}).length:18),'x-export-status':window.__qaLimited?'limited':'complete','x-export-unavailable-sections':window.__qaLimited?'relevant_history,horse_form':'','x-export-first-incomplete':window.__qaLimited?'relevant_history':'','x-export-first-reason':window.__qaLimited?'database_overloaded':'','x-export-rows-read':'1234567','x-export-statements':'190','x-export-duration-ms':'88888','x-export-overload-retries':'3'}}))});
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
  await until('pending',()=>window.__qaResolveExport&&button.disabled&&third.querySelector('progress'));
  if(third.querySelector('progress').hasAttribute('value'))throw Error('fake_progress');
  if(window.__qaExportCalls.length!==1||window.__qaExportCalls[0].id!=='synthetic-round'||window.__qaExportCalls[0].header!=='1')throw Error('wrong_export_request');
  // Escape cannot hide an in-flight export/result.
  third.dispatchEvent(new Event('cancel',{cancelable:true}));
  if(!third.open)throw Error('pending_dismissed');
  window.__qaResolveExport();
  await until('result_dialog',()=>third.querySelector('[data-p1-export-retry]')&&!button.disabled);
  if(!third.textContent.includes('Export klar')||!third.textContent.includes('Förväntad plats: Nedladdningar'))throw Error('result_missing');
  const retry=third.querySelector('[data-p1-export-retry]');
  if(!retry.href.startsWith('blob:')||retry.download!=='kentaurai-V75-2099-12-12-20991211T120000000Z.json')throw Error('wrong_filename_or_url');
  if(third.querySelector('[data-p1-export-name]').textContent!==retry.download||!third.querySelector('[data-p1-export-size]').textContent.includes('18 B'))throw Error('file_metadata_missing');
  const readyBounds=third.getBoundingClientRect();
  if(readyBounds.left<0||readyBounds.right>innerWidth||readyBounds.top<0||readyBounds.bottom>innerHeight)throw Error('result_overflow');
  third.querySelector('[data-p1-export-share]').click();
  await until('shared',()=>window.__qaShares.length===1);
  if(window.__qaShares[0].name!==retry.download||window.__qaShares[0].content!=='{"synthetic":true}'||window.__qaExportCalls.length!==1)throw Error('share_wrong_bytes_or_extra_request');
  // The runner verifies the automatic file on disk before asking the page
  // to exercise the retained download link, to avoid a false positive.
  result.checks.push('progress_result_and_same_blob_share');
 }catch(e){result.failure=String(e.message).slice(0,150);}
 result.errors=window.__qaErrors.slice(0,10);
 result.passed=!result.failure&&result.errors.length===0&&result.checks.length===3;
 document.getElementById('qa-result').textContent=JSON.stringify(result);
}
html=html.replace('</head>','<script>('+mocks.toString()+')();</script></head>');
html=html.replace('</body>','<pre id="qa-result">pending</pre><script>('+run.toString()+')();</script></body>');
const dir=mkdtempSync(join(tmpdir(),'kentaurai-export-browser-'));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(label,fn,timeout=20000){
 const until=Date.now()+timeout;
 while(Date.now()<until){const result=await fn();if(result)return result;await sleep(100)}
 throw new Error('Timed out: '+label);
}
async function connectCdp(url){
 const ws=new WebSocket(url),pending=new Map(),events=[];
 let id=0;
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 ws.addEventListener('message',e=>{
  const msg=JSON.parse(e.data);
  if(msg.id&&pending.has(msg.id)){
   const {resolve,reject,timer}=pending.get(msg.id);pending.delete(msg.id);clearTimeout(timer);
   if(msg.error)reject(new Error(JSON.stringify(msg.error)));else resolve(msg.result);
  }else if(msg.method)events.push(msg);
 });
 return {events,send(method,params={},sessionId){
  return new Promise((resolve,reject)=>{const seq=++id;const timer=setTimeout(()=>{pending.delete(seq);reject(new Error('CDP timeout: '+method))},15000);pending.set(seq,{resolve,reject,timer});ws.send(JSON.stringify({id:seq,method,params,...(sessionId?{sessionId}:{})}));});
 },close(){for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(new Error('CDP connection closed'))}pending.clear();ws.close()}};
}
async function runBrowser(path,width,browser){
 const profile=join(dir,'chrome-'+width),downloads=join(dir,'downloads-'+width);
 mkdirSync(profile);mkdirSync(downloads);
 const chrome=spawn(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size='+width+',900','about:blank'],{stdio:['ignore','ignore','pipe'],detached:process.platform!=='win32'});
 let stderr='',launchError;
 chrome.on('error',error=>{launchError=error});
 chrome.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-4000)});
 let cdp;
 try{
  const active=await waitFor('Chrome debugging endpoint',()=>{
   if(launchError)throw launchError;
   if(chrome.exitCode!==null)throw new Error('Chrome exited: '+stderr);
   const p=join(profile,'DevToolsActivePort');return existsSync(p)&&readFileSync(p,'utf8').trim().split('\n');
  });
  const [port,endpoint]=active;
  cdp=await connectCdp('ws://127.0.0.1:'+port+endpoint);
  await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads,eventsEnabled:true});
  const targets=await cdp.send('Target.getTargets');
  const target=targets.targetInfos.find(t=>t.type==='page');
  assert.ok(target,'Chrome page target missing');
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  // Enforce the viewport explicitly, including the 375px mobile-layout case.
  await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false},sessionId);
  const evaluate=async(expression)=>(await cdp.send('Runtime.evaluate',{expression,returnByValue:true},sessionId)).result?.value;
  await cdp.send('Page.navigate',{url:pathToFileURL(path).href},sessionId);
  const raw=await waitFor('round-export page result',async()=>{
   const value=await evaluate("document.getElementById('qa-result')?.textContent");
   return value&&value!=='pending'&&value;
  });
  const data=JSON.parse(raw);
  assert.equal(data.passed,true,'actual browser export failed at '+width+'px: '+JSON.stringify(data));
  const filename='kentaurai-V75-2099-12-12-20991211T120000000Z.json';
  await waitFor('automatic download completion',()=>cdp.events.some(e=>e.method==='Browser.downloadProgress'&&e.params.state==='completed'));
  assert.equal(readFileSync(join(downloads,filename),'utf8'),'{"synthetic":true}');
  assert.equal(cdp.events.filter(e=>e.method==='Browser.downloadWillBegin').length,1,'unexpected automatic downloads');
  // Retry is a real on-screen link; drive it using mouse input instead of
  // programmatically invoking the application's click handler.
  const rect=await evaluate("(()=>{const r=document.querySelector('[data-p1-export-retry]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:rect.x,y:rect.y,button:'left',clickCount:1},sessionId);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x,y:rect.y,button:'left',clickCount:1},sessionId);
  await waitFor('same-Blob retry download completion',()=>cdp.events.filter(e=>e.method==='Browser.downloadProgress'&&e.params.state==='completed').length===2);
  assert.equal(await evaluate('window.__qaExportCalls.length'),1);
  for(const name of readdirSync(downloads).filter(name=>name.endsWith('.json')))assert.equal(readFileSync(join(downloads,name),'utf8'),'{"synthetic":true}');
  // An incomplete backend export is never presented as a completed analysis
  // file or auto-saved. Explicit diagnostic sharing and manual download reuse the same Blob.
  await evaluate("document.querySelector('[data-p1-export-close]').click(); window.__qaLimited=true;");
  await waitFor('previous export dialog cleanup',()=>evaluate("!document.querySelector('[data-p1-export-confirm]')"));
  await evaluate("document.querySelector('[data-p1-action=\"export-round\"]').click()");
  await waitFor('limited confirmation',()=>evaluate("Boolean(document.querySelector('[data-p1-export-submit]'))"));
  await evaluate("document.querySelector('[data-p1-export-submit]').click()");
  await waitFor('limited request',()=>evaluate('window.__qaExportCalls.length===2'));
  await evaluate('window.__qaResolveExport()');
  await waitFor('limited result',()=>evaluate("document.querySelector('[data-p1-export-confirm] h2')?.textContent==='Export ofullständig'"));
  const oldName='kentaurai-V75-2099-12-12-begransad.json',oldBody=JSON.stringify({old:'x'.repeat(313506)});
  writeFileSync(join(downloads,oldName),oldBody);
  const limited=await evaluate("(()=>{const d=document.querySelector('[data-p1-export-confirm]');return {disabled:d.querySelector('[data-p1-export-share]').disabled,shareLabel:d.querySelector('[data-p1-export-share]').textContent,text:d.querySelector('[data-p1-export-limited]').textContent,name:d.querySelector('[data-p1-export-retry]').download,link:d.querySelector('[data-p1-export-retry]').textContent,diagnostic:d.querySelector('[data-p1-export-diagnostic]').textContent,size:d.querySelector('[data-p1-export-size]').textContent}})()");
  assert.equal(limited.disabled,false);assert.match(limited.shareLabel,/Dela felsökningsfil/);assert.match(limited.text,/hästhistorik/);assert.match(limited.text,/hästform/);assert.match(limited.name,/-begransad[.]json$/);assert.match(limited.link,/ofullständig/);assert.match(limited.diagnostic,/hästhistorik – Databasen överbelastad/);assert.match(limited.size,/5,1 MB/);
  await sleep(350);assert.equal(cdp.events.filter(e=>e.method==='Browser.downloadWillBegin').length,2,'limited export auto-downloaded');
  const limitedRect=await evaluate("(()=>{const r=document.querySelector('[data-p1-export-retry]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:limitedRect.x,y:limitedRect.y,button:'left',clickCount:1},sessionId);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:limitedRect.x,y:limitedRect.y,button:'left',clickCount:1},sessionId);
  await waitFor('explicit limited download',()=>cdp.events.filter(e=>e.method==='Browser.downloadProgress'&&e.params.state==='completed').length===3);
  assert.equal(readFileSync(join(downloads,limited.name),'utf8'),JSON.stringify({limited:true,data:'x'.repeat(5100000)}));
  assert.equal(readFileSync(join(downloads,oldName),'utf8'),oldBody);
  await evaluate("document.querySelector('[data-p1-export-share]').click()");
  await waitFor('explicit limited diagnostic share',()=>evaluate('window.__qaShares.length===2'));
  assert.equal(await evaluate("window.__qaShares[1].name"),limited.name);
  assert.equal(await evaluate("window.__qaShares[1].content===JSON.stringify({limited:true,data:'x'.repeat(5100000)})"),true);
  assert.equal(await evaluate('window.__qaExportCalls.length'),2);
  console.log(JSON.stringify({width,...data,automaticDownloadSaved:true,localRetrySaved:true,limitedRequiresManualDownload:true,exportRequests:2}));
 }finally{
  // Ask Chromium to exit normally so subprocesses flush and close their
  // profile files before the temporary directory is removed.
  if(cdp){try{await Promise.race([cdp.send('Browser.close'),sleep(1500)])}catch{}cdp.close()}
  if(chrome.exitCode===null&&!launchError)chrome.kill();
  await new Promise(resolve=>{if(chrome.exitCode!==null||launchError)resolve();else{chrome.once('exit',resolve);setTimeout(resolve,3000).unref()}});
  // Chromium helpers may outlive the wrapper. Only signal this test's own
  // detached process group, never other Chrome sessions.
  if(process.platform!=='win32'&&chrome.pid){try{process.kill(-chrome.pid,'SIGTERM')}catch(error){if(error.code!=='ESRCH')console.warn('Synthetic browser cleanup: '+error.code)}}
  await sleep(200);
 }
}
try{
 const path=join(dir,'index.html');writeFileSync(path,html);
 const browser=process.env.CHROME_BIN||'google-chrome';
 for(const width of [375,1280])await runBrowser(path,width,browser);
}finally{
 // The test asserts real file contents above. The profile contains only
 // synthetic data and lives in OS temp; GitHub also cleans its runner. A
 // busy Chrome helper must not turn a verified download into a false FAIL.
 try{rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
 catch(error){if(!['ENOTEMPTY','EBUSY','EPERM'].includes(error.code))throw error;console.warn('Synthetic browser temp cleanup deferred to runner: '+error.code)}
}
