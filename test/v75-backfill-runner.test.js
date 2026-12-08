import test from 'node:test';
import assert from 'node:assert/strict';
import { runV75Backfill } from '../scripts/run-v75-backfill.mjs';

const input = { workerUrl: 'https://synthetic.example', adminToken: 'synthetic-only-token',
  startDate: '2026-11-28', endDate: '2026-12-08' };
const response = status => new Response(JSON.stringify({ id: 'synthetic-job', status,
  phase: 'normalize', processed_dates: 1, processed_rounds: 1, last_error: 'private details never logged' }));

test('operator recovery stops at its request budget and emits only sanitized progress', async () => {
  const calls = [], progress = [];
  const result = await runV75Backfill({ ...input, maxSteps: 3, report: state => progress.push(state),
    fetchImpl: async (url, options) => { calls.push({ url, options }); return response('running'); } });
  assert.equal(calls.length, 4);
  assert.equal(result.complete, false);
  assert.ok(calls.every(call => call.options.redirect === 'manual'));
  assert.equal(calls[0].options.headers.authorization, 'Bearer synthetic-only-token');
  assert.equal(JSON.stringify(progress).includes('private details'), false);
  assert.equal(JSON.stringify(progress).includes('synthetic-only-token'), false);
});

test('operator recovery respects waiting and does not retry an ambiguous POST', async () => {
  let calls = 0;
  const result = await runV75Backfill({ ...input, fetchImpl: async () => response(++calls === 1 ? 'running' : 'waiting') });
  assert.equal(calls, 2);
  assert.equal(result.status, 'waiting');
  calls = 0;
  await assert.rejects(() => runV75Backfill({ ...input, fetchImpl: async () => {
    calls += 1;
    if (calls === 1) return response('running');
    throw new Error('synthetic interrupted response');
  } }), /interrupted response/);
  assert.equal(calls, 2);
});

test('operator recovery rejects redirects, insecure origins and changed job identity', async () => {
  let calls = 0;
  await assert.rejects(() => runV75Backfill({ ...input, workerUrl: 'http://synthetic.example', fetchImpl: async () => { calls += 1; } }), /HTTPS origin/);
  assert.equal(calls, 0);
  await assert.rejects(() => runV75Backfill({ ...input, fetchImpl: async () => new Response(null, {
    status: 302, headers: { location: 'https://other.invalid' }
  }) }), /HTTP 302/);
  calls = 0;
  await assert.rejects(() => runV75Backfill({ ...input, fetchImpl: async () => {
    calls += 1;
    return calls === 1 ? response('running') : new Response(JSON.stringify({ id: 'other-job', status: 'completed' }));
  } }), /identity changed/);
});
