// Real browser interaction test on generated production HTML; fully synthetic API.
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
  window.__qaErrors=[];window.__qaCalls=[];
  window.addEventListener('error',e=>{window.__qaErrors.push(String(e.message||'error').slice(0,350));});
  window.addEventListener('unhandledrejection',e=>{window.__qaErrors.push(String(e.reason?.stack||e.reason||'unhandled').slice(0,500));});
  window.fetch=async (input,options={})=>{
    const url=new URL(typeof input==='string'?input:input.url,location.href);
    const path=url.pathname;
    window.__qaCalls.push(path);
    let response={},code=200;
    if(path==='/app/api/tracks'){
      response={items:[{id:'synthetic-track-1',name:'Synthetic Track',city:'Synthetic City',countryCode:'SE',races:22}],total:1,limit:20,offset:0,hasMore:false};
    }else if(path==='/app/api/tracks/synthetic-track-1'){
      response={id:'synthetic-track-1',name:'Synthetic Track',city:'Synthetic City',countryCode:'SE',
        profile:{lapLengthM:1000,homeStretchM:200,surface:'sand',evidence:{}},profileFactsReady:false,
        coverageReady:false,coverage:{races:null,starts:null},distanceGroups:[]};
    }else if(path.endsWith('/profile-facts')){
      response={profile:{lapLengthM:1000,homeStretchM:200,width1640M:20,startNotes:'Synthetic track start notes',
        firstTurnDistances:[{raceDistanceM:2140,startMethod:'auto',distanceToFirstTurnM:360,evidenceType:'verified'},
          {raceDistanceM:1640,startMethod:'volt',distanceToFirstTurnM:230,evidenceType:'calculated'}],
        evidence:{hasVerified:true,latestVerifiedAt:'2026-09-10T09:00:00Z'}}};
    }else if(path.endsWith('/coverage')){
      response={coverage:{races:22,racesWithResults:20,starts:100,resultStarts:95,firstRaceDate:'2025-01-01',
        lastRaceDate:'2026-01-01',homeTrainers:null},distanceGroups:[{key:'2140',label:'2140 m',starts:100}]};
    }else if(path.endsWith('/lane-stats')){
      response={rows:[{lane:1,starts:50,resultStarts:49,wins:8,winRate:8/49,top3Rate:18/49,gallopRate:0}],
        totals:{starts:50,resultStarts:49},total:1,limit:20,offset:0};
    }else if(path.endsWith('/home-trainers')){
      response={items:[],total:0,limit:20,offset:0};
    }else if(path.endsWith('/analysis')){
      response={coverage:{eligible:{official_races:0},position_200m:{observations:0},
        trip_scenario:{observations:0},leader_500m_after_start:{observations:0}},
        start_position_200m:{sections:[]},trip_scenario_500m_remaining:{rows:[]},selected_sample:{races:0}};
    }else{response={items:[],total:0,limit:20,offset:0,rounds:[],games:[],summary:{}};}
    return new Response(JSON.stringify(response),{status:code,headers:{'content-type':'application/json'}});
  };
}
async function run(){
 const result={checks:[],errors:[],apiCalls:[]};
 const sleep=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
 const until=async(purpose,fn)=>{
   for(let i=0;i<60;i++){let x;try{x=fn()}catch{}if(x)return x;await sleep(100)}
   throw Error('missing_'+purpose);
 };
 try{
   await sleep(100);
   const main=await until('statistics_button',()=>document.querySelector('.nav-item[data-page="statistics"]'));
   main.click();result.checks.push('statistics_nav');
   const tracks=await until('tracks_category',()=>document.querySelector('[data-statistics-page="tracks"]'));
   tracks.click();result.checks.push('tracks_category');
   const track=await until('track_row',()=>document.querySelector('[data-track-id="synthetic-track-1"]'));
   result.checks.push('track_list');
   track.click();
   const heading=await until('detail_title',()=>[...document.querySelectorAll('.detail-name')].find(x=>x.textContent.includes('Synthetic Track')));
   result.checks.push('track_heading');
   const tabs=await until('detail_tabs',()=>document.querySelectorAll('[data-track-tab]').length===3);
   result.checks.push('track_tabs');
   await until('coverage_values',()=>document.querySelector('#trackTabBody')?.textContent.includes('Datatäckning')&&document.querySelector('#trackTabBody')?.textContent.includes('22'));
   result.checks.push('coverage_hydration');
   await until('geometry_values',()=>document.querySelector('#trackTabBody')?.textContent.includes('20'));
   result.checks.push('profile_facts_hydration');
   const profileHead=document.querySelector('.track-fact-block h3');
   if(profileHead){const style=getComputedStyle(profileHead);if(style.backgroundColor!=='rgb(238, 242, 250)'||style.color!=='rgb(10, 0, 71)')throw Error('track_header_contrast');}
   result.checks.push('light_track_headers');
   const note=document.querySelector('.track-description');
   const evidenceLabel=document.querySelector('.track-source-line b');
   const profileText=document.querySelector('#trackTabBody')?.textContent||'';
   if(!note||getComputedStyle(note).color!=='rgb(52, 57, 85)')throw Error('track_note_contrast');
   if(!evidenceLabel||getComputedStyle(evidenceLabel).color!=='rgb(52, 57, 85)')throw Error('track_evidence_contrast');
   if(profileText.includes('Verifierat')||document.querySelector('.track-status-mini'))throw Error('redundant_verified_badge');
   const calculatedNote=document.querySelector('.track-calculated-note');
   if(!calculatedNote||getComputedStyle(calculatedNote).color!=='rgb(84, 90, 117)')throw Error('calculated_note_contrast');
   result.checks.push('track_subtle_text_contrast');
   if(document.querySelector('[data-track-tab="home"]'))throw Error('obsolete_home_tab');
   const analysis=document.querySelector('[data-track-tab="analysis"]');analysis.click();
   await until('static_profile',()=>document.querySelector('#trackTabBody')?.textContent.includes('Spelteknisk bananalys'));
   if(window.__qaCalls.some(x=>x.endsWith('/analysis')))throw Error('live_analysis_request');
   result.checks.push('fast_editorial_analysis');
   const brief=document.querySelector('.track-brief');
   const briefHeader=document.querySelector('.track-brief-header h2');
   if(!brief||!briefHeader)throw Error('brief_missing');
   const panelStyle=getComputedStyle(brief),headerStyle=getComputedStyle(briefHeader);
   if(panelStyle.backgroundColor!=='rgb(255, 255, 255)'||headerStyle.color!=='rgb(10, 0, 71)')throw Error('brief_contrast');
   if(brief.scrollWidth>brief.clientWidth+2)throw Error('brief_horizontal_overflow');
   const factGrid=document.querySelector('.track-brief-facts');
   if(!factGrid||getComputedStyle(factGrid).display!=='grid')throw Error('fact_cards_not_grid');
   const factChip=factGrid.querySelector('span');
   if(!factChip||getComputedStyle(factChip).backgroundColor!=='rgb(255, 255, 255)')throw Error('fact_card_incorrect_surface');
   if(!brief.textContent.includes('Rikssnitt, 33 banor'))throw Error('missing_national_average');
   result.checks.push('brief_readability');
   const lane=document.querySelector('[data-track-tab="lanes"]');lane.click();
   await until('lanes',()=>document.querySelector('#trackTabBody')?.textContent.includes('Spårstatistik')||document.querySelector('.track-lane-table'));
   result.checks.push('lane_navigation');
   if(window.__qaCalls.some(x=>x.endsWith('/home-trainers')))throw Error('unnecessary_home_trainer_query');
 }catch(e){result.failure=String(e.message).slice(0,100);}
 result.apiCalls=window.__qaCalls.filter(x=>x.startsWith('/app/api/tracks')).map(x=>x.replace(/synthetic-track-1/g,'sample'));
 result.errors=window.__qaErrors.slice(0,10);
 result.view=(document.getElementById('app')?.textContent||'').trim().slice(0,350);
 result.passed=!result.failure && result.errors.length===0 &&
    ['track_heading','track_tabs','coverage_hydration','profile_facts_hydration'].every(x=>result.checks.includes(x));
 document.getElementById('qa-result').textContent=JSON.stringify(result);
}
const before='<script>('+mocks.toString()+')();</script>';
html=html.replace('</head>',before+'</head>');
html=html.replace('</body>','<pre id="qa-result">pending</pre><script>('+run.toString()+')();</script></body>');
const dir=mkdtempSync(join(tmpdir(),'kentaurai-track-navigation-'));
try{
 const path=join(dir,'index.html');writeFileSync(path,html);
 const browser=process.env.CHROME_BIN||'google-chrome';
 for(const width of [375,1280]){
  const r=spawnSync(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage',
    '--allow-file-access-from-files','--disable-background-networking','--no-first-run',
    '--user-data-dir='+join(dir,'chrome-'+width),'--window-size='+width+',900',
    '--virtual-time-budget=16000','--dump-dom',pathToFileURL(path).href],
    {encoding:'utf8',timeout:45000,maxBuffer:10000000});
  if(r.error)throw r.error;
  assert.equal(r.status,0,'Chrome failed to render app at '+width+'px');
  const match=r.stdout.match(/<pre id="qa-result">([^<]+)<\/pre>/);
  assert.ok(match,'browser test result missing at '+width+'px');
  const data=JSON.parse(match[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&'));
  console.log(JSON.stringify({width,...data}));
  assert.equal(data.passed,true,'actual browser navigation to track profile failed at '+width+'px');
 }
}finally{rmSync(dir,{recursive:true,force:true});}
