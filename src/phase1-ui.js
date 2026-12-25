import { phase1Css } from './phase1-style.js';
import {
  PHASE1_DEMO_HORSE_NOTES,
  createPhase1DemoRounds,
  createPhase1DemoSystems
} from './phase1-fixtures.js';
import {
  calculateSystem,
  displayStartResult,
  PHASE1_LEG_COUNTS,
  PHASE1_LINE_PRICES,
  formatSwedishMoney,
  formatSwedishNumber,
  resultNet,
  resultFormSegments,
  selectionResult,
  summarizeSystems
} from './phase1-model.js';
import { phase1ApiBrowserSource } from './phase1-data.js';
import { ACTIVE_GAME_TYPES } from './game-types.js';

const phase1ModelBrowserSource = `
const PHASE1_LINE_PRICES=${JSON.stringify(PHASE1_LINE_PRICES)};
const PHASE1_LEG_COUNTS=${JSON.stringify(PHASE1_LEG_COUNTS)};
const ACTIVE_GAME_TYPES=${JSON.stringify(ACTIVE_GAME_TYPES)};
${Object.entries({
  calculateSystem, displayStartResult, formatSwedishNumber, formatSwedishMoney, resultNet,
  summarizeSystems, selectionResult, resultFormSegments
}).map(([name, implementation]) => `const ${name}=(${implementation.toString()});`).join('\n')}`;

