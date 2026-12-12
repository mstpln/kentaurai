import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';
import { renderAppPage } from '../src/app-page-aligned.js';

const source=readFileSync(new URL('../src/app-page-aligned.js',import.meta.url),'utf8');

test('track page paints even when optional coverage request never responds',async()=>{
  const a=source.indexOf('async function trackApiWithTimeout(path)');
  const b=source.indexOf('\nconst priorAlignedRenderStart=',a);
  assert.ok(a>=0&&b>a);
  const timers=[];
  let coverageReject,factsReject;
  const coveragePending=new Promise((_,reject)=>{coverageReject=reject});
  const factsPending=new Promise((_,reject)=>{factsReject=reject});
  const requests=[];
  const shell={
    id:'track-a',name:'Synthetic Track',city:'Teststad',countryCode:'SE',
    profile:{lapLengthM:1000,evidence:{}},profileFactsReady:false,coverageReady:false,
    coverage:{races:null,starts:null},distanceGroups:[]
  };
  const host={innerHTML:''};
  const state={detail:null,gameDetail:null,gameSystemId:null,trackDetail:null,page:'tracks',trackTab:'overview'};
  const app={innerHTML:''};
  const context=createContext({
    AbortController, state,app,
    setTimeout(cb){timers.push(cb);return timers.length},
    clearTimeout(){},
    async api(path){
      requests.push(path);
      if(path==='/tracks/track-a')return shell;
      if(path==='/tracks/track-a/coverage')return coveragePending;
      if(path==='/tracks/track-a/profile-facts')return factsPending;
      throw new Error('unexpected path '+path);
    },
    setNav(){},
    trackCountry:code=>code,
    TRACK_BACK_ICON:'',TRACK_ICON:'',
    esc:value=>String(value),
    document:{getElementById(id){if(id==='trackTabBody')return host;return {onclick:null}}},
    bindTrackTabs(){},patchTrackHistory(){},
    trackOverview:detail=>'<p>'+detail.name+' profile ready</p>',
    replaceTrackTabBody:html=>{host.innerHTML=html},
    trackAnalysisView(){},trackLaneView(){},trackHomeView(){}
  });
  new Script(source.slice(a,b)+'\nthis.open=renderTrackDetail;').runInContext(context);
  const painted=await Promise.race([
    context.open('track-a').then(()=>true),
    new Promise(resolve=>setTimeout(()=>resolve(false),250))
  ]);
  assert.equal(painted,true,'profile may not wait for coverage');
  assert.match(app.innerHTML,/Synthetic Track/);
  assert.match(host.innerHTML,/profile ready/);
  assert.deepEqual(requests,['/tracks/track-a','/tracks/track-a/profile-facts','/tracks/track-a/coverage']);
  factsReject(new Error('simulated geometry query failure'));
  coverageReject(new Error('simulated historical query failure'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(app.innerHTML,/Synthetic Track/,'coverage failure must not remove visible profile');
  assert.equal(shell.coverageError,true);
  assert.equal(shell.profileFactsError,true);
});

test('generated statistics app retains valid browser JavaScript after route separation',()=>{
  const html=renderAppPage();
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length>0);
  for(const script of scripts)if(script[1].trim())assert.doesNotThrow(()=>new Script(script[1]));
  assert.match(source,/async function loadTrackCoverage\(detail\)/);
  assert.match(source,/async function loadTrackProfileFacts\(detail\)/);
  assert.match(source,/renderTrackOverview\(detail\)/);
  assert.match(source,/Läser historisk datatäckning separat/);
});
