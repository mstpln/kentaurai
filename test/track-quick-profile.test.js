import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';
import { renderAppPage } from '../src/app-page-aligned.js';

const source=readFileSync(new URL('../src/app-page-aligned.js',import.meta.url),'utf8');

test('track cards have readable light theme with no obsolete black headers',()=>{
  const html=renderAppPage();
  assert.match(html,/\.track-fact-block h3,\.track-analysis-card-head\{background:#EEF2FA!important/);
  assert.match(html,/color:#0A0047!important/);
  assert.match(html,/\.track-detail-icon\{background:#EEF2FA!important/);
  for(const script of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    if(script[1].trim())assert.doesNotThrow(()=>new Script(script[1]));
  }
});

test('visible track tabs omit slow trainer view and analysis does no live calculation',()=>{
  const html=renderAppPage();
  assert.match(source,/\['overview','Banprofil'\],\['analysis','Bananalys'\],\['lanes','Spårstatistik'\]/);
  assert.doesNotMatch(source,/\['home','Hemmatränare'\]/);
  assert.match(source,/state\.trackTab==='analysis'\)replaceTrackTabBody\(trackFixedAnalysis\(detail\)\)/);
  assert.match(source,/if\(state\.trackTab==='home'\)state\.trackTab='overview'/);
  assert.match(html,/Spelteknisk banprofil/);
});

test('static track summary separates verified measurements and dated external examples',()=>{
  const start=source.indexOf('const TRACK_EDITORIAL=');
  const end=source.indexOf('function trackAnalysisFiltersFor(detail)',start);
  assert.ok(start>0&&end>start);
  const context=createContext({esc:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')});
  new Script(source.slice(start,end)+'\nthis.build=trackFixedAnalysis;').runInContext(context);
  const detail={name:'Åby',profile:{homeStretchM:180,width2140M:22.3,openStretchLanes:2,angledMobileWing:false}};
  const html=context.build(detail);
  assert.match(html,/180 meter/);
  assert.match(html,/298 respektive 4 374 lopp/);
  assert.match(html,/ATG:s historiska urval/);
  assert.match(html,/Spårstatistik/);
  assert.match(html,/rel="noopener noreferrer"/);
  assert.doesNotMatch(html,/<script/);
  const empty=context.build({name:'Okänd bana',profile:{},profileFactsReady:false});
  assert.match(empty,/Verifierade banmått hämtas separat/);
  assert.doesNotMatch(empty,/17,0 %/);
  assert.match(context.build({name:'Bana <x>',profile:{}}),/inga påhittade spår- eller positionsfördelar/);
});
