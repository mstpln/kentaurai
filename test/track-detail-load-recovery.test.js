import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';
import { renderAppPage } from '../src/app-page-aligned.js';

const source = readFileSync(new URL('../src/app-page-aligned.js', import.meta.url), 'utf8');

test('track screens preserve valid page script syntax', () => {
  const html = renderAppPage();
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const script of scripts) {
    if (!script[1].trim()) continue;
    assert.doesNotThrow(() => new Script(script[1]));
  }
});

test('track detail shows loading, has a bounded wait, retry, and safe back navigation', () => {
  assert.match(source, /async function renderTrackDetail\(id,cached=null\)/);
  assert.match(source, /Läser banprofil…/);
  assert.match(source, /async function trackApiWithTimeout\(path\)/);
  assert.match(source, /track_request_timeout/);
  assert.match(source, /15000/);
  assert.match(source, /detail=await requestTrackDetail\(id\)/);
  assert.match(source, /id="retryTrackDetail"/);
  assert.match(source, /retryTrackDetail'\)\.onclick=\(\)=>renderTrackDetail\(id\)/);
  assert.match(source, /if\(state\.trackDetail!==id\)return/);
});

test('each track panel has bounded reads, recovery and protection from stale responses', () => {
  for (const path of ['/analysis?', '/lane-stats?', '/home-trainers?']) {
    assert.ok(source.includes(path), path);
  }
  assert.match(source, /let trackPanelRequest=0/);
  assert.match(source, /requestId!==trackPanelRequest/);
  assert.match(source, /trackLoadingError\('Bananalysen kunde inte hämtas/);
  assert.match(source, /trackLoadingError\('Spårstatistiken kunde inte hämtas/);
  assert.match(source, /trackLoadingError\('Hemmatränarna kunde inte hämtas/);
  assert.match(source, /id="retryTrackPanel"/);
  assert.equal((source.match(/await trackApiWithTimeout\('/g) || []).length, 6);
});

test('unverified track measurements and missing results remain unknown and are explained', () => {
  assert.match(source, /Banans grundmått saknas i det verifierade underlaget/);
  assert.match(source, /Antalet lagrade lopp innebär inte att banans fysiska mått är kända/);
  assert.match(source, /validRows=data\.rows\.filter\(r=>Number\(r\.resultStarts\|\|0\)>0\)/);
  assert.match(source, /inga officiella resultat för den valda kombinationen/);
  assert.match(source, /Ingen användbar 200 m-position/);
  assert.match(source, /Inga klassificerade löpningsscenarier/);
});

test('track request timeout aborts the underlying fetch and clears the timer', async () => {
  const start = source.indexOf('async function trackApiWithTimeout(path)');
  const end = source.indexOf('async function renderTrackDetail(id,cached=null)', start);
  assert.ok(start >= 0 && end > start);
  const timers = [];
  let cleared = 0;
  let receivedSignal;
  const context = createContext({
    AbortController,
    setTimeout(callback) { timers.push(callback); return timers.length; },
    clearTimeout() { cleared++; },
    api(_path, options) {
      receivedSignal = options.signal;
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once:true });
      });
    }
  });
  new Script(source.slice(start, end) + '\n globalThis.run = trackApiWithTimeout;').runInContext(context);
  const result = context.run('/tracks/test');
  assert.equal(timers.length, 1);
  timers[0]();
  await assert.rejects(result, /track_request_timeout/);
  assert.equal(receivedSignal.aborted, true);
  assert.equal(cleared, 1);
});

test('track list uses bounded requests, ignores stale pages, and has retry on failure', () => {
  const section=source.slice(source.indexOf('async function renderTracks()'),source.indexOf('function trackCountry('));
  assert.match(section,/Läser banor…/);
  assert.match(section,/await trackApiWithTimeout\('/);
  assert.match(section,/requestId!==trackPanelRequest/);
  assert.match(section,/invalid_track_list/);
  assert.match(section,/id="retryTrackList"/);
  assert.match(section,/Banlistan kunde inte hämtas/);
});


test('track analytics explains missing official/X-Labs evidence rather than dumping dash-only rows', () => {
  assert.match(source, /Det finns ännu inga officiellt resultatförda lopp/);
  assert.match(source, /verifierade X-Labs-positioner och löpningsscenarier saknas/);
  assert.match(source, /trackAnalysisLaneTable\(section\)\{const rows=\(section.rows\|\|\[\]\)\.filter\(r=>Number\(r.observations\|\|0\)>0\)/);
  assert.match(source, /trackAnalysisScenarioTable\(data\)\{const rows=\(data.trip_scenario_500m_remaining\?\.rows\|\|\[\]\)\.filter\(r=>Number\(r.starts\|\|0\)>0\)/);
  assert.doesNotMatch(source, /\['home','Hemmatränare'\]/);
  assert.match(source, /Spelteknisk bananalys/);
});


test('track pagination refuses zero-sized pages and stops repeated empty pages', () => {
  assert.match(source, /Number\(data.limit\)<=0\)throw new Error\('invalid_track_list'\)/);
  assert.match(source, /corrected===offset\)throw new Error\('track_list_pagination_stalled'\)/);
  assert.match(source, /corrected===offset\)throw new Error\('home_trainer_pagination_stalled'\)/);
  assert.match(source, /Number\(data.limit\)<=0\)throw new Error\('invalid_track_trainer_response'\)/);
});
