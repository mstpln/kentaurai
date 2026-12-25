import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { enhancePhase1Html } from '../src/phase1-ui.js';
import { enhanceSettingsDriftHtml } from '../src/settings-drift-ui.js';
import { enhanceTravdataHtml } from '../src/travdata-brand.js';
import { createPhase1DemoRounds, createPhase1DemoHistoricalRound, createPhase1DemoSystems } from '../src/phase1-fixtures.js';
import { calculateSystem, displayStartResult, resultFormSegments, resultNet, selectionResult, summarizeSystems } from '../src/phase1-model.js';
import { phase1Api, phase1ApiBrowserSource, completedPhase1Starts } from '../src/phase1-data.js';
import worker from '../src/worker-v079.js';

test('Phase 1 is an idempotent HTML enhancement with explicit browser aliases', () => {
  const base = '<html><head></head><body><script>const originalApp=1;</script></body></html>';
  const html = enhancePhase1Html(base, { asOfDate: '2028-01-02' });
  assert.equal(enhancePhase1Html(html), html);
  assert.ok(html.indexOf('function __name(target)') < html.indexOf('const originalApp'));
  assert.match(html, /const summarizeSystems=\(function/);
  assert.match(html, /const calculateSystem=\(function/);
  assert.doesNotMatch(html, /fonts\.googleapis|DM Sans|Space Grotesk|IBM Plex/);
  assert.doesNotMatch(html, /demo-v85-1970|demo-v86-1970/);
  for (const [, script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => new vm.Script(script));
  }
  assert.equal(html, enhancePhase1Html(base, { asOfDate: '2028-01-02' }));
  assert.notEqual(enhancePhase1Html(base, { asOfDate: '2028-01-02', allowDemo: true }), enhancePhase1Html(base, { asOfDate: '2028-01-09', allowDemo: true }));
});

test('bottom navigation preserves Trend, Statistik and Spel with settings outside it', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  assert.deepEqual([...html.matchAll(/data-p1-nav="([^"]+)"/g)].map(match => match[1]), ['trend', 'statistics', 'spel']);
  assert.doesNotMatch(html, /\.nav-icon\s*\{\s*display:none!important/);
  assert.match(html, /data-p1-spel-view/);
  assert.match(html, /settingsButton/);
});

test('Spel uses one three-part banner and removes redundant page copy and the oversized registration button', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  assert.match(html, /\[\['upcoming','Kommande'\],\['builder','Registrera system'\],\['systems','Mina system'\]\]/);
  assert.match(html, /spelSwitcher\('builder'\)/);
  assert.match(html, /else if\(spelView==='builder'\)renderBuilder\(\)/);
  assert.match(html, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\);height:40px;gap:0/);
  assert.doesNotMatch(html, /Egna anteckningar och system sparas|Startlistor utan val för egna system|V85 och V86 · verifierade startlistor/);
  assert.doesNotMatch(html, /button\('\+ Registrera system'/);
  assert.match(html, /Lokal lagring kunde inte användas/);
});

test('finance cards use short labels and no explanatory copy while retaining settled totals and net tone', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  assert.ok(html.includes("financeCard('INSATS',summary.stakeSek)+financeCard('UTDELNING',summary.payoutSek)+financeCard('RESULTAT',summary.netSek,true)"));
  const finance = html.match(/function financeCard[^\n]+/)[0];
  assert.doesNotMatch(finance, /p1-small|note/);
  assert.match(finance, /p1-positive.*p1-negative.*p1-neutral/);
  assert.match(html, /@media\(max-width:767px\)\{\s*\.p1-finance\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(html, /\.p1-finance-card:nth-child\(3\)\{grid-column:auto\}/);
});

test('active builder and saved historical details render the correct leg counts and prices', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2026-12-08' });
  assert.match(html, /const ACTIVE_GAME_TYPES=\["V75","V86","GS75"\]/);
  assert.match(html, /builderType='V75'/);
  assert.match(html, /V75, V86 och GS75/);
  assert.doesNotMatch(html, />V85<\/option>/);
  const builder = html.match(/function builderLegMarkup\(\)[^\n]+/)[0];
  const summary = html.match(/function builderSummary\(\)[^\n]+/)[0];
  const detail = html.match(/function systemDetail\(s\)\{[\s\S]*?\n\}/)[0];
  const context = {
    builderType:'V75', builderLegs:Array.from({length:7},()=>[1]), builderRound:{legs:[]},
    legCount1:type=>(type==='V75'||type==='GS75')?7:8, esc1:value=>String(value??''), method1:value=>value||'–',
    num1:value=>String(value), money1:value=>String(value), calculateSystem, selectionResult, resultNet,
    isSettledResult:()=>true, manualReviewText:()=>''
  };
  vm.createContext(context);
  vm.runInContext(builder+'\n'+summary+'\n'+detail,context);
  for (const [type,count,price] of [['V75',7,0.6],['V86',8,0.25],['GS75',7,1],['V85',8,0.5]]) {
    context.builderType=type;
    context.builderLegs=Array.from({length:count},()=>[1]);
    const markup=context.builderLegMarkup();
    assert.equal([...markup.matchAll(/data-p1-builder-leg=/g)].length,count);
    assert.equal([...markup.matchAll(/data-p1-number=/g)].length,count*15);
    assert.ok(context.builderSummary().includes('<small>Radpris</small><strong>'+price+'</strong>'));
    const saved=context.systemDetail({gameType:type,legs:context.builderLegs,winnerNumbers:Array(count).fill(1),correctLegs:count,payoutSek:100,stakeSek:price,rowCount:1});
    assert.ok(saved.includes('Rätt avdelningar: '+count+'/'+count));
    assert.equal([...saved.matchAll(/class="p1-result-leg /g)].length,count);
  }
});

test('relative demonstration rounds are reproducible, forthcoming, and internally coherent', () => {
  const date = '2028-01-02';
  const rounds = createPhase1DemoRounds(date);
  assert.deepEqual(rounds, createPhase1DemoRounds(date));
  assert.deepEqual(rounds.map(round => round.gameType), ['V75', 'V86', 'GS75']);
  let missingMeasurement = false;
  for (const round of rounds) {
    assert.ok(round.roundDate > date);
    assert.ok(new Date(round.roundDate) - new Date(date) <= 7 * 86400000);
    assert.equal(round.legs.length, (round.gameType === 'V75' || round.gameType === 'GS75') ? 7 : 8);
    for (const leg of round.legs) {
      for (const entry of leg.entries) {
        assert.deepEqual(entry.form, entry.history.slice(0, 5).map(row => row.placing));
        assert.ok(entry.history.every(row => row.date <= date));
        if (entry.first200 == null || entry.last400 == null) missingMeasurement = true;
      }
    }
  }
  assert.equal(missingMeasurement, true);
  const historical = createPhase1DemoHistoricalRound(date);
  assert.ok(historical.roundDate < date);
  assert.equal(historical.gameType, 'V85');
  assert.equal(historical.legs.length, 8);
  assert.ok(historical.roundDate < '2026-11-28');
  assert.ok(historical.legs.every(leg => leg.raceId.startsWith(historical.id)));
});

test('settled demo systems are historical, pending examples are forthcoming, and loss is explicit', () => {
  const date = '2028-01-02';
  const rounds = createPhase1DemoRounds(date);
  const systems = createPhase1DemoSystems(rounds, date);
  for (const system of systems) {
    assert.equal(system.source, 'synthetic');
    assert.ok(system.settlementState === 'settled' ? system.roundDate < date : system.roundDate > date);
  }
  assert.ok(systems.some(system => system.gameType === 'V85' && system.settlementState === 'settled'));
  assert.ok(systems.some(system => system.gameType === 'V75' && system.settlementState === 'settled'));
  assert.ok(systems.some(system => system.gameType === 'V86' && system.settlementState === 'settled'));
  assert.ok(systems.some(system => resultNet(system.payoutSek, system.stakeSek) === 0));
  assert.ok(summarizeSystems(systems).netSek < 0);
  assert.ok(systems.some(a => systems.some(b => a.id !== b.id && a.roundId === b.roundId)));
  const historical = createPhase1DemoHistoricalRound(date);
  assert.ok(systems.some(system => system.historical && system.roundId === historical.id));
  for (const system of systems) {
    assert.equal(system.legs.length, system.gameType === 'V75' ? 7 : 8);
    if (system.winnerNumbers) assert.equal(system.winnerNumbers.length, system.legs.length);
  }
});

test('result mapping uses explicit flags and never guesses unknown provider codes', () => {
  assert.equal(displayStartResult({ placing: 3, placing_text: '3', gallop: true }), '3G');
  assert.equal(displayStartResult({ placing: null, gallop: true, disqualified: true }), 'GD');
  assert.equal(displayStartResult({ placing_text: 'provider-code', gallop: null }), 'provider-code');
  assert.equal(displayStartResult({ disqualified: true, gallop: false }), 'D',
    'an explicit disqualification flag is enough for the short Swedish code');
  assert.equal(displayStartResult({ placing: '3G' }), '3G');
  assert.equal(displayStartResult({ placing: 1, gallop: null }), '1');
  assert.equal(displayStartResult({}), null);
});

test('both browser and module API adapters use authenticated same-origin GETs only', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const fetch = async (path, options) => {
    requests.push({ path, options });
    return { ok: true, status: 200, json: async () => ({ items: [] }) };
  };
  globalThis.fetch = fetch;
  try {
    const context = vm.createContext({ fetch });
    vm.runInContext(phase1ApiBrowserSource + ';globalThis.adapter=phase1Api;', context);
    for (const adapter of [phase1Api, context.adapter]) {
      await adapter.upcomingRounds('V86');
      await adapter.upcomingRound('round/id');
      await adapter.upcomingLeg('round', 8);
      await adapter.horseFacts('round', 1, 'entry');
      await adapter.horseForms('round', 1);
      await adapter.horseProfile('horse');
      await adapter.search('Demo');
      await adapter.searchTracks('Demo');
      await adapter.historicalRounds('V85');
      await adapter.settingsStatus();
    }
    assert.equal(requests.length, 22);
    for (const request of requests) {
      assert.ok(request.path.startsWith('/app/api/'));
      assert.ok(!request.options.method || request.options.method === 'GET');
      assert.equal(request.options.credentials, 'same-origin');
      assert.equal(request.options.body, undefined);
    }
    assert.ok(requests.some(request => request.path.includes('round%2Fid')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('compact history excludes upcoming/scratched/future starts rather than treating them as results', () => {
  const rows = [
    { race_date: '2028-01-04', race_status: 'completed', placing: 1 },
    { race_date: '2028-01-02', race_status: 'scheduled' },
    { race_date: '2028-01-01', race_status: 'completed', scratched: true },
    { race_date: '2027-12-31', race_status: 'completed', placing: 3, gallop: true },
    { race_date: '2027-12-30', race_status: 'completed', placing: null }
  ];
  assert.deepEqual(completedPhase1Starts(rows, '2028-01-02'), rows.slice(3));
});

test('Phase 1 does not expose private APIs without the existing session', async () => {
  for (const path of ['/app/api/games/upcoming', '/app/api/settings/status', '/app/api/search?q=Demo']) {
    const response = await worker.fetch(new Request('https://example.test' + path), { APP_PASSWORD: 'synthetic-only-test-password' }, {});
    assert.equal(response.status, 401, path);
  }
});

test('personal data sync uses a same-origin authenticated JSON POST and refreshes on resumed PWA', async () => {
  const originalFetch=globalThis.fetch,requests=[];
  globalThis.fetch=async(path,options)=>{
    requests.push({path,options});
    return {ok:true,status:200,json:async()=>({ok:true})};
  };
  try{
    const context=vm.createContext({fetch:globalThis.fetch});
    vm.runInContext(phase1ApiBrowserSource + ';globalThis.adapter=phase1Api;',context);
    await context.adapter.personalSync({notes:[]});
    assert.equal(requests.length,1);
    const request=requests[0];
    assert.equal(request.path,'/app/api/travdata/personal');
    assert.equal(request.options.method,'POST');
    assert.equal(request.options.credentials,'same-origin');
    assert.equal(request.options.headers['content-type'],'application/json');
    assert.equal(JSON.parse(request.options.body).notes.length,0);
  }finally{globalThis.fetch=originalFetch;}
  const html=enhancePhase1Html('<html><head></head><body></body></html>');
  assert.match(html,/initializePersonalSync\(\)/);
  assert.match(html,/visibilitychange.*initializePersonalSync\(true\)/);
  assert.match(html,/tombstones/);
  assert.match(html,/Kunde inte spara lokalt/);
});

test('manual-review systems show why intervention is required and deletion is cross-device', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate:'2028-01-02' });
  assert.match(html, /stateLabel=settled\?'Avgjort':needsReview\?'Kontroll krävs':'Väntar'/);
  assert.match(html, /needsReview\?manualReviewText\(s\.reviewReason\)/);
  assert.match(html, /Strykning eller reserv måste kontrolleras/);
  assert.match(html, /Raderingen synkroniseras även till dina andra enheter/);
  assert.doesNotMatch(html, /Endast lokal data påverkas/);
  assert.match(html, /newestRecords\(local\.systems,remote\.systems,true\)/);
  assert.match(html, /else initializePersonalSync\(\);return true/);
  assert.match(html, /inte bekräftelse på inlämnat spel/);
});

test('horse cards show first 200 and last 400 times without min/km suffix',()=>{
  const html=enhancePhase1Html('<html><head></head><body></body></html>', {asOfDate:'2028-01-02'});
  const helper=html.match(/const pace1=[^\n]+/);
  assert.ok(helper,'browser pace formatter exists');
  const args=['1.07,6 min/km','1.13,6 min/km','1.07.2 min/km','07,6 min/km','1.15,0',null,'','–','0.00,0','1.60,0','invalid','2.01,2'];
  const context=vm.createContext({});
  vm.runInContext(helper[0]+';globalThis.formatPace=pace1;',context);
  assert.deepEqual(args.map(value=>context.formatPace(value)),[
    '1.07,6','1.13,6','1.07,2','1.07,6','1.15,0','–','–','–','–','–','–','2.01,2'
  ]);
  assert.match(html,/metric\('Första 200',pace1\(/);
  assert.match(html,/metric\('Sista 400',pace1\(/);
});


test('upcoming horse cards present scratch and handicap states without hiding the underlying start data', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  assert.match(html, /p1-scratched-label/);
  assert.match(html, /STRUKEN/);
  assert.match(html, /p1-handicap-badge/);
  assert.match(html, /m tillägg/);
  assert.match(html, /Spår:/);
  assert.match(html, /p1-horse-metric-sub/);
  assert.match(html, /Kusk:/);
  assert.match(html, /Skor:/);
  assert.match(html, /Vagn:/);
  assert.match(html, /p1-horse-separator/);
  assert.match(html, /align-items:baseline/);
  assert.match(html, /p1-horse-stats/);
  assert.match(html, /p1-equipment-changed/);
  assert.match(html, /p1-horse-scratched/);
});


test('starter cards render verified scratch, handicap and equipment states rather than inventing missing facts', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  const code = html.match(/function shoeMark[\s\S]*?(?=function metric\()/)?.[0];
  assert.ok(code, 'card renderer must be part of the generated browser script');
  const context = {
    expandedHorses: new Set(), formScores: new Map(), profiles: new Map(),
    localData: { notes: [] }, esc1: (value) => String(value),
    formSequence: (starts) => starts.map(start=>String(start.placing)),
    formHtml: (values) => '<span>'+(values.length?values.join('-'):'–')+'</span>',
    metric: (label, value) => '<div>' + label + ':' + value + '</div>',
    pace1: (value) => value ?? '–', pct1: (value) => String(value)
  };
  vm.runInNewContext(code + ';globalThis.card=horseCard;globalThis.gear=equipmentLine;', context);
  const example = { raceEntryId:'entry-1', horseId:'horse-1', startNumber:3, horseName:'Luna Lane', sex:'sto', age:6, trainerName:'Test Trainer', driverName:'Test Driver', lane:3 };
  const normal = context.card(example, {}, { startMethod: 'volt' }, false);
  assert.match(normal, /Luna Lane/);
  assert.match(normal, /s6 \(Test Trainer\)/);
  assert.match(normal, /p1-horse-metric-sub" data-p1-form-sequence="horse-1"/);
  const stripTags = (s) => s.replace(/<[^>]+>/g, '');
  const normalText = stripTags(normal);
  const dividers=normal.match(/<div class="p1-horse-separator" aria-hidden="true"><\/div>/g)||[];
  assert.equal(dividers.length,1,'the colored horse header replaces the upper divider, leaving one divider before the statistics row');
  assert.match(normal, /p1-horse-top[\s\S]*?Luna Lane[\s\S]*?Test Trainer[\s\S]*?p1-horse-body[\s\S]*?Kusk:[\s\S]*?Test Driver/,
    'the facts body immediately follows the colored horse header without an upper divider');
  assert.ok(normal.indexOf('Test Driver')<normal.indexOf('p1-horse-separator'),
    'the remaining divider sits below the facts rows');
  assert.ok(normal.lastIndexOf('p1-horse-separator')<normal.indexOf('p1-horse-stats'),
    'the existing divider remains before the bottom statistics row');
  assert.match(normal, /Vagn:<\/span> <span class="p1-info-value">–<\/span><\/span><span class="p1-info-unit"><span class="p1-info-label">Spår:<\/span> <span class="p1-info-value">3<\/span><\/span><\/div>/);
  assert.match(normalText, /Skor: –/);
  assert.match(normalText, /Vagn: –/);
  assert.doesNotMatch(normal, /STRUKEN|p1-handicap-badge|p1-equipment-changed/);

  const autoCard = context.card(example, {}, { startMethod: 'auto' }, false);
  assert.doesNotMatch(autoCard, /Spår:/, 'autostart cards omit Spår because start number equals lane');

  const scratch = context.card({ ...example, scratched:true, handicapM:20 }, {}, {}, false);
  assert.match(scratch, /p1-scratched-label">STRUKEN/);
  assert.match(scratch, /p1-horse-scratched/);
  assert.match(scratch, /\+20 m tillägg/);

  const verified = context.card({ ...example, equipment:{
    barefootFront:true, barefootRear:false, sulkyType:'american',
    change:{ shoesFrontChanged:true, shoesRearChanged:false, sulkyTypeChanged:true }
  } }, {}, {}, false);
  assert.match(verified, /Vagn:<\/span> <span class="p1-info-value p1-equipment-changed">Am\./);
  assert.match(verified, /aria-label="Barfota"/);
  assert.match(verified, /aria-label="Skor på"/);
  assert.match(verified, /p1-equipment-changed/);
  context.profiles.set('horse-1',{starts:[{placing:99}]});
  const withForm=context.card({...example,recentStarts:[{placing:1},{placing:2}]},{},{},false);
  assert.match(withForm,/data-p1-form-sequence="horse-1"><span>1-2<\/span>/);
  assert.doesNotMatch(withForm,/<span>99<\/span>/);
  assert.doesNotMatch(html,/sequenceHost\.innerHTML=formHtml/);
});


test('Formpoäng renders source-backed D/GD in Swedish red without converting unknown finishes',()=>{
  const html=enhancePhase1Html('<html><head></head><body></body></html>',{asOfDate:'2028-01-02'});
  const snippet=html.match(/function formHtml\([\s\S]*?(?=async function toggleHorse\()/)?.[0];
  assert.ok(snippet,'browser must include the actual form rendering path');
  const context={resultFormSegments,displayStartResult,esc1:value=>String(value)};
  vm.runInNewContext(snippet+';globalThis.renderRecent=starts=>formHtml(formSequence(starts));',context);
  const recent=[
    {placing:null,placing_text:'DISQUALIFIED',disqualified:1,gallop:0},
    {placing:null,placing_text:'disqualified',disqualified:1,gallop:1},
    {placing:0,placing_text:null,disqualified:0,gallop:0},
    {placing:null,placing_text:null,disqualified:0,gallop:0},
    {placing:2,placing_text:null,disqualified:0,gallop:0}
  ];
  const output=context.renderRecent(recent);
  assert.match(output,/<span class="p1-result p1-result-dq">D<\/span>/);
  assert.match(output,/<span class="p1-result p1-result-dq">GD<\/span>/);
  assert.match(output,/<span class="p1-result ">0<\/span>/);
  assert.match(output,/<span class="p1-result ">–<\/span>/);
  assert.match(output,/<span class="p1-result ">2<\/span>/);
  assert.doesNotMatch(output,/DISQUALIFIED|DISKVALIFICERAD/);
  const untranslated=context.renderRecent([{placing:null,placing_text:'rare-source-status',disqualified:0,gallop:0}]);
  assert.match(untranslated,/RARE-SOURCE-STATUS/,'unknown explicit provider status is not guessed');
});

test('horse card separator inherits exactly the card border color token', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  assert.match(html, /\.p1-horse\{background:[^}]+border:1px solid var\(--line\)/);
  assert.match(html, /\.p1-horse-separator\{height:1px;background:var\(--line\);margin:10px 0\}/);
});


test('settings navigation keeps the complete v079 Drift and Data UI instead of the legacy summary', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2028-01-02' });
  const script = html.match(/<script id="kentaurai-phase1-script">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const settings = script.match(/function renderSettings\(\)\{[\s\S]*?(?=async function loadBuilderRounds\()/)?.[0];
  assert.ok(settings);
  const rendered = [];
  const ctx = {
    currentRoute: 'upcoming',
    setNav1: (value) => rendered.push(['nav', value]),
    window: { __kentauraiSettingsDrift: { render: (tab) => rendered.push(['settings', tab]) } },
    appEl: { innerHTML: 'original' },
    pageHead: () => '', errorBox: () => ''
  };
  vm.runInNewContext(settings + ';renderSettings()', ctx);
  assert.deepEqual(rendered, [['nav', ''], ['settings', 'drift']]);
  assert.equal(ctx.currentRoute, 'settings');
  assert.equal(ctx.appEl.innerHTML, 'original', 'Phase 1 must not overwrite the drift renderer');
  assert.match(script, /state\.settingsTab='drift';state\.page='analysis';setNav1\(''\);renderSettings\(\)/);
  assert.doesNotMatch(settings, /Datamängd|Datakällor|Senaste aktivitet/);
});


test('restored settings keeps all Drift/Data usage sections with TravData light theme styling', () => {
  const base = '<html><head></head><body><button id="settingsButton"></button><main id="app"></main></body></html>';
  const html = enhanceTravdataHtml(enhancePhase1Html(enhanceSettingsDriftHtml(base), { asOfDate:'2028-01-02' }));
  assert.match(html, /window\.__kentauraiSettingsDrift=\{render:renderSettingsV079\}/);
  assert.match(html, /Cloudflare-användning/);
  assert.match(html, /Exakt morgonkostnad/);
  assert.match(html, /D1 Query Insights/);
  assert.match(html, /data-settings-primary="drift"/);
  assert.match(html, /data-settings-primary="data"/);
  const theme = html.match(/<style id="travdata-brand-theme">([\s\S]*?)<\/style>/)?.[1];
  assert.ok(theme);
  assert.match(theme, /\.settings-primary-tab\.active,\.settings-primary-tab\.active:hover\{background:linear-gradient\(135deg,#0E42C7 0%,#01019C 100%\)!important;border-color:#01019C!important;color:#FFFFFF!important/);
  assert.match(theme, /\.settings-usage-row[^}]*background:#FFFFFF!important/);
  assert.match(theme, /\.settings-usage-progress\{background:#E8EDF7!important/);
  assert.match(theme, /\.settings-switch\{background:#28784B!important/);
  assert.match(theme, /font-family:Helvetica,Arial,sans-serif/);
});

test('upcoming horse cards group Streck and Seger in header, show Pengar, yearly stats, Rekord, and allow direct system selection', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>', { asOfDate: '2026-12-10' });
  const code = html.match(/function shoeMark[\s\S]*?(?=function metric\()/)?.[0];
  const metricCode=html.match(/function metric\([\s\S]*?(?=function formHtml\()/)?.[0];
  assert.ok(code);assert.ok(metricCode);
  const context = {
    expandedHorses: new Set(), formScores: new Map(), profiles: new Map(),
    localData: { notes: [] }, esc1: (value) => String(value),
    formSequence: () => [], formHtml: () => '<span>–</span>',
    metric: (label, value) => '<div>' + label + ':' + value + '</div>',
    pace1: (value) => value ?? '–', pct1: (value) => `${(Number(value) * 100).toFixed(1)}%`,
    moneyWhole1: (value) => `${Math.round(Number(value))} kr`
  };
  vm.runInNewContext(code + metricCode + ';globalThis.card=horseCard;', context);
  const rendered = context.card({
    raceEntryId: 'entry-1', horseId: 'horse-1', startNumber: 4, horseName: 'Norrsken',
    sex: 'hingst', age: 5, trainerName: 'Tränare A', driverName: 'Kusk A', lane: 4,
    betPercent: 12.5, careerWinRate: 0.25, careerEarningsSek: 425000,
    medianFirstPrizeSek: 60000, firstPrizeCoverage:{knownStarts:32,careerStarts:32,complete:true}, medianEarningsPerStartSek: 8500,earningsCoverage:{knownStarts:12,careerStarts:32,complete:false},
    yearStats: {
      prevYear: { year: 2025, starts: 14, wins: 5, seconds: 2, thirds: 0 },
      currentYear: { year: 2026, starts: 7, wins: 1, seconds: 3, thirds: 0 }
    },
    matchingRecord: { value: '1.12,4', distanceGroup: '2140', startMethod: 'auto' },
    matchingWinRecord: { value: '1.13,1', distanceGroup: '2140', startMethod: 'auto', raceEntryId: 'win-entry-1', placing: 1, trackName: 'Solvalla', year: 2026 }
  }, { id: 'round-1', gameType: 'V75', roundDate: '2026-12-12' }, { startMethod: 'auto' }, false);

  const plain = (s) => s.replace(/<[^>]+>/g, '');
  assert.match(rendered, /data-p1-horse-select="4"/);
  assert.match(rendered, /<small>Streck<\/small><strong>12\.5%<\/strong>/);
  assert.match(rendered, /<small>Seger<\/small><strong>25 %<\/strong>/);
  assert.match(plain(rendered), /Pengar: 425000 kr/);
  assert.match(rendered, /Pengar:<\/span> <span class="p1-info-value">425000 kr<\/span><\/span><\/div><div class="p1-horse-info"><span class="p1-info-unit"><span class="p1-info-label">Förstapris median:<\/span> <span class="p1-info-value">60000 kr<\/span><span class="p1-info-label"> \(32 av 32 lopp\)<\/span><\/span><\/div><div class="p1-horse-info"><span class="p1-info-unit"><span class="p1-info-label">Intjänat median:<\/span> <span class="p1-info-value">8500 kr<\/span><span class="p1-info-label"> \(12 av 32 lopp\)<\/span>/);
  const incomplete = context.card({
    raceEntryId:'entry-2', horseId:'horse-2', startNumber:2, horseName:'Testhäst',
    careerEarningsSek:235199, medianEarningsPerStartSek:7839,
    medianFirstPrizeSek:60000,
    firstPrizeCoverage:{knownStarts:3,careerStarts:30,complete:false},earningsCoverage:{knownStarts:3,careerStarts:30,complete:false},
    yearStats:{prevYear:null,currentYear:null}
  }, {id:'round-1',gameType:'V75',roundDate:'2026-12-12'}, {startMethod:'volt'}, false);
  assert.match(plain(incomplete), /Förstapris median: 60000 kr \(3 av 30 lopp\)/,
    'one verified known-race sample is displayed together with its actual coverage');
  assert.match(plain(incomplete), /Intjänat median: 7839 kr \(3 av 30 lopp\)/);
  for (const [known,expected] of [
    [1,'100000 kr (1 av 32 lopp)'],
    [30,'100000 kr (30 av 32 lopp)'],
    [32,'100000 kr (32 av 32 lopp)']
  ]) {
    const sampled=context.card({raceEntryId:'sample-'+known,horseId:'horse-'+known,
      startNumber:known,horseName:'Synthetic Sample',medianFirstPrizeSek:100000,
      firstPrizeCoverage:{knownStarts:known,careerStarts:32,complete:known===32}},
      {id:'round-1',gameType:'V75',roundDate:'2026-12-12'}, {startMethod:'auto'}, false);
    assert.ok(plain(sampled).includes('Förstapris median: '+expected),
      'always report the mean and observed sample, even for one known prize');
  }
  assert.match(plain(incomplete), /2025: –/);
  assert.match(plain(incomplete), /2026: –/);
  const sourceConflictCard = context.card({
    raceEntryId:'entry-conflict', horseId:'horse-conflict', startNumber:5, horseName:'Synthetic Horse B',
    careerEarningsSek:256123, careerWinRate:null, medianEarningsPerStartSek:null,
    medianFirstPrizeSek:null, firstPrizeCoverage:{knownStarts:6,careerStarts:null,complete:false},
    yearStats:{prevYear:null,currentYear:null}
  }, {id:'round-1',gameType:'V75',roundDate:'2026-12-12'}, {startMethod:'auto'}, false);
  assert.match(plain(sourceConflictCard), /Förstapris median: – \(6 lopp med uppgift\)/);
  assert.match(plain(sourceConflictCard), /Intjänat median: –/);
  assert.match(sourceConflictCard, /<small>Seger<\/small><strong>–<\/strong>/);
  assert.doesNotMatch(sourceConflictCard, /6 av 2 lopp|6 av null lopp/);

  const missingPlacings = context.card({
    raceEntryId:'entry-3',horseId:'horse-3',startNumber:3,horseName:'Synthetic C',
    yearStats:{prevYear:null,currentYear:{year:2026,starts:8,wins:0,seconds:null,thirds:null}},
    firstPrizeCoverage:{knownStarts:0,careerStarts:20,complete:false},
    medianFirstPrizeSek:null
  }, {id:'round-1',gameType:'V75',roundDate:'2026-12-12'}, {startMethod:'auto'}, false);
  assert.match(plain(missingPlacings), /2026: 8 \(0-–-–\)/,
    'a source that knows year starts but not individual placings must not fabricate zero placements');
  assert.match(plain(rendered), /2025: 14 \(5-2-0\)/);
  assert.match(plain(rendered), /2026: 7 \(1-3-0\)/);
  const restored = context.card({
    raceEntryId:'entry-restored',horseId:'horse-restored',startNumber:6,horseName:'Synthetic Horse Restored',
    careerEarningsSek:328900,careerMoneySourceConflict:true,careerWinRate:null,
    medianFirstPrizeSek:null,medianEarningsPerStartSek:null,
    firstPrizeCoverage:{knownStarts:3,careerStarts:null,complete:false},
    yearStats:{prevYear:null,currentYear:{year:2026,starts:4,wins:1,seconds:1,thirds:0,partial:true}}
  }, {id:'round-1',gameType:'V75',roundDate:'2026-12-12'}, {startMethod:'volt'}, false);
  assert.match(plain(restored), /Pengar: 328900 kr/);
  assert.match(restored, /Motstridiga officiella belopp/);
  assert.match(plain(restored), /2026: minst 4 \(1-1-0\)/);
  const disputed=context.card({raceEntryId:'entry-disputed',horseId:'horse-disputed',startNumber:7,
    yearStats:{prevYear:{year:2025,starts:4,wins:4,seconds:0,thirds:0,partial:true}},
    annualSourceConflicts:{prevYear:{official:{year:2025,starts:12,wins:3,seconds:2,thirds:1},knownMinimum:{year:2025,starts:4,wins:4,seconds:0,thirds:0},reason:'podium_below_known'}}},
    {id:'round-1',gameType:'V75',roundDate:'2026-12-12'},{startMethod:'auto'},false);
  assert.match(plain(disputed),/2025: minst 4 \(4-0-0\)/);
  assert.match(disputed,/Motstridig årsstatistik/);
  assert.match(disputed,/ATG 2025: 12 \(3-2-1\)/);
  assert.match(plain(restored), /Intjänat median: –/);
  assert.doesNotMatch(restored, /3 av null lopp/);

  assert.match(rendered, /<small>Rekord alla<\/small><strong>1\.12,4<\/strong>/);
  assert.match(rendered, /<small>Rekord vinst<\/small><strong>1\.13,1<\/strong>/);
  assert.ok(rendered.includes('<span class="p1-record-place p1-result-win">1</span> - Solvalla 2026'),
    'verified win record displays its winning race context');
  const unattributed = context.card({
    raceEntryId: 'entry-unattr', horseId: 'horse-unattr', startNumber: 8, horseName: 'Unattributed',
    matchingRecord: { value: '1.12,4', distanceGroup: '2140', startMethod: 'auto' }
  }, { id: 'round-1', gameType: 'V75', roundDate: '2026-12-12' }, { startMethod: 'auto' }, false);
  assert.doesNotMatch(unattributed,/p1-record-context/,'unattributed snapshot record has no invented place or track');
  assert.match(unattributed, /<small>Rekord vinst<\/small><strong>–<\/strong>/, 'missing win record renders as unknown dash');
  for (const [placing,cssClass] of [[0,'p1-result-dq'],[1,'p1-result-win'],[2,''],[3,''],[4,'p1-result-dq'],[7,'p1-result-dq']]) {
    const highlighted=context.card({
      raceEntryId:'synthetic-'+placing,horseId:'horse-'+placing,startNumber:placing,horseName:'Synthetic Horse',
      matchingRecord:{value:'1.10,2',distanceGroup:'2140',startMethod:'auto',
        raceEntryId:'official-entry-'+placing,placing,trackName:'Jägersro',year:2026}
    },{id:'round-1',gameType:'V75',roundDate:'2026-12-12'},{startMethod:'auto'},false);
    assert.ok(highlighted.includes('<span class="p1-record-place'+(cssClass?' '+cssClass:'')+'">'+placing+'</span> - Jägersro 2026'),
      'record place '+placing+' gets the same result color as form, with track and verified year neutral');
  }
  const missingPlace=context.card({raceEntryId:'unknown',horseId:'horse-u',startNumber:9,
    matchingRecord:{value:'1.10,2',raceEntryId:'known',placing:null,trackName:'Jägersro'}},
    {id:'round-1',gameType:'V75',roundDate:'2026-12-12'},{startMethod:'auto'},false);
  assert.doesNotMatch(missingPlace,/p1-record-context/,'missing placement must not imply a verified record outcome');
  const missingYear=context.card({raceEntryId:'unknown-year',horseId:'horse-year',startNumber:10,
    matchingRecord:{value:'1.10,2',raceEntryId:'known',placing:1,trackName:'Jägersro',year:null}},
    {id:'round-1',gameType:'V75',roundDate:'2026-12-12'},{startMethod:'auto'},false);
  assert.doesNotMatch(missingYear,/p1-record-context/,'no record year is guessed from the current round');
  assert.match(missingYear,/<small>Rekord alla<\/small><strong>1\.10,2<\/strong>/,'the original time stays visible');
  assert.match(html, /\.p1-horse-stats\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\);gap:0;align-items:stretch\}/);
  assert.match(html, /\.p1-horse-stats \.p1-horse-metric\{grid-row:auto;text-align:center;min-width:0;padding:0 8px;border-left:1px solid var\(--line\)\}/);

  assert.match(html, /Bygg .*?-system/);
  assert.match(html, /'save-round-draft'/);
  assert.match(html, /'clear-round-draft'/);
});


test('delayed round request cannot overwrite the selected round or render a stale error',async()=>{
  const html=enhancePhase1Html('<html><head></head><body></body></html>',{asOfDate:'2099-12-12'});
  const trackNames=html.match(/function roundTrackNames\([\s\S]*?(?=async function openRound\()/)?.[0];
  const code=html.match(/async function openRound[\s\S]*?(?=function roundDraft\()/)?.[0];
  assert.ok(trackNames&&code);
  const pending=new Map(),rendered=[];
  const context={phase1Api:{upcomingRound:id=>new Promise((resolve,reject)=>pending.set(id,{resolve,reject}))},
    renderRound:()=>rendered.push(context.readActive().id),
    document:{getElementById:()=>{throw Error('stale request must not render an error')}},
    demoEnabled:false,demoRounds:[],expandedHorses:new Set()};
  vm.runInNewContext('let activeRound=null,activeLeg=1,roundToken=0;'+trackNames+code+';globalThis.open=openRound;globalThis.readActive=()=>activeRound;',context);
  const old=context.open('old'),next=context.open('new');
  pending.get('new').resolve({id:'new',gameType:'V75',legs:[]});await next;
  pending.get('old').resolve({id:'old',gameType:'V86',legs:[]});await old;
  assert.equal(context.readActive().id,'new');assert.deepEqual(rendered,['new']);
  const rejected=context.open('rejected'),last=context.open('last');
  pending.get('last').resolve({id:'last',gameType:'V75',legs:[]});await last;
  pending.get('rejected').reject(Error('synthetic'));await rejected;
  assert.equal(context.readActive().id,'last');
});

test('V86 round detail title combines unique leg tracks; single-track games keep one track',()=>{
  const html=enhancePhase1Html('<html><head></head><body></body></html>');
  const code=html.match(/function roundTrackNames\([\s\S]*?(?=async function openRound\()/)?.[0];
  assert.ok(code);
  const context={};
  vm.runInNewContext(code+';globalThis.roundTrackNames=roundTrackNames;',context);
  assert.equal(context.roundTrackNames({gameType:'V86',legs:[
    {trackName:'Solvalla'},{trackName:'Bjerke'},{trackName:'Bjerke'},{trackName:'Solvalla'}
  ]}),'Bjerke · Solvalla');
  assert.equal(context.roundTrackNames({gameType:'V75',legs:[
    {trackName:'Solvalla'},{trackName:'Solvalla'}
  ]}),'Solvalla');
  assert.equal(context.roundTrackNames({gameType:'GS75',legs:[
    {track_name:'Boden'},{track_name:'Boden'}
  ]}),'Boden');
  assert.equal(context.roundTrackNames({gameType:'V86',trackNames:'Bjerke · Solvalla',legs:[]}),
    'Bjerke · Solvalla','the explicit round track list takes precedence');
});

test('explicit pending profile history never counts as a completed start',()=>{
  const rows=[{race_date:'2099-12-11',race_status:'results',placing:1,result_status:'pending'},
    {race_date:'2099-12-10',race_status:'results',placing:2,result_status:'official'}];
  assert.deepEqual(completedPhase1Starts(rows,'2099-12-12'),[rows[1]]);
});

test('expanded horse cards use the round-scoped history and guard collapse/reopen races',async()=>{
  const html=enhancePhase1Html('<html><head></head><body></body></html>',{asOfDate:'2099-12-12'});
  const code=html.match(/async function toggleHorse[\s\S]*?(?=function demoHistory\()/)?.[0];
  const pending=[],rendered=[],attributes={};
  const button={setAttribute:(key,value)=>attributes[key]=value};
  const host={isConnected:true,hidden:true,innerHTML:'',closest:()=>({querySelector:()=>button}),querySelector:()=>null};
  const context={document:{querySelector:()=>host},CSS:{escape:x=>x},expandedHorses:new Set(),
    activeRound:{id:'r'},activeLeg:1,roundToken:1,phase1Api:{
      horseFacts:()=>new Promise(resolve=>pending.push(resolve)),
      horseProfile:()=>{throw Error('global horse profile is not round-scoped')}
    },
    expandedHorseContent:(id,profile,facts)=>{rendered.push([profile.starts[0]?.raceEntryId,facts.id]);return 'rendered'},
    bindNotePanel:()=>{}};
  vm.runInNewContext(code+';globalThis.toggle=toggleHorse;',context);
  const leg={entries:[{raceEntryId:'e',recentStarts:[{raceEntryId:'previous'}]}]};
  const old=context.toggle('e','h',false,leg);
  await context.toggle('e','h',false,leg);
  const recent=context.toggle('e','h',false,leg);
  pending[1]({id:'fresh'});await recent;
  pending[0]({id:'stale'});await old;
  assert.deepEqual(rendered,[['previous','fresh']]);
  assert.equal(attributes['aria-expanded'],'true');
});

test('leg selector tabs display track name only for V86 rounds and omit it for V75 and GS75', () => {
  const html = enhancePhase1Html('<html><head></head><body></body></html>');
  const helpers = html.match(/const esc1=[\s\S]*?(?=const storedRead=)/)?.[0];
  const fn = html.match(/function renderLegTabsMarkup[\s\S]*?(?=function couponBarMarkup\()/)?.[0];
  assert.ok(helpers && fn);
  const context = {
    activeLeg: 1,
    roundDraft: (r) => ({ legs: Array.from({ length: r.gameType === 'V86' ? 8 : 7 }, () => []) }),
    legCount1: (type) => (type === 'V86' ? 8 : 7),
    method1: (m) => (m === 'auto' ? 'Auto' : 'Volt')
  };
  vm.runInNewContext(helpers + fn + ';globalThis.renderTabs=renderLegTabsMarkup;', context);

  const v86Html = context.renderTabs({
    gameType: 'V86',
    legs: [
      { number: 1, distanceM: 1640, startMethod: 'auto', trackName: 'Solvalla' },
      { number: 2, distanceM: 2140, startMethod: 'volt', trackName: 'Åby' }
    ]
  });
  assert.match(v86Html, /<strong>V86-1<\/strong><span class="p1-leg-track">Solvalla<\/span><span>1640 m · Auto<\/span>/);
  assert.match(v86Html, /<strong>V86-2<\/strong><span class="p1-leg-track">Åby<\/span><span>2140 m · Volt<\/span>/);

  const v75Html = context.renderTabs({
    gameType: 'V75',
    legs: [{ number: 1, distanceM: 2140, startMethod: 'auto', trackName: 'Solvalla' }]
  });
  assert.doesNotMatch(v75Html, /p1-leg-track|Solvalla/);

  const gs75Html = context.renderTabs({
    gameType: 'GS75',
    legs: [{ number: 1, distanceM: 2140, startMethod: 'volt', trackName: 'Boden' }]
  });
  assert.doesNotMatch(gs75Html, /p1-leg-track|Boden/);
});

function roundExportHarness({shareSupported=true,blockAutomatic=false}={}){
  const html=enhanceTravdataHtml(enhancePhase1Html('<html><head></head><body></body></html>'));
  const code=html.match(/const roundExportIcon=[\s\S]*?(?=function renderRound\()/)?.[0];
  const pending=[],downloads=[],shares=[],urls=[],revoked=[],timers=[],status={textContent:'',isConnected:true};
  const button={disabled:false,setAttribute(){},innerHTML:'',isConnected:true,focus(){}};
  let activeDialog=null,dialogCount=0,automatic=true;
  function fakeDialog(){
    const listeners={},controls=new Map();
    const node={open:false,html:'',setAttribute(){},removeAttribute(){},
      set innerHTML(value){this.html=value;controls.clear()},get innerHTML(){return this.html},
      querySelector(selector){
        if(!controls.has(selector)){
          const events={};
          const control={textContent:'',disabled:false,focus(){},addEventListener(type,fn){events[type]=fn},
            click(){if(selector==='[data-p1-export-retry]'){
              if(blockAutomatic&&automatic){automatic=false;throw new Error('blocked')}
              automatic=false;downloads.push({name:this.download,url:this.href});
            }return events.click?.()},
          };
          controls.set(selector,control);
        }
        return controls.get(selector);
      },
      addEventListener(type,fn){listeners[type]=fn},
      showModal(){node.open=true},close(){node.open=false;listeners.close?.()},
      remove(){if(activeDialog===node)activeDialog=null},
      activate(selector){return node.querySelector(selector).click()},
      escape(){listeners.cancel?.({preventDefault(){}})}
    };
    return node;
  }
  const ctx={document:{querySelector:selector=>selector==='[data-p1-export-confirm]'?activeDialog:button,getElementById:()=>status,
    body:{appendChild(node){if(node.showModal){activeDialog=node;dialogCount++}}},
    createElement:()=>fakeDialog()},
    fetch:(path,opts)=>new Promise(resolve=>pending.push({path,opts,resolve})),
    URL:{createObjectURL:blob=>{urls.push(blob);return 'blob:fixture-'+urls.length},revokeObjectURL:url=>revoked.push(url)},
    Blob,File,AbortController,
    navigator:{canShare:({files})=>shareSupported&&files.length===1,share:async data=>{shares.push(data)}},
    setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},
    activeRound:{id:'round/1',source:'live',gameType:'V75',roundDate:'2099-12-12'},roundExportBusy:false};
  vm.runInNewContext(code+';globalThis.openExport=confirmRoundExport;globalThis.readFile=readRoundExportFile;',ctx);
  return {html,code,ctx,pending,downloads,shares,urls,revoked,timers,status,button,get dialog(){return activeDialog},get dialogCount(){return dialogCount}};
}
const exportFixture='{"synthetic":true}';
function successfulRoundExport(content=exportFixture,bytes=new TextEncoder().encode(content).byteLength){
  return new Response(content,{headers:{'content-type':'application/json','content-disposition':'attachment; filename="kentaurai-V75-2099-12-12-20991211T120000000Z.json"','x-export-bytes':String(bytes)}});
}
test('round export confirmation, indeterminate progress, automatic download, retry and share reuse one response',async()=>{
  const h=roundExportHarness();
  const {html,ctx,pending,downloads,shares,urls,status,button}=h;
  const render=html.match(/function renderRound\(\)[\s\S]*?(?=async function loadLiveLeg\()/)?.[0];
  assert.ok(h.code&&render);
  assert.match(render,/data-p1-action="back-upcoming"[\s\S]*?data-p1-action="export-round"/);
  assert.match(render,/r\.source==='live'\?'<button/);
  assert.match(render,/aria-haspopup="dialog"/);
  assert.match(html,/else if\(action==='export-round'\)confirmRoundExport\(element\)/);
  assert.match(html,/\.p1-round-export\{[^}]+background:transparent;[^}]*color:var\(--muted\);/);
  ctx.openExport(button);ctx.openExport(button);
  assert.equal(h.dialogCount,1);assert.equal(pending.length,0);
  assert.match(h.dialog.innerHTML,/Exportera omgång/);
  assert.match(h.dialog.innerHTML,/data-p1-export-cancel autofocus/);
  h.dialog.activate('[data-p1-export-cancel]');
  assert.equal(h.dialog,null);assert.equal(pending.length,0);
  ctx.openExport(button);h.dialog.escape();
  assert.equal(h.dialog,null);assert.equal(pending.length,0);
  ctx.openExport(button);const stale=h.dialog;const original=ctx.activeRound;
  ctx.activeRound={...original,id:'new'};
  await stale.activate('[data-p1-export-submit]');
  assert.equal(pending.length,0);assert.equal(h.dialog,null);
  ctx.activeRound=original;ctx.openExport(button);
  const confirmed=h.dialog;
  const first=confirmed.activate('[data-p1-export-submit]');
  await confirmed.activate('[data-p1-export-submit]');
  ctx.openExport(button);confirmed.escape();
  assert.equal(h.dialog,confirmed);assert.equal(pending.length,1);assert.equal(button.disabled,true);
  assert.match(h.dialog.innerHTML,/<progress[^>]*max="1"[^>]*>/);
  assert.doesNotMatch(h.dialog.innerHTML,/<progress[^>]*value=/);
  assert.equal(pending[0].path,'/app/api/round-export?round_id=round%2F1');
  assert.equal(pending[0].opts.credentials,'same-origin');
  assert.equal(pending[0].opts.cache,'no-store');
  assert.equal(pending[0].opts.headers['x-kentaurai-export'],'1');
  pending[0].resolve(successfulRoundExport());
  await first;
  assert.match(h.dialog.innerHTML,/Export klar/);
  assert.match(h.dialog.innerHTML,/Förväntad plats: Nedladdningar/);
  assert.equal(h.dialog.querySelector('[data-p1-export-name]').textContent,'kentaurai-V75-2099-12-12-20991211T120000000Z.json');
  assert.match(h.dialog.querySelector('[data-p1-export-size]').textContent,/18 B · JSON/);
  assert.deepEqual(downloads,[{name:'kentaurai-V75-2099-12-12-20991211T120000000Z.json',url:'blob:fixture-1'}]);
  assert.equal(await urls[0].text(),exportFixture);
  assert.equal(button.disabled,false);
  h.dialog.activate('[data-p1-export-retry]');
  await h.dialog.activate('[data-p1-export-share]');
  assert.equal(downloads.length,2);
  assert.deepEqual(downloads[1],downloads[0]);
  assert.equal(shares[0].files[0].name,downloads[0].name);
  assert.equal(await shares[0].files[0].text(),exportFixture);
  assert.equal(pending.length,1);assert.equal(urls.length,1);assert.equal(h.revoked.length,0);
  h.dialog.activate('[data-p1-export-close]');assert.equal(h.dialog,null);
  h.timers.at(-1)();assert.deepEqual(h.revoked,['blob:fixture-1']);
  ctx.openExport(button);const second=h.dialog.activate('[data-p1-export-submit]');
  pending[1].resolve(new Response(JSON.stringify({error:'export_cost_limit'}),{status:429}));
  await second;
  assert.match(h.dialog.innerHTML,/Export misslyckades/);
  assert.match(status.textContent,/kostnadsskyddet/);
  assert.match(h.dialog.querySelector('#p1-export-confirm-description').textContent,/kostnadsskyddet/);
  assert.equal(downloads.length,2);
  h.dialog.activate('[data-p1-export-close]');
  ctx.activeRound.source='synthetic';
  ctx.openExport(button);assert.equal(h.dialog,null);assert.equal(pending.length,2);
});
test('blocked Android-style automatic download keeps trusted-click fallback and unsupported sharing is explicit',async()=>{
  const h=roundExportHarness({blockAutomatic:true,shareSupported:false});
  h.ctx.openExport(h.button);const request=h.dialog.activate('[data-p1-export-submit]');
  h.pending[0].resolve(successfulRoundExport());await request;
  assert.match(h.dialog.querySelector('[data-p1-export-download-status]').textContent,/kunde inte startas automatiskt/);
  assert.equal(h.dialog.querySelector('[data-p1-export-share]').disabled,true);
  assert.match(h.dialog.querySelector('[data-p1-export-share-note]').textContent,/Fildelning stöds inte/);
  assert.equal(h.downloads.length,0);
  h.dialog.activate('[data-p1-export-retry]');
  assert.equal(h.downloads.length,1);assert.equal(h.pending.length,1);assert.equal(h.urls.length,1);
});
test('round export refuses an empty, oversized or incomplete transport before exposing any download',async()=>{
  for(const [content,bytes] of [['',1],[exportFixture,99],[exportFixture,1],[exportFixture,21*1024*1024]]){
    const h=roundExportHarness();
    h.ctx.openExport(h.button);const request=h.dialog.activate('[data-p1-export-submit]');
    h.pending[0].resolve(successfulRoundExport(content,bytes));await request;
    assert.match(h.dialog.innerHTML,/Export misslyckades/);
    assert.equal(h.downloads.length,0);assert.equal(h.urls.length,0);assert.equal(h.pending.length,1);
  }
});

test('limited exports have attempt-specific filenames and display sanitized diagnostic metadata without another request',async()=>{
  const h=roundExportHarness();
  h.ctx.openExport(h.button);const request=h.dialog.activate('[data-p1-export-submit]');
  const body=JSON.stringify({limited:true,data:'x'.repeat(5100000)});
  const name='kentaurai-V75-2099-12-12-20991211T120001000Z-begransad.json';
  h.pending[0].resolve(new Response(body,{headers:{'content-type':'application/json','content-disposition':'attachment; filename="'+name+'"','x-export-bytes':String(body.length),'x-export-status':'limited','x-export-unavailable-sections':'horse_form,driver_form','x-export-first-incomplete':'horse_form','x-export-first-reason':'database_overloaded','x-export-rows-read':'1234567','x-export-statements':'190','x-export-duration-ms':'88888','x-export-overload-retries':'3'}}));
  await request;
  assert.equal(h.dialog.querySelector('[data-p1-export-name]').textContent,name);
  assert.match(h.dialog.querySelector('[data-p1-export-size]').textContent,/5,1 MB/);
  const diagnostic=h.dialog.querySelector('[data-p1-export-diagnostic]');
  assert.equal(diagnostic.hidden,false);assert.match(diagnostic.textContent,/hästform – Databasen överbelastad/);
  assert.match(diagnostic.textContent,/190 frågor · 89 s · 3 överbelastningsförsök/);
  assert.equal(h.downloads.length,0);assert.equal(h.dialog.querySelector('[data-p1-export-share]').disabled,false);
  assert.match(h.dialog.querySelector('[data-p1-export-share]').innerHTML,/Dela felsökningsfil/);
  await h.dialog.activate('[data-p1-export-share]');assert.equal(h.shares[0].files[0].name,name);assert.equal(await h.shares[0].files[0].text(),body);
  h.dialog.activate('[data-p1-export-retry]');
  assert.equal(h.downloads[0].name,name);assert.equal(await h.urls[0].text(),body);assert.equal(h.pending.length,1);
});
