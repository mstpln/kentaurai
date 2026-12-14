// Real browser layout check of the actual generated card renderer + styles.
// Uses only synthetic values and the Chrome installed on the CI runner.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { enhancePhase1Html } from '../src/phase1-ui.js';
import { phase1Css } from '../src/phase1-style.js';
import { travdataThemeCss } from '../src/travdata-theme.js';
import { formatSwedishNumber,formatSwedishMoney,displayStartResult,resultFormSegments } from '../src/phase1-model.js';

const generated=enhancePhase1Html('<html><head></head><body></body></html>',{asOfDate:'2099-12-19'});
const helpers=generated.match(/const esc1=[\s\S]*?(?=const storedRead=)/)?.[0];
const renderer=generated.match(/function shoeMark[\s\S]*?(?=async function toggleHorse\()/)?.[0];
assert.ok(helpers&&renderer);
const context={formatSwedishNumber,formatSwedishMoney,displayStartResult,resultFormSegments,
  expandedHorses:new Set(),formScores:new Map([['e',87]]),localData:{notes:[]}};
vm.runInNewContext(helpers+renderer+';globalThis.render=horseCard;',context);
const horse={raceEntryId:'e',horseId:'h',startNumber:15,horseName:'SyntheticVeryLongHorseNameForLayout',sex:'mare',age:12,
  driverName:'Synthetic Driver With A Very Long Name',trainerName:'Synthetic Trainer',lane:15,handicapM:120,
  careerEarningsSek:12345678,careerWinRate:.375,betPercent:32.15,
  medianFirstPrizeSek:75000,firstPrizeCoverage:{knownStarts:12,careerStarts:45,complete:false},
  medianEarningsPerStartSek:12345,earningsCoverage:{knownStarts:10,careerStarts:45,complete:false},
  careerMoneySourceConflict:true,yearStats:{prevYear:{year:2098,starts:123,wins:23,seconds:20,thirds:19,partial:true},
    currentYear:{year:2099,starts:10,wins:3,seconds:2,thirds:null}},
  annualSourceConflicts:{prevYear:{official:{year:2098,starts:121,wins:22,seconds:19,thirds:18}}},
  equipment:{barefootFront:true,barefootRear:false,sulkyType:'american',change:{shoesFrontChanged:true}},
  recentStarts:[{placing:12,gallop:1},{placing:12,gallop:1},{gallop:1,disqualified:1},{placing:12,gallop:1},{placing:12,gallop:1}],
  fastestFirst200:{value:'1.07,6 min/km'},fastestLast400:{value:'1.06,5'},
  matchingRecord:{value:'1.11,4',raceEntryId:'verified-record-entry',placing:0,trackName:'Synthetic Park',year:2099},
  matchingWinRecord:{value:'1.12,1',raceEntryId:'verified-win-entry',placing:1,trackName:'Synthetic Park',year:2099}};
const card=context.render(horse,{id:'synthetic',gameType:'V75',roundDate:'2099-12-19'},{startMethod:'volt'},false);
const declared=context.render({...horse,horseId:null,horseName:'Declared <mare>',driverName:'Declared Driver'},
  {id:'synthetic',gameType:'V86',roundDate:'2099-12-19'},{startMethod:'auto'},false);
assert.match(declared,/Declared &lt;mare&gt;/);
assert.match(declared.replace(/<[^>]+>/g,''),/Kusk: Declared Driver/);
assert.match(declared,/Häst-ID saknas/);
assert.doesNotMatch(declared,/data-p1-horse-open|data-p1-note-indicator|data-p1-form-sequence/);
assert.match(card,/data-p1-horse-open/);
assert.match(card.replace(/<[^>]+>/g,''),/Förstapris median: [^\n]+\(12 av 45 lopp\)/);
assert.match(card.replace(/<[^>]+>/g,''),/Intjänat median: [^\n]+\(10 av 45 lopp\)/);
assert.doesNotMatch(card,/Förstapris snitt|Intjänat snitt/);
assert.match(card,/p1-record-place p1-result-dq">0<\/span> - Synthetic Park 2099/);
assert.match(card,/p1-record-place p1-result-win">1<\/span> - Synthetic Park 2099/);
assert.equal((card.match(/p1-horse-separator/g)||[]).length,1,'one horizontal rule before the 5-column statistics row');
const frame='<!doctype html><html><head><meta charset="utf-8">'+phase1Css+travdataThemeCss+
  '<style>html,body{margin:0}body{padding:8px;box-sizing:border-box}</style></head><body><main>'+card+'</main></body></html>';
const widths=[320,360,375,390,768,1280];
const browserCode=String.raw`
(async()=>{
  const results=[];
  function rgb(value){return (value.match(/[\d.]+/g)||[]).slice(0,3).map(Number);}
  function luminance(channels){
    const c=channels.map(v=>{const x=v/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});
    return .2126*c[0]+.7152*c[1]+.0722*c[2];
  }
  function ratio(a,b){const x=luminance(rgb(a)),y=luminance(rgb(b));return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  for(const width of WIDTHS){
    const iframe=document.createElement('iframe');
    iframe.style.cssText='display:block;border:0;width:'+width+'px;height:1200px';
    const loaded=new Promise(resolve=>iframe.onload=resolve);
    iframe.srcdoc=FRAME;
    document.body.append(iframe);
    await loaded;
    const d=iframe.contentDocument,w=iframe.contentWindow;
    const horse=d.querySelector('.p1-horse'),form=d.querySelector('.p1-horse-metric-sub');
    const info=[...d.querySelectorAll('.p1-horse-info')],warning=d.querySelector('.p1-horse-years .p1-money-conflict');
    const button=d.querySelector('.p1-expand-btn'),record=d.querySelector('.p1-record-context');
    const separatorNodes=d.querySelectorAll('.p1-horse-separator');
    const bounds=horse.getBoundingClientRect(),formBounds=form.getBoundingClientRect();
    const fits=element=>element.scrollWidth<=element.clientWidth+1;
    const textFits=[...form.querySelectorAll('span')].every(element=>{
      const r=element.getBoundingClientRect();return r.left>=formBounds.left-1&&r.right<=formBounds.right+1&&r.bottom<=formBounds.bottom+1;
    });
    const warningBounds=warning.getBoundingClientRect();
    const recordBounds=record?.getBoundingClientRect();
    const monetaryText=info.map(x=>x.textContent).join(' ');
    const mediansFit=monetaryText.includes('Förstapris median:')&&monetaryText.includes('Intjänat median:')
      &&monetaryText.includes('12 av 45 lopp')&&monetaryText.includes('10 av 45 lopp');
    const recordFits=!!record&&fits(record)&&recordBounds.left>=bounds.left-1&&recordBounds.right<=bounds.right+1
      &&record.textContent.trim()==='0 - Synthetic Park 2099'
      &&record.querySelector('.p1-result-dq')?.textContent==='0';
    const background=w.getComputedStyle(horse).backgroundColor;
    const contrast=ratio(w.getComputedStyle(info[0]).color,background);
    results.push({width,viewport:w.innerWidth,formFits:fits(form)&&textFits&&form.textContent==='12G-12G-GD-12G-12G',
      cardFits:fits(horse)&&bounds.right<=width+1&&info.every(fits),
      warningFits:fits(warning)&&warningBounds.right<=bounds.right+1,
      mediansFit,recordFits,dividersCorrect:separatorNodes.length===1&&d.querySelectorAll('.p1-horse-stats .p1-horse-metric').length===5,
      contrast:Math.round(contrast*100)/100,warningContrast:Math.round(ratio(w.getComputedStyle(warning).color,background)*100)/100,
      accessible:button.getAttribute('aria-expanded')==='false'&&button.getAttribute('aria-label')==='Visa häststatistik'});
    iframe.remove();
  }
  document.getElementById('qa').textContent=JSON.stringify(results);
})().catch(()=>{document.getElementById('qa').textContent='error'});
`.replace('WIDTHS',JSON.stringify(widths)).replace('FRAME',JSON.stringify(frame).replace(/</g,'\\u003c'));
const page='<!doctype html><html><head><meta charset="utf-8"></head><body><pre id="qa">pending</pre><script>'+browserCode+'</script></body></html>';
const temp=mkdtempSync(join(tmpdir(),'kentaurai-card-layout-'));
try{
  const path=join(temp,'test.html');writeFileSync(path,page);
  const executable=process.env.CHROME_BIN||'google-chrome';
  const run=spawnSync(executable,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--no-first-run',
    '--disable-background-networking','--user-data-dir='+join(temp,'profile'),'--window-size=1440,1200',
    '--virtual-time-budget=10000','--dump-dom',pathToFileURL(path).href],{encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
  if(run.error)throw run.error;
  assert.equal(run.status,0,'Chrome layout check failed to execute');
  const output=run.stdout.match(/<pre id="qa">([^<]+)<\/pre>/)?.[1];
  assert.ok(output&&output.startsWith('['),'Chrome did not complete all layout measurements');
  const results=JSON.parse(output);
  assert.deepEqual(results.map(r=>r.width),widths);
  for(const result of results){
    console.log(JSON.stringify(result));
    assert.equal(result.viewport,result.width,'incorrect viewport width');
    assert.ok(result.formFits&&result.cardFits&&result.warningFits&&result.accessible
      &&result.mediansFit&&result.recordFits&&result.dividersCorrect,
      'card, median labels, record placement, both dividers, warning and expansion must fit at '+result.width+'px');
    assert.ok(result.contrast>=4.5&&result.warningContrast>=4.5,'text contrast must be at least 4.5:1');
  }
}finally{rmSync(temp,{recursive:true,force:true});}