function phase1ClientScript(asOfDate, allowDemo = false) {
  // Workers can freeze the module-initialization clock. Generate relative dates
  // while handling the page request, never at module evaluation time.
  const rounds = allowDemo ? createPhase1DemoRounds(asOfDate) : [];
  return `
<script id="kentaurai-phase1-script">
(function(){
if(window.__kentauraiPhase1)return;
window.__kentauraiPhase1={version:1};
${phase1ApiBrowserSource}
${phase1ModelBrowserSource}
const appEl=document.getElementById('app');
const legCount1=type=>PHASE1_LEG_COUNTS[type]??0;
const emptyBuilderLegs=()=>Array.from({length:legCount1(builderType)},()=>[]);
const demoEnabled=${JSON.stringify(allowDemo)};
const demoRounds=${JSON.stringify(rounds)};
const demoSystems=${JSON.stringify(allowDemo ? createPhase1DemoSystems(rounds, asOfDate) : [])};
const demoNotes=${JSON.stringify(allowDemo ? PHASE1_DEMO_HORSE_NOTES : [])};
const storageKey='kentaurai.phase1.local.v1';
const demoFlagKey='kentaurai.phase1.demo-visible.v1';
const esc1=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num1=value=>formatSwedishNumber(value);
const money1=value=>value==null?'–':formatSwedishMoney(value,{currency:true});
const moneyWhole1=value=>value==null?'–':formatSwedishNumber(Math.round(Number(value)))+' kr';
const pct1=value=>value==null?'–':new Intl.NumberFormat('sv-SE',{style:'percent',maximumFractionDigits:1}).format(Number(value));
const pctWhole1=value=>value==null?'–':new Intl.NumberFormat('sv-SE',{style:'percent',maximumFractionDigits:0}).format(Number(value));
const yearStatText=(stat,year)=>stat&&stat.starts!=null?year+': '+(stat.partial?'minst ':'')+num1(stat.starts)+' ('+(stat.wins==null?'–':num1(stat.wins))+'-'+(stat.seconds==null?'–':num1(stat.seconds))+'-'+(stat.thirds==null?'–':num1(stat.thirds))+')':year+': –';
const date1=value=>{if(!value)return '–';const d=new Date(String(value).length===10?value+'T12:00:00Z':value);return Number.isNaN(d.getTime())?String(value):new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Stockholm'}).format(d)};
const time1=value=>{if(!value)return '–';const d=new Date(value);return Number.isNaN(d.getTime())?String(value):new Intl.DateTimeFormat('sv-SE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Stockholm'}).format(d)};
const method1=value=>{const key=String(value||'').toLowerCase();if(['auto','autostart'].includes(key))return 'Auto';if(['volt','voltstart','volte'].includes(key))return 'Volt';if(key==='monte'||key==='monté')return 'Monté';return value||'–'};
const pace1=value=>{if(value==null||value==='')return '–';const text=String(value).trim().replace(/\\s*min\\s*\\/\\s*km\\s*$/i,'').trim();const match=text.match(/^(?:(\\d+)[.:])?(\\d{2})[,.](\\d)$/);if(!match)return '–';const m=Number(match[1]??1),s=Number(match[2]),t=Number(match[3]);return s<60&&m*60+s+t/10>0?m+'.'+match[2]+','+match[3]:'–'};
const storedRead=()=>{try{const raw=localStorage.getItem(storageKey);if(!raw)return{ok:true,value:{version:1,notes:[],systems:[]}};const value=JSON.parse(raw);if(value?.version!==1||!Array.isArray(value.notes)||!Array.isArray(value.systems))throw new Error('Lokal lagring har ett okänt format. Inga data har ändrats.');return{ok:true,value}}catch(error){return{ok:false,value:{version:1,notes:[],systems:[]},error:error?.message||'Kunde inte läsa lokal lagring.'}}};
let storeResult=storedRead();
let localData=storeResult.value;
let storageError=storeResult.ok?'':storeResult.error;
const storageReadBlocked=!storeResult.ok;
let personalSyncReady=false,personalSyncBusy=false,personalSyncError='';
let personalSyncQueue=Promise.resolve();
function newestRecords(localRows,remoteRows,preferRemote=false){
 const values=new Map((localRows||[]).map(row=>[String(row.id),row]));
 for(const remote of remoteRows||[]){
  const key=String(remote.id),local=values.get(key);
  if(!local||preferRemote||String(remote.updatedAt||remote.createdAt||'')>=String(local.updatedAt||local.createdAt||''))values.set(key,remote);
 }
 return [...values.values()];
}
function mergePersonal(local,remote){
 const tombstones=new Map();
 for(const row of [...(local.tombstones||[]),...(remote.tombstones||[])]){
  const key=row.kind+':'+row.id,existing=tombstones.get(key);
  if(!existing||String(row.deletedAt)>String(existing.deletedAt))tombstones.set(key,row);
 }
 const allowed=(kind,row)=>{
  const deletion=tombstones.get(kind+':'+row.id);
  return !deletion;
 };
 return {...local,
  notes:newestRecords(local.notes,remote.notes).filter(row=>allowed('note',row)),
  // Server owns settlement state; a stale client must not hide a verified result.
  systems:newestRecords(local.systems,remote.systems,true).filter(row=>allowed('system',row)),
  tombstones:[...tombstones.values()]
 };
}
async function pushPersonal(){
 if(!personalSyncReady||demoEnabled||storageReadBlocked)return;
 const copy={notes:[...localData.notes],systems:[...localData.systems],tombstones:[...(localData.tombstones||[])]};
 let failed=0;
 for(const kind of ['notes','systems','tombstones']){
  const rows=copy[kind].filter(x=>x.source!=='synthetic');
  for(let offset=0;offset<rows.length;offset+=20){
   const batch=rows.slice(offset,offset+20);
   try{await phase1Api.personalSync({[kind]:batch})}
   catch(error){
    for(const item of batch){
     try{await phase1Api.personalSync({[kind]:[item]})}catch{failed++}
    }
   }
  }
 }
 personalSyncError=failed?'Vissa äldre uppgifter kan ännu inte synkroniseras. De finns kvar på enheten.':'';
 renderStorageNotice();
}
function queuePersonalSync(){
 if(!personalSyncReady||demoEnabled||storageReadBlocked)return;
 personalSyncQueue=personalSyncQueue.catch(()=>{}).then(pushPersonal).catch(()=>{
  personalSyncError='Servern kunde inte nås. Ändringarna finns kvar på enheten.';
  renderStorageNotice();
 });
}
async function initializePersonalSync(forceRefresh=false){
 if(personalSyncBusy||(!forceRefresh&&personalSyncReady)||demoEnabled||storageReadBlocked)return;
 personalSyncBusy=true;
 try{
  const remote={notes:[],systems:[],tombstones:[]};
  let offset=0;
  for(let page=0;page<100;page++){
   const data=await phase1Api.personalPage(offset);
   for(const key of ['notes','systems','tombstones'])remote[key].push(...(data[key]||[]));
   if(!data.hasMore){offset=-1;break}
   if(Number(data.nextOffset)!==offset+100)throw new Error('Ogiltig sidindelning');
   offset=data.nextOffset;
  }
  if(offset!==-1)throw new Error('För många sparade poster att synkronisera på en gång.');
  const merged=mergePersonal(localData,remote);
  // An old or corrupt local copy must never be replaced by the server.
  localStorage.setItem(storageKey,JSON.stringify(merged));
  localData=merged;
  personalSyncReady=true;personalSyncError='';
  if(currentRoute==='systems'&&spelView==='systems')renderSystems();
  else if(!activeNoteDraft)document.querySelectorAll('.p1-notes').forEach(renderNotesHost);
  queuePersonalSync();
 }catch(error){
  personalSyncError='Synkronisering är inte tillgänglig just nu. Uppgifterna finns kvar lokalt.';
  renderStorageNotice();
 }finally{personalSyncBusy=false}
}
let demoVisible=demoEnabled&&(()=>{try{return localStorage.getItem(demoFlagKey)==='1'}catch{return false}})();
let roundExportBusy=false;
let currentRoute='trend',spelView='upcoming',roundFilter='all',activeRound=null,activeLeg=1,roundToken=0,upcomingRequestToken=0,formLoadIssue='';
let upcomingItems=[],historyRounds=[],builderType='V75',builderRoundId='',builderRound=null,builderLegs=emptyBuilderLegs();
let builderName='',builderDemo=false,expandedSystems=new Set(),expandedHorses=new Set();
let roundDrafts=new Map();
let profiles=new Map(),formScores=new Map(),activeNoteDraft=null,deleteTarget=null,groupFilter='all';
let builderRoundsCache={};
function persist(next){
 if(storageReadBlocked){renderStorageNotice();return false}
 try{localStorage.setItem(storageKey,JSON.stringify(next))}
 catch(error){storageError=error?.message||'Kunde inte spara lokalt.';renderStorageNotice();return false}
 localData=next;storageError='';renderStorageNotice();if(personalSyncReady)queuePersonalSync();else initializePersonalSync();return true
}

function renderStorageNotice(){
 const host=document.getElementById('p1-storage-status');if(host)host.replaceChildren();
 let alert=document.getElementById('p1-global-storage-status');
 const problem=storageError||personalSyncError;
 if(problem){
  if(!alert){alert=document.createElement('div');alert.id='p1-global-storage-status';alert.className='p1-notice p1-error';alert.setAttribute('role','alert');appEl.before(alert)}
  alert.textContent=storageError?'Lokal lagring kunde inte användas: '+storageError+(storageReadBlocked?' Befintliga data lämnas orörda.':''):personalSyncError;
 }else alert?.remove()
}

function saveDemoVisibility(value){if(!demoEnabled)return;demoVisible=Boolean(value);try{localStorage.setItem(demoFlagKey,demoVisible?'1':'0')}catch{}}
function setNav1(page){const navPage=page==='upcoming'||page==='systems'||page==='builder'?'spel':page==='start'?'trend':page;document.querySelectorAll('.nav-item[data-p1-nav]').forEach(button=>{const active=button.dataset.p1Nav===navPage;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current')})}
function spelSwitcher(selected){return '<div class="p1-spel-switcher" role="group" aria-label="Spelvy">'+[['upcoming','Kommande'],['builder','Registrera system'],['systems','Mina system']].map(([view,label])=>'<button type="button" class="p1-filter '+(selected===view?'active':'')+'" data-p1-spel-view="'+view+'" aria-pressed="'+(selected===view)+'">'+label+'</button>').join('')+'</div>'}
function pageHead(title,subtitle,action=''){return '<div class="p1-page-head"><div><div class="p1-kicker">KentaurAI</div><h1>'+esc1(title)+'</h1><p>'+esc1(subtitle)+'</p></div>'+action+'</div>'}
function statusText1(status){return({success:'Aktiv',completed:'Slutförd',healthy:'Aktiv',ok:'Aktiv',error:'Fel',error_retrying:'Fel · försöker igen',action_required:'Åtgärd krävs',warning:'Varning',running:'Pågår',paused:'Pausad'})[String(status||'').toLowerCase()]||'Okänd'}
function button(label,action,extra=''){return '<button type="button" class="p1-button '+extra+'" data-p1-action="'+action+'">'+label+'</button>'}
function sourceTag(source){return source==='synthetic'?'<span class="p1-chip demo">Syntetiskt exempel</span>':''}
function isSettledResult(system){const known=value=>value!=null&&!(typeof value==='string'&&(!value.trim()||value.trim().toLowerCase()==='unknown'))&&Number.isFinite(Number(value));return system?.settlementState==='settled'&&known(system.payoutSek)&&known(system.stakeSek)}
function errorBox(message,retry){return '<div class="p1-notice p1-error" role="alert">'+esc1(message)+' '+(retry?button('Försök igen',retry):'')+'</div>'}
function showPage(page){if(typeof cancelEntityListLifecycle==='function')cancelEntityListLifecycle();if(typeof cancelRankingLifecycle==='function')cancelRankingLifecycle();activeRound=null;roundToken++;state.settingsOpen=page==='settings';state.gameDetail=null;state.gameSystemId=null;state.detail=null;state.trackDetail=null;document.getElementById('settingsButton')?.classList.toggle('active',page==='settings');if(page==='settings'){currentRoute='settings';state.settingsTab='drift';state.page='analysis';setNav1('');renderSettings()}else if(page==='statistics'){currentRoute='statistics';state.page=['horses','drivers','trainers','tracks'].includes(state.statisticsPage)?state.statisticsPage:'horses';setNav1('statistics');renderStatistics()}else if(page==='trend'){currentRoute='trend';state.settingsOpen=false;state.page='start';setNav1('trend');if(typeof renderStart==='function')renderStart()}else{spelView='upcoming';currentRoute='upcoming';state.settingsOpen=false;state.page='games';setNav1('spel');renderUpcoming()}}
function installNav(){
 const inner=document.querySelector('.bottom-inner');if(!inner)return;
 const iconFor=(page,fallback)=>inner.querySelector('.nav-item[data-page="'+page+'"] .nav-icon')?.outerHTML||fallback;
 const trendIcon=iconFor('start','<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M232,208a8,8,0,0,1-8,8H32a8,8,0,0,1-8-8V48a8,8,0,0,1,16,0V156.69l50.34-50.35a8,8,0,0,1,11.32,0L128,132.69,180.69,80H160a8,8,0,0,1,0-16h40a8,8,0,0,1,8,8v40a8,8,0,0,1-16,0V91.31l-58.34,58.35a8,8,0,0,1-11.32,0L96,123.31l-56,56V200H224A8,8,0,0,1,232,208Z"/></svg>');
 const tableIcon=iconFor('statistics','<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M224,48H32a8,8,0,0,0-8,8V192a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A8,8,0,0,0,224,48ZM40,112H80v32H40Zm56,0H216v32H96ZM216,64V96H40V64ZM40,160H80v32H40Zm176,32H96V160H216v32Z"/></svg>');
 const gamesIcon=iconFor('games','<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm40-68a28,28,0,0,1-28,28h-4v8a8,8,0,0,1-16,0v-8H104a8,8,0,0,1,0-16h36a12,12,0,0,0,0-24H116a28,28,0,0,1,0-56h4V72a8,8,0,0,1,16,0v8h16a8,8,0,0,1,0,16H116a12,12,0,0,0,0,24h24A28,28,0,0,1,168,148Z"/></svg>');
 inner.innerHTML='<button type="button" class="nav-item" data-page="start" data-p1-nav="trend">'+trendIcon+'Trend</button><button type="button" class="nav-item" data-page="statistics" data-p1-nav="statistics">'+tableIcon+'Statistik</button><button type="button" class="nav-item" data-page="games" data-p1-nav="spel">'+gamesIcon+'Spel</button>';
 const settingsButton=document.getElementById('settingsButton');if(settingsButton)settingsButton.onclick=()=>showPage('settings');
}
async function renderUpcoming(){
 const requestToken=++upcomingRequestToken;
 currentRoute='upcoming';spelView='upcoming';setNav1('spel');appEl.innerHTML=pageHead('Kommande omgångar','V75, V86 och GS75')+spelSwitcher('upcoming')+'<div id="p1-storage-status"></div><div class="p1-filterbar" id="p1-round-filter">'+['all',...ACTIVE_GAME_TYPES].map(type=>'<button class="p1-filter '+(roundFilter===type?'active':'')+'" data-p1-filter="'+type+'">'+(type==='all'?'Alla':type)+'</button>').join('')+'</div><div id="p1-upcoming-host"><div class="p1-loading-line"></div></div>';
 renderStorageNotice();
 appEl.querySelectorAll('[data-p1-filter]').forEach(b=>b.onclick=()=>{roundFilter=b.dataset.p1Filter;renderUpcoming()});
 try{const data=await phase1Api.upcomingRounds(roundFilter==='all'?'':roundFilter);if(requestToken!==upcomingRequestToken||currentRoute!=='upcoming')return;upcomingItems=(data.items||[]).map(item=>({...item,gameType:item.gameType||item.game_type,roundDate:item.roundDate||item.round_date,trackNames:item.trackNames||item.track_names,source:'live'}));renderUpcomingList()}
 catch(error){if(requestToken!==upcomingRequestToken||currentRoute!=='upcoming')return;const host=document.getElementById('p1-upcoming-host');if(!host)return;host.innerHTML=errorBox('Kunde inte läsa verifierade kommande omgångar: '+error.message,'retry-upcoming')+(demoEnabled?'<div class="p1-section">'+button(demoVisible?'Dölj syntetiska exempel':'Visa syntetiska exempel','toggle-upcoming-demo')+'</div>':'')+(demoEnabled&&demoVisible?demoRoundCards():'');bindRoundCards(host)}
}
function renderUpcomingList(){
 const host=document.getElementById('p1-upcoming-host');if(!host)return;
 const items=upcomingItems.filter(item=>ACTIVE_GAME_TYPES.includes(item.gameType)&&(roundFilter==='all'||item.gameType===roundFilter));
  if(!items.length){host.innerHTML='<div class="p1-card p1-empty"><strong>Inga kommande omgångar</strong>Det finns inga verifierade '+(roundFilter==='all'?'V75/V86/GS75':roundFilter)+'-omgångar i den lokala databasen.</div>'+(demoEnabled?'<div class="p1-section">'+button(demoVisible?'Dölj syntetiska exempel':'Visa syntetiska exempel','toggle-upcoming-demo')+'</div>':'')+(demoEnabled&&demoVisible?demoRoundCards():'');bindRoundCards(host);return}
  const grouped=new Map();items.forEach(item=>{const key=item.roundDate||'unknown';if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(item)});
  host.innerHTML=[...grouped.entries()].map(([date,group])=>'<section class="p1-section"><div class="p1-small" style="margin:0 0 6px 2px">'+esc1(date1(date))+'</div><div class="p1-round-list">'+group.map(roundCard).join('')+'</div></section>').join('')+(demoEnabled?'<div class="p1-section">'+button(demoVisible?'Dölj syntetiska exempel':'Visa syntetiska exempel','toggle-upcoming-demo')+'</div>':'')+(demoEnabled&&demoVisible?demoRoundCards():'');
  bindRoundCards(host);
}
function gameClass1(type){return type==='V86'?'v86':type==='GS75'?'gs75':''}
function bindRoundCards(host){host.querySelectorAll('[data-p1-round]').forEach(card=>card.onclick=()=>openRound(card.dataset.p1Round,card.dataset.p1Source==='synthetic'))}
function renderUpcomingDemoList(){const host=document.getElementById('p1-upcoming-host');if(host){host.innerHTML=demoRoundCards();bindRoundCards(host)}}
function roundCard(round){const xlabs=round.xlabsCoverage;const freshness=round.latestFetchedAt?'Senast hämtat '+date1(round.latestFetchedAt):'Källstatus saknas';return '<button type="button" class="p1-card p1-round" data-p1-round="'+esc1(round.id)+'" data-p1-source="live"><div class="p1-round-top"><span class="p1-game '+gameClass1(round.gameType)+'">'+esc1(round.gameType||'–')+'</span><span class="p1-round-name">'+esc1(round.trackNames||'Omgång')+'</span><span class="p1-round-facts"><span>'+esc1(time1(round.scheduledStartAt))+'</span></span></div><div class="p1-round-meta">'+esc1(date1(round.roundDate))+' · Start '+esc1(time1(round.scheduledStartAt))+' · Spelstopp '+esc1(time1(round.betStopAt))+' · '+num1(round.legCount??legCount1(round.gameType))+' avdelningar'+(xlabs?' · X-Labs '+num1(xlabs.covered)+'/'+num1(xlabs.activeEntries):'')+' · '+esc1(freshness)+'</div></button>'}
function demoRoundCards(){if(!demoEnabled)return '';const rows=demoRounds.filter(x=>roundFilter==='all'||x.gameType===roundFilter).sort((a,b)=>a.roundDate.localeCompare(b.roundDate));return '<div class="p1-synthetic-banner">Syntetiska exempel · separerade från verifierade omgångar</div><div class="p1-round-list">'+rows.map(round=>'<button type="button" class="p1-card p1-round" data-p1-round="'+esc1(round.id)+'" data-p1-source="synthetic"><div class="p1-round-top"><span class="p1-game '+gameClass1(round.gameType)+'">'+round.gameType+'</span><span class="p1-round-name">'+esc1(round.trackNames)+'</span><span class="p1-round-facts">Exempel</span></div><div class="p1-round-meta">'+esc1(date1(round.roundDate))+' · Start '+esc1(time1(round.scheduledStartAt))+' · '+legCount1(round.gameType)+' avdelningar</div></button>').join('')+'</div>'}
function roundTrackNames(round){
 const existing=String(round?.trackNames||round?.track_names||'').trim();
 if(existing)return existing;
 const tracks=[...new Set((round?.legs||[]).map(leg=>String(leg.trackName||leg.track_name||'').trim()).filter(Boolean))];
 if(String(round?.gameType||round?.game_type||'').trim().toUpperCase()==='V86'){
  return tracks.sort((a,b)=>a.localeCompare(b,'sv-SE')).join(' · ');
 }
 return tracks[0]||'';
}
async function openRound(id,isDemo=false){
 activeRound=null;activeLeg=1;expandedHorses.clear();const token=++roundToken;
 if(isDemo&&!demoEnabled)return;
 const found=isDemo?demoRounds.find(x=>x.id===id):null;
 try{const received=found||await phase1Api.upcomingRound(id);if(token!==roundToken||!received)return;activeRound=received;activeRound.gameType=activeRound.gameType||activeRound.game_type;activeRound.roundDate=activeRound.roundDate||activeRound.round_date;activeRound.source=isDemo?'synthetic':'live';activeRound.legs=(activeRound.legs||[]).map((leg,index)=>({...leg,number:leg.number||leg.legNumber||index+1,startMethod:leg.startMethod||leg.start_method,trackName:leg.trackName||leg.track_name}));activeRound.trackNames=roundTrackNames(activeRound);renderRound()}
 catch(error){if(token!==roundToken)return;const host=document.getElementById('p1-upcoming-host');if(host)host.innerHTML=errorBox('Omgången kunde inte öppnas: '+error.message,'retry-upcoming')}
}
function roundDraft(round){
 const key=String(round?.id||''),count=legCount1(round?.gameType);
 if(!roundDrafts.has(key)||roundDrafts.get(key).legs.length!==count){
  roundDrafts.set(key,{legs:Array.from({length:count},()=>[]),name:'',message:''});
 }
 return roundDrafts.get(key);
}
function renderLegTabsMarkup(r){
 const draft=roundDraft(r),count=legCount1(r.gameType),showTrack=String(r.gameType||'').trim().toUpperCase()==='V86';
 return '<div class="p1-legs" data-leg-count="'+count+'">'+Array.from({length:count},(_,i)=>{
  const l=(r.legs||[]).find(x=>Number(x.number||x.legNumber)===i+1)||{};
  const track=showTrack&&l.trackName?'<span class="p1-leg-track">'+esc1(l.trackName)+'</span>':'';
  const picks=draft.legs[i]||[];
  const pickText=picks.length===1?'1 · SPIK':picks.length>1?picks.length+' valda':'';
  return '<button type="button" class="p1-leg-tab '+(activeLeg===i+1?'active':'')+'" data-p1-leg="'+(i+1)+'"><strong>'+esc1(r.gameType)+'-'+(i+1)+'</strong>'+track+'<span>'+esc1((l.distanceM||l.distance_m||'–')+' m · '+method1(l.startMethod))+'</span>'+(pickText?'<span class="p1-leg-pick">'+esc1(pickText)+'</span>':'')+'</button>';
 }).join('')+'</div>';
}
function couponBarMarkup(r){
 const draft=roundDraft(r),calc=calculateSystem(draft.legs,r.gameType),totalLegs=legCount1(r.gameType),pickedLegs=draft.legs.filter(l=>l.length>0).length,hasAny=pickedLegs>0;
 const liveRows=hasAny?draft.legs.reduce((acc,l)=>acc*(l.length||1),1):0;
 const liveCost=hasAny?Math.round(liveRows*calc.linePrice*100)/100:0;
 return '<section class="p1-card p1-coupon-bar'+(hasAny?' has-picks':'')+'" id="p1-coupon-bar"><div class="p1-coupon-top"><div class="p1-coupon-title"><strong>Bygg '+esc1(r.gameType)+'-system</strong><span class="p1-chip'+(calc.complete?' demo':'')+'">'+pickedLegs+'/'+totalLegs+' avd'+(calc.complete?' · Komplett':'')+'</span></div><div class="p1-coupon-figures"><div class="p1-coupon-fig"><small>Rader</small><strong>'+(hasAny?num1(liveRows):'–')+'</strong></div><div class="p1-coupon-fig"><small>Spikar</small><strong>'+num1(calc.spikes)+'</strong></div><div class="p1-coupon-fig"><small>Kostnad</small><strong>'+(hasAny?money1(liveCost):'–')+'</strong></div></div></div>'+(hasAny?'<div class="p1-coupon-actions"><input class="p1-input" data-p1-round-system-name maxlength="60" placeholder="Systemnamn (valfritt)" value="'+esc1(draft.name)+'">'+button('Rensa','clear-round-draft')+button('Spara system','save-round-draft','primary')+'</div>':'<div class="p1-small" style="margin-top:6px">Klicka på hästnamn eller startnummer för att välja hästar och bygga ditt system.</div>')+(draft.message?'<div class="p1-coupon-msg" role="status">'+draft.message+'</div>':'')+'</section>';
}
function refreshRoundCouponUi(r){
 const tabsHost=document.getElementById('p1-legs-host');
 if(tabsHost){tabsHost.innerHTML=renderLegTabsMarkup(r);tabsHost.querySelectorAll('[data-p1-leg]').forEach(b=>b.onclick=()=>{activeLeg=Number(b.dataset.p1Leg);expandedHorses.clear();renderRound()})}
 const barHost=document.getElementById('p1-coupon-host');
 if(barHost){barHost.innerHTML=couponBarMarkup(r);const nameInput=barHost.querySelector('[data-p1-round-system-name]');if(nameInput)nameInput.oninput=e=>{roundDraft(r).name=e.target.value}}
}
function toggleRoundHorse(startNumber,cardEl){
 if(!activeRound)return;
 const num=Number(startNumber);if(!Number.isInteger(num)||num<1)return;
 const draft=roundDraft(activeRound),idx=activeLeg-1;if(!draft.legs[idx])return;
 const set=new Set(draft.legs[idx]);
 if(set.has(num))set.delete(num);else set.add(num);
 draft.legs[idx]=[...set].sort((a,b)=>a-b);draft.message='';
 const isSelected=set.has(num);
 if(cardEl){cardEl.classList.toggle('p1-horse-selected',isSelected);const btn=cardEl.querySelector('[data-p1-horse-select]');if(btn)btn.setAttribute('aria-pressed',String(isSelected))}
 refreshRoundCouponUi(activeRound);
}
function saveRoundDraftSystem(){
 if(!activeRound)return;
 const r=activeRound,draft=roundDraft(r),calc=calculateSystem(draft.legs,r.gameType);
 if(!calc.complete){draft.message='<span class="p1-result-dq">Välj minst en häst i alla '+legCount1(r.gameType)+' avdelningar för att spara.</span>';refreshRoundCouponUi(r);return}
 const system={roundId:String(r.id),gameType:r.gameType,roundDate:r.roundDate,trackNames:r.trackNames||r.legs?.[0]?.trackName||'',systemName:draft.name.trim()||(r.gameType+' · '+(r.trackNames||'System')),legs:draft.legs.map(leg=>[...leg]),rowCount:calc.rows,stakeSek:calc.cost,settlementState:'pending',payoutSek:null,netSek:null,winnerNumbers:null,createdAt:new Date().toISOString(),source:'local',historical:Boolean(r.historical||new Date(r.roundDate+'T23:59:59')<new Date())};
 const resultId=globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
 const next={...localData,systems:[{...system,id:'system-'+resultId},...localData.systems]};
 if(!persist(next)){draft.message='<span class="p1-result-dq">Systemet sparades inte: '+esc1(storageError)+'</span>';refreshRoundCouponUi(r);return}
 draft.legs=Array.from({length:legCount1(r.gameType)},()=>[]);draft.name='';
 draft.message='<span>Systemet är sparat i Mina system.</span>'+button('Visa Mina system','open-systems');
 document.querySelectorAll('.p1-horse-selected').forEach(el=>{el.classList.remove('p1-horse-selected');const btn=el.querySelector('[data-p1-horse-select]');if(btn)btn.setAttribute('aria-pressed','false')});
 refreshRoundCouponUi(r);
}
const roundExportIcon='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>';
function syncRoundExportButton(){
 const btn=document.querySelector('[data-p1-action="export-round"]');
 if(!btn)return;
 btn.disabled=roundExportBusy;
 btn.innerHTML=roundExportIcon+'<span>'+(roundExportBusy?'Exporterar…':'Exportera')+'</span>';
 btn.setAttribute('aria-busy',String(roundExportBusy));
}
const roundExportShareIcon='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></svg>';
const roundExportCheckIcon='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>';
const roundExportMaxBytes=20*1024*1024;
function roundExportSize(bytes){
 const unit=bytes>=1000000?'MB':bytes>=1000?'kB':'B';
 const size=bytes/(unit==='MB'?1000000:unit==='kB'?1000:1);
 return new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1}).format(size)+' '+unit;
}
function roundExportFilename(response,round){
 const header=response.headers.get('content-disposition')||'';
 const match=header.match(/filename="(kentaurai-(?:V75|V86|GS75)-[0-9]{4}-[0-9]{2}-[0-9]{2}(?:-[0-9]{8}T[0-9]{9}Z)?(?:-begransad)?[.]json)"/i);
 if(match&&/-[0-9]{8}T[0-9]{9}Z(?:-begransad)?[.]json$/i.test(match[1]))return match[1];
 const base='kentaurai-'+String(round.gameType||'round').replace(/[^a-zA-Z0-9-]/g,'')+'-'+String(round.roundDate||'').replace(/[^0-9-]/g,'');
 const stamp=new Date().toISOString().replace(/[-:.]/g,'');
 return base+'-'+stamp+(response.headers.get('x-export-status')==='limited'?'-begransad':'')+'.json';
}
async function readRoundExportFile(response,onProgress){
 const raw=response.headers.get('x-export-bytes');
 const expected=raw===null?null:Number(raw);
 if(expected!==null&&(!Number.isSafeInteger(expected)||expected<1||expected>roundExportMaxBytes))throw new Error('Exportens filstorlek är ogiltig. Ingen fil har laddats ner.');
 let blob;
 if(response.body&&typeof response.body.getReader==='function'){
  const reader=response.body.getReader(),chunks=[];
  let received=0;
  try{
   for(;;){
    const part=await reader.read();
    if(part.done)break;
    received+=part.value.byteLength;
    if(received>roundExportMaxBytes||(expected!==null&&received>expected)){
     await reader.cancel().catch(()=>{});
     throw new Error('Exportfilens storlek stämmer inte. Ingen fil har laddats ner.');
    }
    chunks.push(part.value);onProgress(received,expected);
   }
  }finally{reader.releaseLock()}
  blob=new Blob(chunks,{type:'application/json'});
 }else{
  blob=await response.blob();onProgress(blob.size,expected);
 }
 if(!blob.size||blob.size>roundExportMaxBytes||(expected!==null&&blob.size!==expected))throw new Error('Exportfilen är tom eller ofullständig. Ingen fil har laddats ner.');
 return blob;
}
function confirmRoundExport(trigger){
 const round=activeRound;if(!round||round.source!=='live'||roundExportBusy||document.querySelector('[data-p1-export-confirm]'))return;
 const dialog=document.createElement('dialog');
 dialog.className='p1-modal p1-export-confirm';
 dialog.setAttribute('data-p1-export-confirm','');
 dialog.setAttribute('aria-labelledby','p1-export-confirm-title');
 dialog.setAttribute('aria-describedby','p1-export-confirm-description');
 dialog.innerHTML='<h2 id="p1-export-confirm-title">Exportera omgång</h2><p id="p1-export-confirm-description">Exportera all tillgänglig travdata för omgången som en JSON-fil för AI-analys.</p><div class="p1-modal-actions"><button type="button" class="p1-round-export" data-p1-export-cancel autofocus>Avbryt</button><button type="button" class="p1-round-export p1-export-confirm-submit" data-p1-export-submit>'+roundExportIcon+'<span>Exportera</span></button></div>';
 let phase='confirm',fileUrl=null,releaseTimer=null;
 function close(){
  if(!dialog.open||phase==='pending')return;
  dialog.close();
 }
 // Keep the Blob URL alive while the result is open. Give the browser time
 // to consume the last download even if the user immediately closes it.
 function cleanup(){
  if(fileUrl&&!releaseTimer){const url=fileUrl;fileUrl=null;releaseTimer=setTimeout(()=>URL.revokeObjectURL(url),60000)}
  dialog.remove();
  if(trigger?.isConnected)trigger.focus();
 }
 function finish(confirmed){
  if(!dialog.open||phase!=='confirm')return;
  if(!confirmed||activeRound!==round){close();return}
  phase='pending';
  return exportActiveRound(round,dialog,{
   ready(url){fileUrl=url;phase='ready'},
   failed(){phase='error'},
   close
  });
 }
 dialog.querySelector('[data-p1-export-cancel]').addEventListener('click',()=>finish(false));
 dialog.querySelector('[data-p1-export-submit]').addEventListener('click',()=>finish(true));
 dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
 dialog.addEventListener('close',cleanup,{once:true});
 document.body.appendChild(dialog);
 try{dialog.showModal()}catch{
  dialog.remove();
  const status=document.getElementById('p1-round-export-status');if(status)status.textContent='Bekräftelserutan kunde inte öppnas. Ingen export har startats.';
 }
}
async function exportActiveRound(round,dialog,state){
 if(!round||activeRound!==round||round.source!=='live'||roundExportBusy){state.failed();state.close();return}
 roundExportBusy=true;syncRoundExportButton();
 const status=document.getElementById('p1-round-export-status');if(status)status.textContent='';
 dialog.innerHTML='<h2 id="p1-export-confirm-title">'+roundExportIcon+'Exporterar omgång</h2><p id="p1-export-confirm-description">Sammanställer data för samtliga lopp och hästar.</p><progress class="p1-export-progress" max="1" aria-label="Exportförlopp"></progress><p class="p1-export-progress-note" data-p1-export-progress-note role="status" aria-live="polite">Export pågår – det kan ta upp till cirka tre minuter.</p>';
 dialog.setAttribute('aria-busy','true');
 const progress=dialog.querySelector('progress'),note=dialog.querySelector('[data-p1-export-progress-note]');
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),210000);
 try{
  const response=await fetch('/app/api/round-export?round_id='+encodeURIComponent(round.id),{method:'GET',credentials:'same-origin',cache:'no-store',headers:{'x-kentaurai-export':'1'},signal:controller.signal});
  if(!response.ok){
   let code='',stage='',reason='';try{const detail=await response.json();code=detail.error||'';stage=detail.stage||'';reason=detail.reason||''}catch{}
   const messages={export_busy:'En export körs redan eller har precis startats. Vänta en stund.',export_cost_limit:'Exporten stoppades av kostnadsskyddet. Ingen ofullständig fil har sparats.',export_usage_unavailable:'Exporten stoppades eftersom läsusage inte kunde verifieras.',export_rate_limit_unavailable:'Exportens kostnadsskydd är inte tillgängligt just nu.',export_round_closed:'Omgången har passerat spelstopp.',export_round_not_found:'Omgången kunde inte hittas.',export_file_too_large:'Exportfilen är för stor. Ingen ofullständig fil har sparats.',export_data_unavailable:'All data kunde inte sammanställas. Ingen fil har laddats ner.',forbidden:'Exporten blockerades av säkerhetsskyddet.',unauthorized:'Logga in igen och försök sedan.'};
   const message=messages[code]||(response.status===401?messages.unauthorized:'Exporten kunde inte slutföras (HTTP '+response.status+'). Ingen ofullständig fil har sparats.');
   const stageLabels={round_identity:'omgången',deadline:'spelstopp',current_facts:'aktuella startlistor och källdata',relevant_history:'historik',performance_features:'prestationer',equipment_response:'utrustning',person_context:'kusk- och tränarstatistik',race_priors:'loppstatistik',xlabs_profiles:'X-Labs',trajectory_trip:'loppförlopp',track_analysis:'banstatistik',horse_form:'hästform',driver_form:'kuskform',trainer_form:'tränarform',start_points:'startpoäng',conditions:'banförhållanden',sport_validation:'datavalidering',market:'odds och streck',serialization:'filgenerering',collection:'datasammanställning'};
   const reasonLabels={missing_observation:'Verifierad källdata saknas.',missing_cutoff:'Verifierad tidsgräns saknas.',query_limit:'Databasens frågegräns nåddes.',query_timeout:'En databasfråga tog för lång tid.',query_quota:'Databasen avbröt frågan på grund av en kvotgräns.',invocation_query_limit:'Cloudflares anropstak per Worker nåddes.',database_overloaded:'Databasen var tillfälligt överbelastad.',daily_query_quota:'Databasens dagliga kvot nåddes.',database_rate_limit:'Databasens anropsfrekvens begränsades.',schema:'Databasschemat kunde inte användas.'};
   const suffix=stageLabels[stage]?' Delsteg: '+stageLabels[stage]+'.':'';
   throw new Error(message+suffix+(reasonLabels[reason]?' '+reasonLabels[reason]:''));
  }
  if(!(response.headers.get('content-type')||'').toLowerCase().includes('application/json'))throw new Error('Exporten returnerade inte en JSON-fil.');
  note.textContent='Hämtar filen…';
  const blob=await readRoundExportFile(response,(bytes,total)=>{
   if(total!==null){progress.max=total;progress.value=bytes;note.textContent='Hämtar '+roundExportSize(bytes)+' av '+roundExportSize(total)+'…'}
   else note.textContent='Hämtar filen – '+roundExportSize(bytes)+' mottaget…';
  });
  const filename=roundExportFilename(response,round);
  const limited=response.headers.get('x-export-status')==='limited';
  const missingLabels={market:'odds och streck',start_points:'startpoäng',conditions:'banförhållanden',official_driver_stats:'officiell kuskstatistik',official_trainer_stats:'officiell tränarstatistik',relevant_history:'hästhistorik',track_analysis:'banstatistik',race_priors:'spår- och loppstatistik',horse_form:'hästform',driver_form:'kuskform',trainer_form:'tränarform',performance_features:'fördjupad prestation',equipment_response:'utrustningsanalys',person_context:'fördjupad kusk- och tränarstatistik',xlabs_profiles:'X-Labs-jämförelser',trajectory_trip:'loppförloppsanalys'};
  const missing=(response.headers.get('x-export-unavailable-sections')||'').split(',').map(key=>missingLabels[key]).filter(Boolean);
  const url=URL.createObjectURL(blob);
  state.ready(url);
  let file=null,canShare=false;
  try{
   file=new File([blob],filename,{type:'application/json'});
   canShare=typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[file]});
  }catch{}
  dialog.innerHTML='<h2 id="p1-export-confirm-title"><span class="p1-export-check">'+roundExportCheckIcon+'</span>Export klar</h2><div class="p1-export-file"><span class="p1-export-file-icon">'+roundExportIcon+'</span><div><strong data-p1-export-name></strong><small data-p1-export-size></small></div></div><p data-p1-export-limited hidden role="status" class="p1-export-progress-note"></p><p data-p1-export-diagnostic hidden class="p1-export-progress-note"></p><p id="p1-export-confirm-description" data-p1-export-download-status role="status" aria-live="polite">Startar nedladdningen…</p><p class="p1-export-location">Förväntad plats: Nedladdningar. Om filen inte visas där, använd länken nedan.</p><a class="p1-export-retry" data-p1-export-retry>Ladda ner igen</a><p class="p1-export-share-note" data-p1-export-share-note role="status" aria-live="polite"></p><div class="p1-modal-actions"><button type="button" class="p1-round-export" data-p1-export-share>'+roundExportShareIcon+'<span>Dela fil</span></button><button type="button" class="p1-round-export" data-p1-export-close>Stäng</button></div>';
  if(limited){
   dialog.querySelector('#p1-export-confirm-title').textContent='Export ofullständig';
   const warning=dialog.querySelector('[data-p1-export-limited]');warning.hidden=false;warning.textContent='All data kunde inte hämtas. Filen är inte komplett för AI-analys och sparas inte automatiskt. Saknas helt eller delvis: '+(missing.join(', ')||'se täckningen i filen')+'.';
   const first=response.headers.get('x-export-first-incomplete'),reason=response.headers.get('x-export-first-reason');
   const reasons={read_budget:'Läsbudgeten nåddes',statement_budget:'Frågebudgeten nåddes',time_budget:'Tidsbudgeten nåddes',advanced_read_headroom:'Reserv för läsbudgeten nåddes',cost_or_time_guard:'Tidigare läsning avbröts',database_overloaded:'Databasen överbelastad',database_rate_limit:'Databasens anropsfrekvens begränsades',invocation_query_limit:'Cloudflares anropstak nåddes',daily_query_quota:'Databasens dagliga kvot nåddes',query_quota:'Databasens kvotgräns nåddes',query_timeout:'Databasfrågan tog för lång tid',query_limit:'SQL-frågegräns nåddes',schema:'Databasschema saknas',missing_observation:'Verifierad observation saknas',missing_cutoff:'Verifierad tidsgräns saknas',unavailable:'Okänt databasfel'};
   const metric=(key)=>{const raw=response.headers.get(key);return raw!==null&&/^[0-9]+$/.test(raw)?Number(raw):null};
   const rows=metric('x-export-rows-read'),statements=metric('x-export-statements'),ms=metric('x-export-duration-ms'),retries=metric('x-export-overload-retries');
   const diagnostic=dialog.querySelector('[data-p1-export-diagnostic]');
   diagnostic.hidden=false;diagnostic.textContent='Första avbrott: '+(missingLabels[first]||missing[0]||'okänt avsnitt')+' – '+(reasons[reason]||'orsak okänd')+'. '+[rows!==null?new Intl.NumberFormat('sv-SE').format(rows)+' lästa rader':null,statements!==null?statements+' frågor':null,ms!==null?Math.round(ms/1000)+' s':null,retries!==null?retries+' överbelastningsförsök':null].filter(Boolean).join(' · ');
  }
  dialog.querySelector('[data-p1-export-name]').textContent=filename;
  dialog.querySelector('[data-p1-export-size]').textContent=roundExportSize(blob.size)+' · JSON';
  const download=dialog.querySelector('[data-p1-export-retry]');
  const downloadStatus=dialog.querySelector('[data-p1-export-download-status]');
  download.href=url;download.download=filename;
  if(limited){download.textContent='Ladda ner ofullständig fil';downloadStatus.textContent='Försök exportera igen senare eller välj att spara den ofullständiga filen.';dialog.querySelector('.p1-export-location').hidden=true;}
  download.addEventListener('click',()=>{downloadStatus.textContent='Nedladdning begärd. Kontrollera det exakta filnamnet och storleken i Nedladdningar.'});
  const share=dialog.querySelector('[data-p1-export-share]'),shareNote=dialog.querySelector('[data-p1-export-share-note]');
  if(limited){share.innerHTML=roundExportShareIcon+'<span>Dela felsökningsfil</span>';shareNote.textContent='Endast för felsökning, inte för AI-analys.';}
  if(!canShare){
   share.disabled=true;
   shareNote.textContent=(limited?'Endast för felsökning. ':'')+'Fildelning stöds inte i den här webbläsaren. Du kan ladda ner filen och bifoga den manuellt.';
  }else share.addEventListener('click',async()=>{
   if(share.disabled)return;
   share.disabled=true;shareNote.textContent='';
   try{await navigator.share({files:[file]});shareNote.textContent=limited?'Felsökningsfilen skickades till delningsfunktionen.':'Filen skickades till delningsfunktionen.'}
   catch(error){if(error?.name!=='AbortError')shareNote.textContent='Filen kunde inte delas. Ladda ner den och bifoga den manuellt.'}
   finally{share.disabled=false;if(limited&&!shareNote.textContent)shareNote.textContent='Endast för felsökning, inte för AI-analys.';}
  });
  const close=dialog.querySelector('[data-p1-export-close]');
  close.addEventListener('click',state.close);
  // Automatic download first; the same real anchor remains available for a
  // fresh, trusted user click on browsers that block delayed downloads.
  // Browsers do not expose the download manager's actual save result/path.
  if(!limited)try{download.click()}catch{downloadStatus.textContent='Filen är klar, men nedladdningen kunde inte startas automatiskt. Använd länken nedan.'}
  close.focus();
 }catch(error){
  state.failed();
  const message=controller.signal.aborted?'Exporten tog för lång tid. Ingen automatisk ny export har startats.':error.message||'Exporten misslyckades.';
  dialog.innerHTML='<h2 id="p1-export-confirm-title">Export misslyckades</h2><p id="p1-export-confirm-description" role="alert"></p><div class="p1-modal-actions"><button type="button" class="p1-round-export" data-p1-export-close>Stäng</button></div>';
  dialog.querySelector('#p1-export-confirm-description').textContent=message;
  const close=dialog.querySelector('[data-p1-export-close]');close.addEventListener('click',state.close);close.focus();
  const currentStatus=document.getElementById('p1-round-export-status');if(activeRound===round&&currentStatus?.isConnected)currentStatus.textContent=message;
 }finally{clearTimeout(timeout);dialog.removeAttribute('aria-busy');roundExportBusy=false;syncRoundExportButton()}
}
function renderRound(){
 const r=activeRound;if(!r)return;expandedHorses.clear();
 const backIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20v-7a4 4 0 0 0-4-4H4"/><path d="M9 14 4 9l5-5"/></svg>';
 const heading='<div class="p1-page-head"><div><div class="p1-kicker">Travdata</div><h1 class="p1-round-head-title"><span class="p1-game '+gameClass1(r.gameType)+'">'+esc1(r.gameType||'–')+'</span><span>'+esc1(roundTrackNames(r)||r.legs?.[0]?.trackName||'')+'</span></h1><p>'+esc1(date1(r.roundDate)+' · Start '+time1(r.scheduledStartAt)+' · Spelstopp '+time1(r.betStopAt))+'</p></div></div>';
 appEl.innerHTML='<div class="p1-round-view" data-p1-game-theme="'+esc1(r.gameType||'')+'"><div class="p1-row" style="justify-content:space-between;margin-bottom:12px"><button class="back" type="button" data-p1-action="back-upcoming">'+backIcon+'<span>Kommande omgångar</span></button>'+(r.source==='live'?'<button type="button" class="p1-round-export" data-p1-action="export-round" aria-label="Exportera hela omgången" aria-haspopup="dialog">'+roundExportIcon+'<span>Exportera</span></button>':sourceTag(r.source))+'</div><div id="p1-round-export-status" class="p1-round-export-status" role="status" aria-live="polite"></div>'+heading+'<div id="p1-legs-host"></div><div id="p1-coupon-host"></div><div id="p1-leg-host"><div class="p1-loading-line"></div></div></div>';
 syncRoundExportButton();
 refreshRoundCouponUi(r);
 if(r.source==='synthetic')renderLeg(r.legs.find(x=>x.number===activeLeg)||r.legs[activeLeg-1],true);
 else loadLiveLeg(r,activeLeg);
}
async function loadLiveLeg(round,leg){
 const host=document.getElementById('p1-leg-host');if(!host)return;const token=roundToken;host.innerHTML='<div class="p1-loading-line"></div>';
 const isCurrent=()=>token===roundToken&&activeRound===round&&activeLeg===leg&&currentRoute==='upcoming'&&host.isConnected;
  try{const data=await phase1Api.upcomingLeg(round.id,leg);if(!isCurrent())return;let forms={forms:[]},issue='';try{forms=await phase1Api.horseForms(round.id,leg)}catch(error){issue=error.message||'Formpoäng saknas'}if(!isCurrent())return;formLoadIssue=issue;for(const entry of data.entries||[])formScores.delete(String(entry.raceEntryId));for(const form of forms.forms||[])formScores.set(String(form.raceEntryId),form.score);const normalized={...data.leg,number:leg,entries:data.entries||[]};renderLeg(normalized,false)}
 catch(error){if(isCurrent())host.innerHTML=errorBox('Kunde inte läsa avdelningen: '+error.message,'retry-leg')}
}
function renderLeg(leg,isDemo){
 const host=document.getElementById('p1-leg-host');if(!host||!leg)return;
 const round=activeRound, entries=leg.entries||[];
 host.innerHTML='<div class="p1-leg-head"><div><h2>'+esc1(round.gameType)+'-'+activeLeg+' · '+esc1(leg.distanceM||leg.distance_m||'–')+' m · '+esc1(method1(leg.startMethod))+'</h2><p>'+esc1(leg.trackName||'')+' · '+(isDemo?'Syntetisk startlista':num1(leg.activeEntries??entries.length)+' startande')+'</p></div>'+sourceTag(isDemo?'synthetic':'live')+'</div>'+(formLoadIssue&&!isDemo?'<div class="p1-small" role="status">Formpoäng kunde inte läsas just nu; okända värden visas som –.</div>':'')+(!entries.length?'<div class="p1-card p1-empty"><strong>Ingen startlista</strong>Verifierade häststarter saknas för avdelningen.</div>':'<div class="p1-horses">'+entries.map(entry=>horseCard(entry,round,leg,isDemo)).join('')+'</div>');
 host.querySelectorAll('[data-p1-horse-select]').forEach(b=>b.onclick=()=>toggleRoundHorse(b.dataset.p1HorseSelect,b.closest('.p1-horse')));
 host.querySelectorAll('[data-p1-horse-open]').forEach(b=>b.onclick=()=>toggleHorse(b.dataset.p1HorseOpen,b.dataset.p1Entry,b.dataset.p1Source==='synthetic',leg));
}
function shoeMark(barefoot,shoes,changed){
 const text=String(shoes||'').toLowerCase();
 const isBarefoot=barefoot===true||barefoot===1||(barefoot==null&&['barfota','barefoot'].includes(text));
 const known=[true,false,1,0].includes(barefoot)||['barfota','barefoot','shod','skor på'].includes(text);
 if(!known)return '<span class="p1-shoe-unknown" title="Skostatus saknas">–</span>';
 return '<span class="p1-shoe-symbol'+(changed===true?' p1-equipment-changed':'')+'" aria-label="'+(isBarefoot?'Barfota':'Skor på')+'" title="'+(isBarefoot?'Barfota':'Skor på')+'"><svg aria-hidden="true" viewBox="0 0 15 17" width="10" height="12"><path d="M12 3 C3 0 2 4 2 9 C2 14 6 16 12 14" fill="none" stroke="currentColor" stroke-width="2"/>'+(isBarefoot?'<path d="M13 2 L3 15" stroke="currentColor" stroke-width="1.6"/>':'')+'</svg></span>';
}
function equipmentLine(e){
 const q=e.equipment||null;
 if(!q)return '<span class="p1-info-unit"><span class="p1-info-label">Skor:</span> <span class="p1-info-value">–</span></span><span class="p1-info-unit"><span class="p1-info-label">Vagn:</span> <span class="p1-info-value">–</span></span>';
 const flags=q.change||{};
 const shoes=shoeMark(q.barefootFront,q.shoesFront,flags.shoesFrontChanged===true)+' '+shoeMark(q.barefootRear,q.shoesRear,flags.shoesRearChanged===true);
 const type=String(q.sulkyType||'').trim().toLowerCase();
 const sulky=type?(type.includes('american')||type.includes('amerik')?'Am.':type.includes('vanlig')||type.includes('regular')||type.includes('standard')?'Va.':esc1(q.sulkyType)):'–';
 return '<span class="p1-info-unit p1-equipment"><span class="p1-info-label">Skor:</span> <span class="p1-info-value p1-shoes">'+shoes+'</span></span><span class="p1-info-unit"><span class="p1-info-label">Vagn:</span> <span class="p1-info-value'+(flags.sulkyTypeChanged===true?' p1-equipment-changed':'')+'">'+sulky+'</span></span>';
}
function horseCard(e,round,leg,isDemo){
 const entryId=e.raceEntryId||e.race_entry_id||e.horseId||e.horse_id;
 const horseId=e.horseId||e.horse_id||e.horse?.id||(isDemo?entryId:null);
 const startNumber=e.startNumber??e.start_number??null;
 const opened=expandedHorses.has(String(entryId));
 const score=isDemo?e.formScore:formScores.get(String(entryId));
 const sequence=isDemo?e.form:formSequence(e.recentStarts||[]);
 const noteCount=horseId?localData.notes.filter(n=>String(n.horseId)===String(horseId)).length:0;
 const scratched=e.scratched===true||e.scratched===1;
 const selected=!scratched&&startNumber!=null&&typeof roundDraft==='function'&&typeof activeLeg==='number'&&Boolean(roundDraft(round).legs[activeLeg-1]?.includes(Number(startNumber)));
 const handicap=Number(e.handicapM??e.handicap_m);
 const hasHandicap=Number.isFinite(handicap)&&handicap>0;
 const sex=String(e.sex||'').toLowerCase();
 const sexCode=['sto','mare','female','f'].includes(sex)?'s':['hingst','stallion','male','h','m'].includes(sex)?'h':['valack','gelding','v'].includes(sex)?'v':null;
 const age=Number(e.age);
 const description=(sexCode||'')+(Number.isInteger(age)&&age>0&&age<50?age:'');
 const trainer=e.trainerName||e.trainer_name;
 const meta=[description,trainer?'('+trainer+')':null].filter(Boolean).join(' ');
 const name=esc1(e.horseName||e.horse_name||'Okänd häst');
 const selectAttrs=!scratched&&startNumber!=null?'data-p1-horse-select="'+esc1(startNumber)+'" aria-pressed="'+selected+'"':'disabled';
 const label='<button type="button" class="p1-horse-select" '+selectAttrs+'><span class="p1-horse-num">'+esc1(startNumber??'–')+'</span><span class="p1-horse-title-stack"><span class="p1-horse-name-row"><span class="p1-horse-name" title="'+name+'">'+name+'</span>'+(scratched?'<span class="p1-scratched-label">STRUKEN</span>':'')+(!horseId?'':noteCount?'<span class="p1-note-dot" data-p1-note-indicator="'+esc1(horseId)+'">Anteckning</span>':'<span class="p1-note-dot" data-p1-note-indicator="'+esc1(horseId)+'" hidden>Anteckning</span>')+'</span>'+(meta?'<span class="p1-horse-meta" title="'+esc1(meta)+'">'+esc1(meta)+'</span>':'')+'</span></button>';
 const streckVal=e.betPercent==null&&e.bet_percent==null?'–':pct1(Number(e.betPercent??e.bet_percent)/100);
 const segerVal=e.careerWinRate==null?'–':(typeof pctWhole1==='function'?pctWhole1(e.careerWinRate):Math.round(Number(e.careerWinRate)*100)+' %');
 const chevronSvg='<svg class="p1-expand-chevron" viewBox="0 0 12 7" width="11" height="7" aria-hidden="true"><path d="M1.5 1.25L6 5.75L10.5 1.25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
 const topRight='<div class="p1-horse-top-right"><div class="p1-horse-headline-metrics"><div class="p1-horse-headline-metric seger"><small>Seger</small><strong>'+esc1(segerVal)+'</strong></div><div class="p1-horse-headline-metric streck"><small>Streck</small><strong>'+esc1(streckVal)+'</strong></div></div>'+(horseId?'<button type="button" class="p1-expand-btn" aria-expanded="'+opened+'" aria-label="'+(opened?'Dölj':'Visa')+' häststatistik" data-p1-horse-open="'+esc1(entryId)+'" data-p1-entry="'+esc1(horseId)+'" data-p1-source="'+(isDemo?'synthetic':'live')+'">'+chevronSvg+'</button>':'')+'</div>';
 const lane=esc1(e.lane??e.actual_lane??'–');
 const pengarVal=e.careerEarningsSek==null?'–':(typeof moneyWhole1==='function'?moneyWhole1(e.careerEarningsSek):Math.round(Number(e.careerEarningsSek))+' kr');
  // Both medians describe verified per-race amounts, not the career mean.
  // Show sample size alongside both to avoid overstating partial coverage.
  const medianCoverageText=coverage=>{
    const known=coverage?.knownStarts,career=coverage?.careerStarts;
    if(!Number.isSafeInteger(known)||known<0)return '';
    if(Number.isSafeInteger(career)&&career>0)return ' ('+known+' av '+career+' lopp)';
    return known>0?' ('+known+' lopp med uppgift)':'';
  };
  const renderMedianHtml=(value,coverage)=>{
    const amount=value==null?'–':(typeof moneyWhole1==='function'?moneyWhole1(value):Math.round(Number(value))+' kr');
    const cov=medianCoverageText(coverage);
    return '<span class="p1-info-value">'+esc1(amount)+'</span>'+(cov?'<span class="p1-info-label">'+esc1(cov)+'</span>':'');
  };
 const infoPair=(lbl,valHtml)=>'<span class="p1-info-unit"><span class="p1-info-label">'+lbl+'</span> <span class="p1-info-value">'+valHtml+'</span></span>';
 const isVolt=String(leg?.startMethod||leg?.start_method||'').trim().toLowerCase().includes('volt');
 const line2='<div class="p1-horse-info">'+infoPair('Kusk:',esc1(e.driverName||e.driver_name||e.driver?.name||'Okänd kusk'))+equipmentLine(e)+(isVolt?infoPair('Spår:',lane):'')+'</div>';
  const sourceConflict=e.careerMoneySourceConflict
    ?'<span class="p1-money-conflict" role="note" title="Officiella källor har motstridiga karriärbelopp; den mest relevanta källan visas." aria-label="Motstridiga officiella belopp"> ⚠</span>':'';
  const line3='<div class="p1-horse-info">'+infoPair('Pengar:',esc1(pengarVal)+sourceConflict)+(hasHandicap?'<span class="p1-handicap-badge">+'+esc1(handicap)+' m tillägg</span>':'')+'</div>';
  const line3FirstPrize='<div class="p1-horse-info"><span class="p1-info-unit"><span class="p1-info-label">Förstapris median:</span> '+renderMedianHtml(e.medianFirstPrizeSek,e.firstPrizeCoverage)+'</span></div>';
  const line3Earnings='<div class="p1-horse-info"><span class="p1-info-unit"><span class="p1-info-label">Intjänat median:</span> '+renderMedianHtml(e.medianEarningsPerStartSek,e.earningsCoverage)+'</span></div>';
 const roundYear=Number(String(round?.roundDate||'').slice(0,4))||new Date().getFullYear();
 const fmtYr=(stat,yr)=>typeof yearStatText==='function'?yearStatText(stat,yr):(stat&&stat.starts!=null?yr+': '+(stat.partial?'minst ':'')+stat.starts+' ('+(stat.wins==null?'–':stat.wins)+'-'+(stat.seconds==null?'–':stat.seconds)+'-'+(stat.thirds==null?'–':stat.thirds)+')':yr+': –');
 const renderYear=(stat,year,conflict)=>{
   const full=fmtYr(stat,year);
   const prefix=year+': ';
   const valText=full.startsWith(prefix)?full.slice(prefix.length):full;
   const main='<span class="p1-info-label">'+esc1(year)+':</span> <span class="p1-info-value">'+esc1(valText)+'</span>';
   if(!conflict)return main;
   return main+' <span class="p1-money-conflict" role="note" title="ATG:s årsstatistik och lagrade slutresultat motsäger varandra. Den lagrade historiken visas som ett minimum." aria-label="Motstridig årsstatistik"> ⚠ '+esc1('ATG '+fmtYr(conflict.official,year))+'</span>';
 };
 const line4='<div class="p1-horse-info p1-horse-years"><span class="p1-info-unit">'+renderYear(e.yearStats?.prevYear,roundYear-1,e.annualSourceConflicts?.prevYear)+'</span><span class="p1-info-unit">'+renderYear(e.yearStats?.currentYear,roundYear,e.annualSourceConflicts?.currentYear)+'</span></div>';
 const formMetric='<div class="p1-horse-metric"><small>Formpoäng</small><strong>'+esc1(score==null?'–':score)+'</strong><div class="p1-form p1-horse-metric-sub" data-p1-form-sequence="'+esc1(horseId)+'">'+formHtml(sequence)+'</div></div>';
 const recordContextFor=rec=>{
   const place=rec?.placing,track=rec?.trackName,year=rec?.year;
   return Number.isSafeInteger(place)&&place>=0&&typeof track==='string'&&track.trim()
     &&Number.isSafeInteger(year)&&year>=1800&&year<=2999
     &&rec?.raceEntryId?{placing:place,trackName:track.trim(),year}:null;
 };
 const record=e.matchingRecord;
 const winRecord=e.matchingWinRecord;
 const stats=!horseId?'<div class="p1-small">Häst-ID saknas. Historik och form kan inte kopplas till starten.</div>':'<div class="p1-horse-stats">'+formMetric+metric('Första 200',pace1(e.first200??e.fastestFirst200?.value))+metric('Sista 400',pace1(e.last400??e.fastestLast400?.value))+metric('Rekord alla',pace1(record?.value??record),recordContextFor(record))+metric('Rekord vinst',pace1(winRecord?.value??winRecord),recordContextFor(winRecord))+'</div>';
 return '<article class="p1-horse'+(scratched?' p1-horse-scratched':'')+(selected?' p1-horse-selected':'')+'"><div class="p1-horse-grid"><div class="p1-horse-top">'+label+topRight+'</div><div class="p1-horse-body">'+line2+line3+line3FirstPrize+line3Earnings+line4+'<div class="p1-horse-separator" aria-hidden="true"></div>'+stats+'</div></div><div class="p1-expanded-host" data-p1-expanded="'+esc1(entryId)+'" '+(opened?'':'hidden')+'>'+(opened?'<div class="p1-loading-line"></div>':'')+'</div></article>';
}
function metric(label,value,recordContext){
 const place=recordContext?.placing,track=recordContext?.trackName,year=recordContext?.year;
 const valid=Number.isSafeInteger(place)&&place>=0&&typeof track==='string'&&track.trim()
   &&Number.isSafeInteger(year)&&year>=1800&&year<=2999;
 const shade=place===1?'p1-result-win':place===0||place>=4?'p1-result-dq':'';
 const detail=valid?'<div class="p1-horse-metric-sub p1-record-context"><span class="p1-record-place'+(shade?' '+shade:'')+'">'+esc1(place)+'</span> - '+esc1(track)+' '+esc1(year)+'</div>':'';
 return '<div class="p1-horse-metric"><small>'+label+'</small><strong>'+esc1(value)+'</strong>'+detail+'</div>';
}
function formHtml(values){if(!Array.isArray(values)||!values.length)return '<span>–</span>';return values.map((value,index)=>{const segs=resultFormSegments(value);const result=segs.map(seg=>'<span class="p1-result '+(seg.kind==='win'?'p1-result-win':seg.kind==='gallop'?'p1-gallop':seg.kind==='disqualified'?'p1-result-dq':'')+'">'+esc1(seg.text)+'</span>').join('');return (index?'<span>-</span>':'')+result}).join('')}
function formSequence(starts){return (starts||[]).slice(0,5).map(start=>displayStartResult(start)??'–')}
async function toggleHorse(entryId,horseId,isDemo,leg){
 const key=String(entryId),host=document.querySelector('[data-p1-expanded="'+CSS.escape(key)+'"]');
 if(!host)return;
 const expandButton=host.closest('.p1-horse')?.querySelector('[data-p1-horse-open]');
 const requestToken=(host.p1RequestToken||0)+1;host.p1RequestToken=requestToken;
 const setExpanded=value=>{if(expandButton){expandButton.setAttribute('aria-expanded',String(value));expandButton.setAttribute('aria-label',(value?'Dölj':'Visa')+' häststatistik')}};
 if(expandedHorses.has(key)){expandedHorses.delete(key);host.hidden=true;host.innerHTML='';setExpanded(false);return}
 expandedHorses.add(key);host.hidden=false;host.innerHTML='<div class="p1-loading-line"></div>';setExpanded(true);
 const round=activeRound,number=activeLeg,token=roundToken;
 let profile=null,factData=null;
 if(isDemo){const demo=leg.entries.find(x=>String(x.horseId)===String(horseId));profile={starts:(demo?.history||[]).map((item,index)=>demoHistory(item,index,horseId)),entity:{name:demo?.horseName}};factData=demo}
 else{
  // Exactly the same finalized round-specific starts as the compact form
  // row; never substitute an unrestricted cached horse profile.
  const entry=leg.entries.find(x=>String(x.raceEntryId)===key);
  profile={starts:entry?.recentStarts||[]};
  try{factData=await phase1Api.horseFacts(round.id,number,entryId)}
  catch(error){factData={error:error.message}}
 }
 if(!host.isConnected||host.p1RequestToken!==requestToken||!expandedHorses.has(key)||token!==roundToken||activeRound!==round||activeLeg!==number)return;
 host.innerHTML=expandedHorseContent(horseId,profile,factData,isDemo,leg,round);
 bindNotePanel(host.querySelector('.p1-notes'));
}
function demoHistory(item,index,horseId){return{race_date:item.date,track_name:item.track,race_number:item.raceNumber,distance_m:item.distanceM,start_method:item.startMethod,actual_lane:item.lane,driver_name:item.driverName,placing_text:item.placing,km_time:item.kmTime,entry_id:horseId+'-start-'+item.date+'-'+item.raceNumber,xlabs:{first200Time:item.first200,last400Time:item.last400}}}
function compactMetric(metric){if(!metric)return{value:'–',note:'Underlag saknas'};const starts=metric.starts??0,wins=metric.wins??0;return{value:metric.winRate==null?'–':pct1(metric.winRate),note:num1(wins)+' segrar / '+num1(starts)+' starter'}}
function expandedHorseContent(horseId,profile,factsData,isDemo,leg,round){
 const starts=profile?.starts||[];const metrics=factsData?.metrics||factsData?.stats||{};
 const demoStats=isDemo?{...(factsData?.stats||{})}:null;
 if(demoStats){
  const rows=factsData?.history||[],startMethod=String(leg?.startMethod||'').toLowerCase(),laneNumber=Number(factsData?.lane);
  const rowMethod=row=>String(row.startMethod||row.start_method||'').toLowerCase();
  const rowLane=row=>Number(row.lane??row.actual_lane);
  const placing=row=>String(row.placing??row.placing_text??'');
  const history=rows.filter(row=>{const date=row.date||row.raceDate||row.race_date;if(!date||!round?.roundDate)return true;return date<=round.roundDate&&date>=new Date(new Date(round.roundDate+'T12:00:00Z').getTime()-365*86400000).toISOString().slice(0,10)});
   const metricFor=(subset,label)=>{const known=subset.filter(row=>/^(?:\\d+G?|GD)$/i.test(placing(row)));const wins=known.filter(row=>Number.parseInt(placing(row),10)===1).length;return{wins,starts:known.length,winRate:known.length?wins/known.length:null,label}};
  let laneLabel='Spår saknas';
  let laneMatch=()=>false;
  if(startMethod==='auto'&&laneNumber>=1&&laneNumber<=12){const back=laneNumber>=9;laneLabel=back?'Bakspår auto':'Framspår auto';laneMatch=row=>rowMethod(row)==='auto'&&(back?rowLane(row)>=9&&rowLane(row)<=12:rowLane(row)>=1&&rowLane(row)<=8)}
  else if(startMethod==='volt'&&laneNumber>=1&&laneNumber<=12){const favored=[1,6,7].includes(laneNumber);laneLabel=favored?'Fördelsspår volt':'Övriga spår volt';laneMatch=row=>rowMethod(row)==='volt'&&([1,6,7].includes(rowLane(row))===favored)}
  else if(startMethod==='monté'){laneLabel='Spårtyp monté';laneMatch=row=>rowMethod(row)==='monté'&&rowLane(row)===laneNumber}
  const laneRows=history.filter(laneMatch),trackName=String(leg?.trackName||'').toLowerCase(),driverName=String(factsData?.driverName||factsData?.driver_name||'').toLowerCase(),distance=Number(leg?.distanceM||leg?.distance_m);
   demoStats.currentTrack=metricFor(history.filter(row=>String(row.track||row.track_name||'').toLowerCase()===trackName),'På vald bana');
   demoStats.laneType=metricFor(laneRows,laneLabel);
   demoStats.sameDistanceGroup=metricFor(history.filter(row=>Number(row.distanceM||row.distance_m)===distance),'Samma distans');
   demoStats.sameStartMethod=metricFor(history.filter(row=>rowMethod(row)===startMethod),'Samma startmetod');
   demoStats.currentDriver=metricFor(history.filter(row=>String(row.driverName||row.driver_name||'').toLowerCase()===driverName),'Med vald kusk');
   demoStats.rolling12Months=metricFor(history,'Senaste 12 månaderna');
   const knownGallop=history.filter(row=>/^(?:\\d+G?|GD)$/i.test(placing(row))),gallops=knownGallop.filter(row=>/G/i.test(placing(row))).length;
   demoStats.gallop={starts:knownGallop.length,gallops,rate:knownGallop.length?gallops/knownGallop.length:null};
 }
 const activeMetrics=isDemo?demoStats:metrics;
 const driverForm=factsData?.driver?.form??factsData?.stats?.driverForm??null,trainerForm=factsData?.trainer?.form??factsData?.stats?.trainerForm??null;
 const track=compactMetric(activeMetrics.currentTrack||activeMetrics.track);
 const lane=compactMetric(activeMetrics.laneType||activeMetrics.lane);
 const distance=compactMetric(activeMetrics.sameDistanceGroup||activeMetrics.distance);
 const method=compactMetric(activeMetrics.sameStartMethod||activeMetrics.method);
 const driver=compactMetric(activeMetrics.currentDriver||activeMetrics.driver);
 const year=compactMetric(activeMetrics.rolling12Months||activeMetrics.twelveMonths);
 const gallopMetric=activeMetrics.gallop;
 const gallopRate=gallopMetric?.gallopRate??gallopMetric?.rate??null;
 const gallopNote=gallopMetric?.starts==null?'Känd galoppstatus saknas':num1(gallopMetric.gallops??0)+' av '+num1(gallopMetric.starts)+' starter';
 const cards=[
  ['På dagens bana',track.value,track.note],[(activeMetrics.laneType?.label||activeMetrics.lane?.label||'Relevant spårtyp'),lane.value,lane.note],
  ['Samma distans',distance.value,distance.note],['Samma startmetod',method.value,method.note],
  ['Med dagens kusk',driver.value,driver.note],['Senaste 12 månaderna',year.value,year.note],
  ['Galopp %',gallopRate==null?'–':pct1(gallopRate),gallopNote],
  ['Kusk & tränare · Form','', '<div class="p1-stat-pair"><div><span>Kusk</span><strong>'+(driverForm==null?'–':esc1(driverForm)+'/100')+'</strong></div><div><span>Tränare</span><strong>'+(trainerForm==null?'–':esc1(trainerForm)+'/100')+'</strong></div></div>']
 ];
 const statsError=factsData?.error?'<div class="p1-notice p1-error">Statistik kunde inte läsas: '+esc1(factsData.error)+' · Värden visas som okända.</div>':'';
 const historyError=(profile?.error||profile?.historyError)?'<div class="p1-notice p1-error">Historik kunde inte läsas: '+esc1(profile.error||profile.historyError)+'</div>':'';
 return '<div class="p1-horse-expanded">'+statsError+'<section><div class="p1-section-title"><h2>Statistik under liknande förutsättningar</h2><span>'+(isDemo?'Syntetiska exempel':'Verifierade värden · saknade värden visas som –')+'</span></div><div class="p1-stat-grid">'+cards.map(([label,value,note])=>'<div class="p1-stat-card"><div class="p1-stat-label">'+esc1(label)+'</div>'+(value!==''?'<div class="p1-stat-value">'+esc1(value)+'</div>':'')+'<div class="p1-stat-note">'+note+'</div></div>').join('')+'</div></section><section class="p1-section"><div class="p1-section-title"><h2>Senaste fem starterna</h2><span>Nyaste först</span></div>'+historyError+historyMarkup(starts.slice(0,5))+'</section><section class="p1-section"><div class="p1-section-title"><h2>Mina hästanteckningar</h2><span>Gemensamt med hästprofilen</span></div>'+notePanelMarkup(horseId,starts,isDemo)+'</section></div>'
}
function normalizeStart(start,index){return{raceEntryId:start.raceEntryId||start.race_entry_id||start.entry_id||start.id||null,date:start.date||start.race_date,track:start.track||start.track_name,raceNumber:start.raceNumber||start.race_number,distanceM:start.actual_start_distance_m??start.distanceM??start.distance_m,startMethod:start.startMethod||start.start_method,lane:start.lane||start.actual_lane,driverName:start.driverName||start.driver_name||start.rider_name,placing:displayStartResult(start),kmTime:start.kmTime||start.km_time,xlabs:start.xlabs||null,index}}
function historyMarkup(rows){
 if(!rows?.length)return '<div class="p1-card p1-empty"><strong>Ingen historik att visa</strong>Verifierade starter saknas eller är ofullständiga.</div>';
 const list=rows.map((raw,index)=>{const r=normalizeStart(raw,index);const dateTrack=[date1(r.date),r.track,r.raceNumber?'Lopp '+r.raceNumber:null].filter(Boolean).join(' · ');const facts=[r.distanceM!=null?r.distanceM+' m':null,method1(r.startMethod),r.lane!=null?'Spår '+r.lane:null].filter(Boolean).join(' · ');return{r,dateTrack,facts}}).map(({r,dateTrack,facts})=>'<div class="p1-history-item"><div class="p1-history-main">'+esc1(dateTrack)+'</div><div class="p1-history-result">'+esc1(r.placing||'–')+' · '+esc1(r.kmTime||'–')+'</div><div class="p1-history-sub">'+esc1(facts)+' · '+esc1(r.driverName||'Kusk/ryttare saknas')+'</div></div>').join('');
 const desktop=rows.map((raw,index)=>{const r=normalizeStart(raw,index);return'<tr><td>'+esc1(date1(r.date))+'<br><span class="p1-small">'+esc1(r.track||'–')+'</span></td><td>Lopp '+esc1(r.raceNumber??'–')+' · '+esc1(r.distanceM??'–')+' m<br><span class="p1-small">'+esc1(method1(r.startMethod))+' · Spår '+esc1(r.lane??'–')+'</span></td><td class="p1-history-driver">'+esc1(r.driverName||'–')+'</td><td>'+esc1(r.placing||'–')+'</td><td>'+esc1(r.kmTime||'–')+'</td></tr>'}).join('');
 return '<div class="p1-history-table-wrap"><table class="p1-history-table"><thead><tr><th>Datum / Bana</th><th>Lopp / Distans / Start</th><th>Kusk / Ryttare</th><th>Plac.</th><th>Tid</th></tr></thead><tbody>'+desktop+'</tbody></table></div><div class="p1-mobile-history">'+list+'</div>'
}
function notesFor(horseId){return localData.notes.filter(n=>String(n.horseId)===String(horseId)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))}
function noteContextLabel(start){const r=normalizeStart(start);return [date1(r.date),r.track,r.raceNumber?'Lopp '+r.raceNumber:null].filter(Boolean).join(' · ')}
function notePanelMarkup(horseId,starts=[],includeDemo=false){
 const rows=[...notesFor(horseId),...(includeDemo?demoNotes.filter(note=>String(note.horseId)===String(horseId)):[])];const draft=activeNoteDraft?.horseId===String(horseId)?activeNoteDraft:null;
 const noteCards=rows.length?'<div class="p1-notes-list">'+rows.map(note=>{const context=(starts||[]).find(start=>String(normalizeStart(start).raceEntryId||'')===String(note.raceEntryId||''));return'<article class="p1-note-card"><div class="p1-note-meta">'+(context?esc1(noteContextLabel(context))+' · ':'')+'Skapad '+esc1(date1(note.createdAt))+(note.source==='synthetic'?' · syntetiskt exempel':'')+'</div>'+(context?'<div class="p1-small">'+esc1(noteFacts(context))+'</div>':'')+'<div class="p1-note-text">'+esc1(note.text)+'</div>'+(note.source==='synthetic'?'':'<div class="p1-note-actions"><button type="button" class="p1-button" data-p1-action="edit-note" data-note-id="'+esc1(note.id)+'" data-horse-id="'+esc1(horseId)+'">Redigera</button><button type="button" class="p1-button danger" data-p1-action="delete-note" data-note-id="'+esc1(note.id)+'">Radera</button></div>')+'</article>'}).join('')+'</div>':'<div class="p1-card p1-empty"><strong>Inga anteckningar</strong>Egna kommentarer följer hästen mellan omgångar.</div>';
 const options=(starts||[]).map((raw,index)=>({r:normalizeStart(raw,index),raw})).filter(x=>x.r.raceEntryId).map(({r})=>'<option value="'+esc1(r.raceEntryId)+'" '+(draft?.raceEntryId===String(r.raceEntryId)?'selected':'')+'>'+esc1(noteContextLabel(r))+'</option>').join('');
 const editor=draft?'<div class="p1-editor" data-note-editor="'+esc1(horseId)+'"><div class="p1-label">'+(draft.noteId?'Redigera anteckning':'Ny anteckning')+'</div><label class="p1-label">Historisk start (valfritt)<select class="p1-select" data-p1-note-race="'+esc1(horseId)+'"><option value="">Allmän anteckning</option>'+options+((starts||[]).length&&!options?'<option value="" disabled>Historiska start-ID:n saknas i API:et</option>':'')+'</select></label><textarea class="p1-textarea" data-p1-note-text="'+esc1(horseId)+'" maxlength="2000" placeholder="Skriv en egen observation…">'+esc1(draft.text||'')+'</textarea><div class="p1-note-preview" data-p1-note-preview="'+esc1(horseId)+'">'+(draft.raceEntryId&&draft.context?'<div class="p1-preview">'+esc1(noteContextLabel(draft.context))+' · '+esc1(noteFacts(draft.context))+'</div>':'<div class="p1-small">Ingen historisk start vald.</div>')+'</div><div class="p1-row wrap">'+button('Avbryt','cancel-note')+button('Spara anteckning','save-note','primary')+'</div></div>':'';
 return '<div class="p1-notes" data-horse-id="'+esc1(horseId)+'" data-p1-starts="'+encodeURIComponent(JSON.stringify(starts||[]))+'">'+noteCards+'<div class="p1-row wrap" style="margin-top:8px">'+button('+ Ny anteckning','new-note')+'</div>'+editor+'</div>'
}
function noteFacts(start){const r=normalizeStart(start);const x=r.xlabs||{};return[ r.distanceM!=null?r.distanceM+' m':null,method1(r.startMethod),r.lane!=null?'Spår '+r.lane:null,r.driverName,r.kmTime?'Km-tid '+r.kmTime:null,x.first200Time?'Första 200 '+x.first200Time:null,x.last400Time?'Sista 400 '+x.last400Time:null].filter(Boolean).join(' · ')}
function bindNotePanel(){}
async function renderStatistics(){
 currentRoute='statistics';setNav1('statistics');
 const page=['horses','drivers','trainers','tracks'].includes(state.statisticsPage)?state.statisticsPage:'horses';
 state.statisticsPage=page;
 if(page==='tracks'&&typeof renderTracks==='function')await renderTracks();
 else if(typeof renderEntityList==='function')await renderEntityList(page);
 setNav1('statistics');
}
async function renderProfileNotes(){
 const detail=state.detail;if(!detail||detail.page!=='horses'||state.tab!=='notes')return;
 const horseId=String(detail.id),host=appEl;const previous=host.querySelector('.p1-profile-notes');if(previous)previous.remove();
 const section=document.createElement('section');section.className='p1-section p1-profile-notes';section.innerHTML='<div class="p1-loading-line"></div>';host.append(section);
 let profile=profiles.get(horseId);if(!profile){try{profile=await phase1Api.horseProfile(horseId);profiles.set(horseId,profile)}catch(error){profile={error:error.message,starts:[]}}}
 if(!section.isConnected)return;
 section.innerHTML='<div class="p1-section-title"><h2>Mina hästanteckningar</h2><span>Gemensamma med startlistorna</span></div>'+(profile.error?'<div class="p1-notice p1-error">Historiska starter kunde inte läsas: '+esc1(profile.error)+'</div>':'')+notePanelMarkup(horseId,profile.starts||[]);
}
function installProfileNotes(){
 if(typeof detailTabs==='function'){const oldTabs=detailTabs;detailTabs=function(type){const list=oldTabs(type).filter(([id])=>!['external_stats','interviews'].includes(id));return type==='horse'?list.concat([['notes','Anteckningar']]):list}}
 if(typeof renderDetail==='function'){const oldRender=renderDetail;renderDetail=async function(){await oldRender();if(state.detail?.page==='horses'&&state.tab==='notes')await renderProfileNotes()}}
}
const priorPhase1SetNav=typeof setNav==='function'?setNav:null;
if(priorPhase1SetNav)setNav=function(page){priorPhase1SetNav(page);if(page==='start')currentRoute='trend';if(currentRoute==='trend')setNav1('trend');else if(currentRoute==='statistics')setNav1('statistics');else if(currentRoute==='upcoming'||currentRoute==='systems')setNav1('spel');else if(currentRoute==='settings')setNav1('');};
function renderSettings(){
 currentRoute='settings';setNav1('');
 // The v079 settings overlay owns the complete Drift/Data experience.
 // Phase 1 navigation must not replace it with the legacy summary page.
 const driftSettings=window.__kentauraiSettingsDrift?.render;
 if(typeof driftSettings==='function')return driftSettings('drift');
 appEl.innerHTML=pageHead('Inställningar','Driftstatus och datatäckning')+errorBox('Inställningspanelen kunde inte laddas. Uppdatera sidan.');
}
async function loadBuilderRounds(){
 const current=builderType;
 if(builderRoundsCache[current]){upcomingItems=builderRoundsCache[current].upcoming;historyRounds=builderRoundsCache[current].history;builderLoadError='';return}
 try{
  const [upcoming,history]=await Promise.all([phase1Api.upcomingRounds(current),phase1Api.historicalRounds(current)]);
  if(current!==builderType)return;
  upcomingItems=(upcoming.items||[]).map(x=>({...x,gameType:x.gameType||x.game_type,roundDate:x.roundDate||x.round_date,trackNames:x.trackNames||x.track_names,source:'live'}));
  const seenHistory=new Map();
  for(const x of history.items||[]){const item={id:x.roundId||x.round_id||x.id,gameType:x.gameType||x.game_type,roundDate:x.roundDate||x.round_date,trackNames:x.trackNames||x.track_names||x.trackName||'',source:'live',historical:true};if(item.id&&item.gameType===current&&!seenHistory.has(String(item.id)))seenHistory.set(String(item.id),item)}
  historyRounds=[...seenHistory.values()];builderLoadError='';builderRoundsCache[current]={upcoming:upcomingItems,history:historyRounds};
 }catch(error){historyRounds=[];upcomingItems=[];builderLoadError=error.message}
}
let builderLoadError='';
async function renderBuilder(alreadyLoaded=false){
 currentRoute='systems';spelView='builder';setNav1('spel');if(!alreadyLoaded){appEl.innerHTML=pageHead('Registrera system','Full insats · manuella val')+spelSwitcher('builder')+'<div class="p1-loading-line"></div>';await loadBuilderRounds();if(currentRoute!=='systems'||spelView!=='builder')return}
 const rows=[...upcomingItems.filter(x=>x.gameType===builderType),...historyRounds];
 if(demoEnabled&&builderDemo){rows.push(...demoRounds.filter(x=>x.gameType===builderType).map(x=>({...x,source:'synthetic'})))}
 if(!builderRoundId||!rows.some(x=>String(x.id)===String(builderRoundId))){builderRound=rows[0]||null;builderRoundId=builderRound?.id||''}
 appEl.innerHTML=pageHead('Registrera system','Full insats · manuella val')+spelSwitcher('builder')+'<div id="p1-storage-status"></div><div class="p1-card p1-card-pad p1-section"><div class="p1-section-title"><h2>Omgång</h2><span>Kommande eller historisk</span></div><div class="p1-builder-selects"><label><span class="p1-label">Spelform</span><select class="p1-select" data-p1-builder-type>'+ACTIVE_GAME_TYPES.map(type=>'<option value="'+type+'" '+(builderType===type?'selected':'')+'>'+type+'</option>').join('')+'</select></label><label><span class="p1-label">Välj omgång</span><select class="p1-select" data-p1-builder-round>'+(rows.length?rows.map(x=>'<option value="'+esc1(x.id)+'" '+(String(x.id)===String(builderRoundId)?'selected':'')+'>'+esc1(x.gameType+' · '+date1(x.roundDate)+' · '+(x.trackNames||'Bana saknas')+(x.source==='synthetic'?' · Syntetiskt exempel':x.historical?' · Historisk':' · Kommande'))+'</option>').join(''):'<option value="">Ingen omgång tillgänglig</option>')+'</select></label><div class="p1-row wrap">'+(demoEnabled?button(builderDemo?'Dölj demo-omgångar':'Visa syntetiska omgångar','toggle-builder-demo'):'')+(builderLoadError?'<span class="p1-small">Kunde inte läsa omgångar: '+esc1(builderLoadError)+'</span>'+button('Försök igen','retry-builder'):'')+'</div></div><div class="p1-synthetic-banner">'+(builderRound?.source==='synthetic'?'Syntetisk exempelomgång vald.':'Omgångslistan hämtas från befintliga läs-API:er.')+'</div></div>'+(builderRound?builderLegMarkup():'<div class="p1-card p1-empty"><strong>Ingen omgång att välja</strong>Läs in en omgång från databasen.</div>')+'<div class="p1-section"><div class="p1-section-title"><h2>Systemöversikt</h2><span>Alla '+legCount1(builderType)+' avdelningar krävs för att spara</span></div>'+builderSummary()+'<div class="p1-save-row"><input class="p1-input" data-p1-builder-name maxlength="60" placeholder="Systemnamn (valfritt)" value="'+esc1(builderName)+'">'+button('Rensa val','clear-builder')+button('Spara system','save-system','primary')+'</div><div id="p1-builder-message" class="p1-small" role="status"></div></div>';
 renderStorageNotice();
 appEl.querySelector('[data-p1-builder-type]').onchange=event=>{if(!ACTIVE_GAME_TYPES.includes(event.target.value))return;builderType=event.target.value;builderRoundId='';builderLegs=emptyBuilderLegs();renderBuilder()};
  appEl.querySelector('[data-p1-builder-round]').onchange=event=>{builderRoundId=event.target.value;builderRound=rows.find(x=>String(x.id)===String(builderRoundId))||null;builderLegs=emptyBuilderLegs();renderBuilder(true)};
 appEl.querySelector('[data-p1-builder-name]').oninput=event=>{builderName=event.target.value};
  appEl.querySelectorAll('[data-p1-number]').forEach(b=>b.onclick=()=>{const index=Number(b.dataset.legIndex),value=Number(b.dataset.p1Number),set=new Set(builderLegs[index]);if(set.has(value))set.delete(value);else set.add(value);builderLegs[index]=[...set].sort((a,b)=>a-b);renderBuilder(true)});
}
function builderLegMarkup(){return '<div class="p1-builder-legs">'+Array.from({length:legCount1(builderType)},(_,i)=>{const l=builderRound?.legs?.[i]||{};const selected=builderLegs[i]||[];return'<section class="p1-card p1-builder-leg" data-p1-builder-leg="'+(i+1)+'"><div class="p1-builder-leg-head"><strong>'+builderType+'-'+(i+1)+'</strong><span>'+esc1(l.distanceM||l.distance_m||'–')+' m · '+esc1(method1(l.startMethod||l.start_method))+'</span><span class="p1-spike">'+(selected.length===1?'SPIK':'')+'</span><span class="p1-small">'+selected.length+' valda</span></div><div class="p1-number-grid">'+Array.from({length:15},(_,n)=>'<button type="button" class="p1-number '+(selected.includes(n+1)?'selected':'')+'" data-p1-number="'+(n+1)+'" data-leg-index="'+i+'" aria-pressed="'+selected.includes(n+1)+'">'+(n+1)+'</button>').join('')+'</div></section>'}).join('')+'</div>'}
function builderSummary(){const calc=calculateSystem(builderLegs,builderType);return'<div class="p1-summary-grid"><div class="p1-summary-item"><small>Antal rader</small><strong>'+ (calc.complete?num1(calc.rows):'Ofullständigt')+'</strong></div><div class="p1-summary-item"><small>Spikar</small><strong>'+calc.spikes+'</strong></div><div class="p1-summary-item"><small>Radpris</small><strong>'+money1(calc.linePrice)+'</strong></div><div class="p1-summary-item"><small>Systemkostnad</small><strong>'+money1(calc.cost)+'</strong></div></div>'}
function addLocalSystem(){
 const calc=calculateSystem(builderLegs,builderType);const message=document.getElementById('p1-builder-message');
 if(!builderRound||!calc.complete){if(message)message.innerHTML='<span class="p1-result-dq">Välj en omgång och minst ett nummer i varje avdelning.</span>';return}
 const system={roundId:String(builderRound.id),gameType:builderType,roundDate:builderRound.roundDate,trackNames:builderRound.trackNames||'',systemName:builderName.trim()||'Manuellt system',legs:builderLegs.map(leg=>[...leg]),rowCount:calc.rows,stakeSek:calc.cost,settlementState:'pending',payoutSek:null,netSek:null,winnerNumbers:null,createdAt:new Date().toISOString(),source:'local',historical:Boolean(builderRound.historical||new Date(builderRound.roundDate+'T23:59:59')<new Date())};
 const resultId=globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
 const next={...localData,systems:[{...system,id:'system-'+resultId},...localData.systems]};
 if(!persist(next)){if(message)message.innerHTML='<span class="p1-result-dq">Systemet sparades inte: '+esc1(storageError)+'</span>';return}
  builderName='';builderLegs=emptyBuilderLegs();renderBuilder(true);const m=document.getElementById('p1-builder-message');if(m)m.textContent='Systemet är sparat lokalt på den här enheten.'
}
function renderSystems(){
 currentRoute='systems';spelView='systems';setNav1('spel');
  const all=[...localData.systems,...(demoEnabled&&demoVisible?demoSystems:[])];const visible=all.filter(s=>groupFilter==='all'||(groupFilter==='settled'?isSettledResult(s):!isSettledResult(s)));
 const summary=summarizeSystems(all);
 appEl.innerHTML=pageHead('Mina system','Dina registrerade system och historik')+spelSwitcher('systems')+'<div id="p1-storage-status"></div><div class="p1-finance">'+financeCard('INSATS',summary.stakeSek)+financeCard('UTDELNING',summary.payoutSek)+financeCard('RESULTAT',summary.netSek,true)+'</div><div class="p1-section"><div class="p1-section-title"><h2>Registrerade omgångar</h2><span>'+(demoVisible?'<span class="p1-chip demo">Syntetiska exempel visas</span>':'')+'</span></div><div class="p1-filterbar">'+[['all','Alla'],['settled','Avgjorda'],['pending','Ej avgjorda']].map(([id,label])=>'<button class="p1-filter '+(groupFilter===id?'active':'')+'" data-p1-group-filter="'+id+'">'+label+'</button>').join('')+(demoEnabled?'<button class="p1-filter" data-p1-action="toggle-demo-systems">'+(demoVisible?'Dölj exempeldata':'Visa syntetiska exempel')+'</button>':'')+'</div><div id="p1-round-groups">'+renderRoundGroups(visible)+'</div></div><div class="p1-section"><div class="p1-section-title"><h2>Min resultatstatistik</h2><span>Underlag: '+summary.settledCount+' avgjorda system</span></div>'+performanceMarkup(all,summary)+'</div>';
 renderStorageNotice();
 appEl.querySelectorAll('[data-p1-group-filter]').forEach(b=>b.onclick=()=>{groupFilter=b.dataset.p1GroupFilter;renderSystems()});
 appEl.querySelectorAll('[data-p1-round-toggle]').forEach(b=>b.onclick=()=>{const id=b.dataset.p1RoundToggle;const group=document.querySelector('[data-p1-round-systems="'+CSS.escape(id)+'"]');if(group)group.hidden=!group.hidden});
 appEl.querySelectorAll('[data-p1-system-toggle]').forEach(b=>b.onclick=()=>{const id=b.dataset.p1SystemToggle;const detail=document.querySelector('[data-p1-system-detail="'+CSS.escape(id)+'"]');if(detail)detail.hidden=!detail.hidden});
 appEl.querySelectorAll('[data-p1-delete-system]').forEach(b=>b.onclick=()=>confirmDelete('system',b.dataset.p1DeleteSystem));
}
function financeCard(label,value,net=false){const tone=net?(value>0?'p1-positive':value<0?'p1-negative':'p1-neutral'):'p1-neutral';return'<div class="p1-card p1-finance-card"><small>'+label+'</small><strong class="'+tone+'">'+(value==null?'–':money1(value))+'</strong></div>'}
function renderRoundGroups(systems){
 if(!systems.length)return'<div class="p1-card p1-empty"><strong>Inga registrerade system</strong>Spara ett manuellt system för att visa det här.</div>';
 const groups=new Map();systems.forEach(system=>{const key=String(system.roundId);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(system)});
  return'<div class="p1-rounds">'+[...groups.entries()].map(([id,items])=>{const first=items[0],settled=items.filter(isSettledResult),stake=items.reduce((s,x)=>s+Number(x.stakeSek||0),0),payout=settled.reduce((s,x)=>s+Number(x.payoutSek),0),net=settled.length?payout-settled.reduce((s,x)=>s+Number(x.stakeSek),0):null;return'<section class="p1-card p1-saved-round"><button type="button" class="p1-saved-round-head" data-p1-round-toggle="'+esc1(id)+'"><span><span class="p1-saved-round-title"><span class="p1-game '+gameClass1(first.gameType)+'">'+esc1(first.gameType)+'</span>'+esc1(first.trackNames||'Bana saknas')+' '+sourceTag(first.source==='synthetic'?'synthetic':'')+'</span><span class="p1-saved-round-meta">'+esc1(date1(first.roundDate))+' · '+items.length+' system · Insatser '+money1(stake)+'</span></span><span class="p1-saved-round-result '+(net==null?'p1-neutral':net>0?'p1-positive':net<0?'p1-negative':'p1-neutral')+'">'+(settled.length?money1(net)+' netto':'Inväntar resultat')+'</span></button><div class="p1-systems" data-p1-round-systems="'+esc1(id)+'" hidden>'+items.map(systemCard).join('')+'</div></section>'}).join('')+'</div>'
}
function manualReviewText(reason){return({selected_scratch_requires_verified_reserve:'Strykning eller reserv måste kontrolleras',ambiguous_winner:'Flera möjliga vinnare måste kontrolleras',unverified_winner_number:'Vinnarnummer behöver verifieras',verified_payouts_missing:'Verifierade utdelningsuppgifter saknas',verified_payout_tier_missing:'En utdelningsnivå saknas',invalid_stored_system:'Systemuppgifterna behöver kontrolleras',invalid_system_or_winners:'Vinnare eller systemuppgifter behöver kontrolleras',payout_out_of_range:'Utdelningsbelopp behöver kontrolleras'})[reason]||'Resultatet behöver kontrolleras'}
function systemCard(s){
  const synthetic=s.source==='synthetic',settled=isSettledResult(s),needsReview=s.settlementState==='manual_review',stateLabel=settled?'Avgjort':needsReview?'Kontroll krävs':'Väntar';
  return'<article class="p1-system"><button type="button" class="p1-system-head" data-p1-system-toggle="'+esc1(s.id)+'"><span><strong>'+esc1(s.systemName||s.name||'Manuellt system')+'</strong><span class="p1-chip '+(synthetic?'demo':'')+'">'+(synthetic?'Syntetiskt exempel':stateLabel)+'</span><div class="p1-small">'+num1(s.rowCount)+' rader · Insats '+money1(s.stakeSek)+' · '+(settled?'Utdelning '+money1(s.payoutSek):needsReview?manualReviewText(s.reviewReason):'Ej avgjort')+'</div></span><span>Visa detaljer</span></button><div class="p1-system-detail" data-p1-system-detail="'+esc1(s.id)+'" hidden>'+systemDetail(s)+'<div class="p1-row" style="margin-top:8px">'+(synthetic?'':button('Radera system','delete-system','danger').replace('data-p1-action="delete-system"','data-p1-delete-system="'+esc1(s.id)+'"'))+'</div></div></article>'
}
function systemDetail(s){
 const winners=Array.isArray(s.winnerNumbers)?s.winnerNumbers:null,legs=s.legs||[];
  const settled=isSettledResult(s),net=settled?resultNet(s.payoutSek,s.stakeSek):null,needsReview=s.settlementState==='manual_review';
  return(needsReview?'<div class="p1-notice">Kontroll krävs: '+esc1(manualReviewText(s.reviewReason))+'</div>':'')+'<div class="p1-detail-figures"><div class="p1-detail-figure"><small>Antal rader</small><strong>'+num1(s.rowCount)+'</strong></div><div class="p1-detail-figure"><small>Insats</small><strong>'+money1(s.stakeSek)+'</strong></div><div class="p1-detail-figure"><small>Utdelning</small><strong>'+(settled?money1(s.payoutSek):'Inväntar')+'</strong></div><div class="p1-detail-figure"><small>Netto</small><strong class="'+(net==null?'p1-neutral':net>0?'p1-positive':net<0?'p1-negative':'p1-neutral')+'">'+(net==null?'Inväntar':money1(net))+'</strong></div></div><div class="p1-small" style="margin:0 0 7px">Rätt avdelningar: '+(s.correctLegs==null?'–':s.correctLegs+'/'+legCount1(s.gameType))+' · Beräknat från officiella resultat och den registrerade kupongen, inte bekräftelse på inlämnat spel.</div><div class="p1-result-legs">'+Array.from({length:legCount1(s.gameType)},(_,i)=>{const selected=legs[i]||[],winner=winners?.[i]??null,result=selectionResult(selected,winner);return'<div class="p1-result-leg '+(result==='covered'?'p1-result-winner':result==='missed'?'p1-result-missed':'p1-result-pending')+'"><strong>'+(s.gameType||'–')+'-'+(i+1)+' · '+(result==='pending'?'Ej avgjord':result==='covered'?'Vinnare täckt':'Vinnare missad')+'</strong><div class="p1-picks">Val: '+(selected.length?selected.map(n=>'<span class="'+(winner!=null&&Number(n)===Number(winner)?'p1-result-win':'')+'">'+esc1(n)+'</span>').join(', '):'–')+'</div><div class="p1-small">Vinnare: '+esc1(winner??'–')+'</div></div>'}).join('')+'</div>'
}
function performanceMarkup(systems,summary){
  const settled=systems.filter(isSettledResult),spikes=settled.flatMap(s=>(s.legs||[]).filter(leg=>leg.length===1).map((leg,index)=>({system:s,leg})));
 const spikeHits=spikes.filter(x=>Array.isArray(x.system.winnerNumbers)&&x.leg.includes(x.system.winnerNumbers[(x.system.legs||[]).indexOf(x.leg)])).length;
 const best=settled.reduce((max,s)=>Math.max(max,Number(s.payoutSek||0)),0);
 return'<div class="p1-performance"><div class="p1-card"><small>Registrerade system</small><strong>'+summary.registeredCount+'</strong><div class="p1-small">'+settled.length+' avgjorda · '+summary.pendingCount+' väntar</div></div><div class="p1-card"><small>Spikträffar</small><strong>'+(spikes.length?pct1(spikeHits/spikes.length):'–')+'</strong><div class="p1-small">'+spikeHits+' av '+spikes.length+' spikar · avgjorda system</div></div><div class="p1-card"><small>Bästa utdelning</small><strong>'+money1(best)+'</strong><div class="p1-small">Ur '+settled.length+' avgjorda system</div></div></div>'
}
function confirmDelete(kind,id){deleteTarget={kind,id};const label=kind==='note'?'anteckningen':'systemet';document.body.insertAdjacentHTML('beforeend','<div class="p1-modal-backdrop" data-p1-modal><section class="p1-modal" role="dialog" aria-modal="true" aria-labelledby="p1-confirm-title"><h2 id="p1-confirm-title">Radera '+label+'?</h2><p>Åtgärden kan inte ångras. Raderingen synkroniseras även till dina andra enheter.</p><div class="p1-modal-actions">'+button('Avbryt','cancel-delete')+button('Radera','confirm-delete','danger')+'</div></section></div>');document.querySelector('[data-p1-modal]').onclick=event=>{if(event.target.matches('[data-p1-modal]'))closeConfirm()}}
function closeConfirm(){document.querySelector('[data-p1-modal]')?.remove();deleteTarget=null}
function renderNotesHost(host){if(!host)return;let starts=[];try{starts=JSON.parse(decodeURIComponent(host.dataset.p1Starts||'%5B%5D'))}catch{}host.outerHTML=notePanelMarkup(host.dataset.horseId,starts);const next=document.querySelector('.p1-notes[data-horse-id="'+CSS.escape(host.dataset.horseId)+'"]');bindNotePanel(next)}
function bindNotePanel(){}
function noteDraftFor(host){let starts=[];try{starts=JSON.parse(decodeURIComponent(host.dataset.p1Starts||'%5B%5D'))}catch{}return starts}
function handleAction(action,element){
  if(action==='back-upcoming'){activeRound=null;roundToken++;renderUpcoming()}
 else if(action==='export-round')confirmRoundExport(element)
 else if(action==='clear-round-draft'&&activeRound){const d=roundDraft(activeRound);d.legs=Array.from({length:legCount1(activeRound.gameType)},()=>[]);d.name='';d.message='';document.querySelectorAll('.p1-horse-selected').forEach(el=>{el.classList.remove('p1-horse-selected');const btn=el.querySelector('[data-p1-horse-select]');if(btn)btn.setAttribute('aria-pressed','false')});refreshRoundCouponUi(activeRound)}
 else if(action==='save-round-draft'){saveRoundDraftSystem()}
 else if(action==='open-systems'){activeRound=null;roundToken++;renderSystems()}
 else if(action==='retry-upcoming')renderUpcoming()
 else if(action==='retry-leg')renderRound()
 else if(action==='toggle-upcoming-demo'&&demoEnabled){saveDemoVisibility(!demoVisible);renderUpcoming()}
  else if(action==='open-builder'){currentRoute='systems';state.settingsOpen=false;state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.page='games';renderBuilder()}
 else if(action==='toggle-builder-demo'&&demoEnabled){builderDemo=!builderDemo;builderRoundId='';renderBuilder(true)}
 else if(action==='retry-builder'){delete builderRoundsCache[builderType];renderBuilder()}
 else if(action==='retry-settings')renderSettings()
 else if(action==='clear-builder'){builderLegs=emptyBuilderLegs();renderBuilder(true)}
 else if(action==='save-system')addLocalSystem()
 else if(action==='toggle-demo-systems'&&demoEnabled){saveDemoVisibility(!demoVisible);renderSystems()}
 else if(action==='new-note'){const host=element.closest('.p1-notes');activeNoteDraft={horseId:host.dataset.horseId,noteId:null,text:'',raceEntryId:'',context:null};renderNotesHost(host)}
 else if(action==='cancel-note'){activeNoteDraft=null;const host=element.closest('.p1-notes');renderNotesHost(host)}
 else if(action==='save-note')saveNote(element)
 else if(action==='edit-note'){const host=element.closest('.p1-notes'),id=element.dataset.noteId,note=localData.notes.find(n=>n.id===id);if(!note)return;const starts=noteDraftFor(host),context=starts.find(x=>String(normalizeStart(x).raceEntryId||'')===String(note.raceEntryId||''))||null;activeNoteDraft={horseId:String(note.horseId),noteId:id,text:note.text,raceEntryId:note.raceEntryId||'',context};renderNotesHost(host)}
 else if(action==='delete-note')confirmDelete('note',element.dataset.noteId)
 else if(action==='cancel-delete')closeConfirm()
 else if(action==='confirm-delete')executeDelete()
 else if(action==='statistics-retry')renderStatistics()
 else if(action==='more-statistics')renderStatistics()
}
function saveNote(button){
 const editor=button.closest('.p1-note-card,.p1-notes')?.querySelector('[data-note-editor]')||document.querySelector('[data-note-editor]');
 if(!editor||!activeNoteDraft)return;
 const horseId=editor.dataset.noteEditor,textarea=editor.querySelector('[data-p1-note-text]'),select=editor.querySelector('[data-p1-note-race]'),host=editor.closest('.p1-notes');
 const starts=noteDraftFor(host);const selected=starts.find(x=>String(normalizeStart(x).raceEntryId)===String(select?.value));
 const draft={...activeNoteDraft,text:textarea?.value||'',raceEntryId:select?.value||'',context:selected||null};
 if(!draft.text.trim()){textarea?.focus();editor.querySelector('.p1-note-preview').insertAdjacentHTML('beforeend','<div class="p1-result-dq">Skriv en anteckning innan du sparar.</div>');return}
 let next;
 if(draft.noteId){next={...localData,notes:localData.notes.map(n=>{if(n.id!==draft.noteId)return n;const{context:_context,...storedNote}=n;return{...storedNote,text:draft.text.trim(),raceEntryId:draft.raceEntryId||null,updatedAt:new Date().toISOString()}})}}
 else{const id='note-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2));const now=new Date().toISOString();next={...localData,notes:[{id,horseId,raceEntryId:draft.raceEntryId||null,text:draft.text.trim(),createdAt:now,updatedAt:now},...localData.notes]}}
 if(!persist(next)){editor.insertAdjacentHTML('beforeend','<div class="p1-result-dq">'+esc1(storageError)+'</div>');return}
 activeNoteDraft=null;renderNotesHost(host)
}
function executeDelete(){
 if(!deleteTarget)return;const {kind,id}=deleteTarget;
 const tombstone={kind,id,deletedAt:new Date().toISOString()};
 const tombstones=[...(localData.tombstones||[]).filter(x=>x.kind!==kind||x.id!==id),tombstone];
 const next=kind==='note'?{...localData,tombstones,notes:localData.notes.filter(x=>x.id!==id)}:{...localData,tombstones,systems:localData.systems.filter(x=>x.id!==id)};
 if(!persist(next)){closeConfirm();const host=document.querySelector('.p1-notes')||appEl;host.insertAdjacentHTML('afterbegin','<div class="p1-notice p1-error" role="alert">Ändringen kunde inte sparas lokalt: '+esc1(storageError)+'</div>');return}
 closeConfirm();if(kind==='system')renderSystems();else{activeNoteDraft=null;document.querySelectorAll('.p1-notes').forEach(host=>{if(host.querySelector('[data-note-id="'+CSS.escape(id)+'"]'))renderNotesHost(host)})}
}
document.addEventListener('click',event=>{const spelControl=event.target.closest('[data-p1-spel-view]');if(spelControl){event.preventDefault();spelView=spelControl.dataset.p1SpelView;if(spelView==='systems')renderSystems();else if(spelView==='builder')renderBuilder();else renderUpcoming();return}
 const action=event.target.closest('[data-p1-action]');if(action){event.preventDefault();handleAction(action.dataset.p1Action,action);return}
 const nav=event.target.closest('[data-p1-nav]');if(nav){event.preventDefault();showPage(nav.dataset.p1Nav==='trend'?'trend':nav.dataset.p1Nav==='statistics'?'statistics':'spel');return}
 const number=event.target.closest('[data-p1-number]');if(number)return;
},true);
document.addEventListener('change',event=>{
 const select=event.target.closest('[data-p1-note-race]');if(!select)return;
 const host=select.closest('.p1-notes'),starts=noteDraftFor(host),selected=starts.find(x=>String(normalizeStart(x).raceEntryId)===String(select.value));
 if(activeNoteDraft){activeNoteDraft.raceEntryId=select.value;activeNoteDraft.context=selected||null}
 const preview=host.querySelector('[data-p1-note-preview]');if(preview)preview.innerHTML=selected?'<div class="p1-preview">'+esc1(noteContextLabel(selected))+' · '+esc1(noteFacts(selected))+'</div>':'<div class="p1-small">Ingen historisk start vald.</div>';
});
document.addEventListener('click',event=>{if(event.target.closest('[data-p1-note-text]'))return},true);
const originalSearchResults=document.getElementById('searchResults');
let searchSequence=0,searchTimer=null;
if(typeof searchInput!=='undefined'&&searchInput){
 searchInput.addEventListener('input',event=>{
  event.stopImmediatePropagation();clearTimeout(searchTimer);const query=searchInput.value.trim(),sequence=++searchSequence;
  if(query.length<2){searchResults.classList.remove('open');return}
  searchTimer=setTimeout(async()=>{
   try{
    const [entities,trackResult]=await Promise.all([phase1Api.search(query),phase1Api.searchTracks(query).catch(()=>({items:[]}))]);
    if(sequence!==searchSequence||searchInput.value.trim()!==query)return;
    const tracks=(trackResult.items||[]).map(item=>({type:'track',id:item.id,name:item.name}));
    const items=[...(entities||[]),...tracks].slice(0,20);
    const labels={horse:'Häst',driver:'Kusk',trainer:'Tränare',track:'Bana'};
    searchResults.innerHTML=items.length?items.map(item=>'<button type="button" class="search-item" data-type="'+esc1(item.type)+'" data-id="'+esc1(item.id)+'"><span>'+esc1(item.name)+'</span><span class="search-type">'+labels[item.type]+'</span></button>').join(''):'<div class="empty">Inga träffar</div>';
    searchResults.classList.add('open');
   }catch(error){if(sequence===searchSequence){searchResults.innerHTML='<div class="p1-notice p1-error">Sökningen misslyckades: '+esc1(error.message)+'</div>';searchResults.classList.add('open')}}
  },180)
 },true);
}
if(originalSearchResults){new MutationObserver(()=>{originalSearchResults.querySelectorAll('.search-item').forEach(item=>{const label=item.querySelector('.search-type');if(item.dataset.type==='track'&&label&&label.textContent!=='Bana')label.textContent='Bana'})}).observe(originalSearchResults,{childList:true,subtree:true})}
document.addEventListener('click',event=>{
 const result=event.target.closest('.search-item[data-id]');if(!result)return;
 const type=result.dataset.type,id=result.dataset.id;
 event.preventDefault();event.stopImmediatePropagation();originalSearchResults?.classList.remove('open');const input=document.getElementById('globalSearch');if(input)input.value='';
  if(type==='track'){currentRoute='statistics';setNav1('statistics');if(typeof openTrackDetail==='function')openTrackDetail(id);return}
 const page={horse:'horses',driver:'drivers',trainer:'trainers'}[type];
  if(page&&typeof openDetail==='function'){currentRoute='statistics';state.statisticsPage=page;setNav1('statistics');openDetail(page,id)}
},true);
installProfileNotes();installNav();
renderStorageNotice();
state.settingsOpen=false;state.page='start';document.getElementById('settingsButton')?.classList.remove('active');
window.__kentauraiPhase1Api=phase1Api;
window.__kentauraiPhase1.calculateSystem=calculateSystem;
window.__kentauraiPhase1.resultNet=resultNet;
window.__kentauraiPhase1.summarizeSystems=summarizeSystems;
window.__kentauraiPhase1.selectionResult=selectionResult;
window.__kentauraiPhase1.resultFormSegments=resultFormSegments;
window.__kentauraiPhase1.renderUpcoming=renderUpcoming;
window.__kentauraiPhase1.renderSystems=renderSystems;
window.__kentauraiPhase1.renderBuilder=renderBuilder;
currentRoute='trend';setNav1('trend');renderStart();
initializePersonalSync();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)initializePersonalSync(true)});
})();
</script>`;
}

export function enhancePhase1Html(html, { asOfDate, allowDemo = false } = {}) {
  if (typeof html !== 'string' || html.includes('kentaurai-phase1-script')) return html;
  let enhanced = html.replace('</head>', `${phase1Css}</head>`);
  const compatibility = '<script id="kentaurai-phase1-esbuild-compat">function __name(target){return target}</script>';
  const firstScript = enhanced.search(/<script(?:\s|>)/i);
  if (firstScript >= 0) enhanced = enhanced.slice(0, firstScript) + compatibility + enhanced.slice(firstScript);
  else enhanced = enhanced.replace('</body>', compatibility + '</body>');
  const date = asOfDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Stockholm' }).format(new Date());
  return enhanced.replace('</body>', `${phase1ClientScript(date, allowDemo)}</body>`);
}
