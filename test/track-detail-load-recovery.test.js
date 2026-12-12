import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/app-page-aligned.js', import.meta.url), 'utf8');

test('track details display a loading state before requesting data', () => {
  assert.match(source, /async function renderTrackDetail\(id,cached=null\)/);
  assert.match(source, /Läser banprofil…/);
  assert.match(source, /role="status"/);
  assert.match(source, /detail=await requestTrackDetail\(id\)/);
});

test('failed and delayed track requests expose retry and safe back navigation', () => {
  assert.match(source, /track_detail_timeout/);
  assert.match(source, /15000/);
  assert.match(source, /role="alert"/);
  assert.match(source, /id="retryTrackDetail"/);
  assert.match(source, /retryTrackDetail'\)\.onclick=\(\)=>renderTrackDetail\(id\)/);
  assert.match(source, /if\(state\.trackDetail!==id\)return/);
});
