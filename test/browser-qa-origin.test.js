import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDevelopmentQaOrigin } from './helpers/browser-cdp.js';

test('browser QA permits explicit loopback development and still rejects production origins', () => {
  assert.equal(assertDevelopmentQaOrigin('https://synthetic.replit.dev', '').hostname, 'synthetic.replit.dev');
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const origin='http://'+host+':5099';
    assert.equal(assertDevelopmentQaOrigin(origin,origin).origin,origin);
    assert.throws(()=>assertDevelopmentQaOrigin(origin,''));
  }
  for (const origin of ['https://kentaurai-api.workers.dev','https://example.test','http://synthetic.replit.dev',
    'https://synthetic.replit.dev.evil.test','http://localhost.evil.test:5099','http://user:pass@localhost:5099',
    'http://127.0.0.1:5099/path','http://127.0.0.1:5099?route=app']) {
    assert.throws(()=>assertDevelopmentQaOrigin(origin,origin));
  }
});
