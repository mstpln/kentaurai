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
  assert.match(html,/\.track-brief-facts\{padding:10px 20px;display:grid/);
  assert.doesNotMatch(html,/\.track-brief-facts\{display:flex/);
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
  assert.match(html,/Spelteknisk bananalys/);
});

test('static track summary separates verified measurements and dated external examples',()=>{
  const start=source.indexOf('const TRACK_EDITORIAL=');
  const end=source.indexOf('function trackAnalysisFiltersFor(detail)',start);
  assert.ok(start>0&&end>start);
  const context=createContext({esc:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')});
  new Script(source.slice(start,end)+'\nthis.build=trackFixedAnalysis;this.keys=Object.keys(TRACK_EDITORIAL);').runInContext(context);
  assert.equal(context.keys.length,33,'all Swedish tracks have individual game-oriented descriptions');
  assert.match(context.build({name:'Sundbyholm',countryCode:'SE',profile:{homeStretchM:182}}),/Sundbyholm i Eskilstuna/);
  assert.match(context.build({name:'Åbytravet',countryCode:'SE',profile:{homeStretchM:180}}),/Två open stretch-spår/);
  assert.match(context.build({name:'Bergsåkers travbana',countryCode:'SE',profile:{homeStretchM:200}}),/Bergsåker har 200 meters upplopp/);
  const norway=context.build({name:'Bjerke',countryCode:'NO',profile:{homeStretchM:200}});
  assert.doesNotMatch(norway,/Rikssnitt, 33 banor/);
  assert.doesNotMatch(norway,/svenska banor/);
  assert.match(norway,/Upploppet mäter 200 meter/);
  assert.match(context.build({name:'Tingsryd',countryCode:'SE',profile:{homeStretchM:285}}),/98 m längre/);
  assert.match(context.build({name:'Visby',profile:{homeStretchM:156}}),/smal bana/);
  for(const [name,meters] of [['Hagmyren',170],['Umåker',190],['Örebro',178]]){
    const page=context.build({name,countryCode:'SE',profile:{homeStretchM:meters}});
    assert.match(page,new RegExp('(?:upplopp(?:et)?(?: mäter)? '+meters+' meter|'+meters+' meters upplopp)'));
  }
  for(const name of ['Romme','Rättvik']){
    const page=context.build({name,countryCode:'SE',profile:{homeStretchM:205}});
    assert.doesNotMatch(page,/och vinklad startbilsvinge|har vinklad startbilsvinge/);
  }
  assert.match(context.build({name:'Rättvik',profile:{homeStretchM:187}}),/vinklad startbilsvinge/);
  const detail={name:'Åby',profile:{homeStretchM:180,width2140M:22.3,openStretchLanes:2,angledMobileWing:false}};
  const html=context.build(detail);
  assert.match(html,/Banans upplopp/);
  assert.match(html,/180 m/);
  assert.match(html,/Rikssnitt, 33 banor/);
  assert.match(html,/187 m/);
  assert.match(html,/9,7 %/);
  assert.match(html,/ATG:s analys från mars 2025/);
  assert.match(html,/Banans karaktär/);
  assert.match(html,/rel="noopener noreferrer"/);
  assert.doesNotMatch(html,/<script/);
  const empty=context.build({name:'Okänd bana',profile:{},profileFactsReady:false});
  assert.match(empty,/Banans mått hämtas separat/);
  assert.doesNotMatch(empty,/9,7 %/);
  assert.match(context.build({name:'Bana <x>',profile:{}}),/Tillräckligt verifierade banmått saknas/);
});
