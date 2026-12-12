import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderAppPage } from '../src/app-page-aligned.js';

const source = readFileSync(new URL('../src/app-page-aligned.js', import.meta.url), 'utf8');

test('track screens preserve valid page script syntax', () => {
  const html = renderAppPage();
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const script of scripts) {
    if (!script[1].trim()) continue;
    assert.doesNotThrow(() => new (requireScript())(script[1]));
  }
});

function requireScript() {
  // Script is a built-in VM constructor and does not execute browser callbacks.
  return globalVmScript;
}

import { Script as globalVmScript } from 'node:vm';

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
  assert.equal((source.match(/await trackApiWithTimeout\('/g) || []).length, 3);
});

test('unverified track measurements and missing results remain unknown and are explained', () => {
  assert.match(source, /Banans grundmått saknas i det verifierade underlaget/);
  assert.match(source, /Antalet lagrade lopp innebär inte att banans fysiska mått är kända/);
  assert.match(source, /validRows=data\.rows\.filter\(r=>Number\(r\.resultStarts\|\|0\)>0\)/);
  assert.match(source, /inga verifierade resultat för den valda kombinationen/);
  assert.match(source, /Ingen användbar 200 m-position/);
  assert.match(source, /Inga klassificerade löpningsscenarier/);
});
