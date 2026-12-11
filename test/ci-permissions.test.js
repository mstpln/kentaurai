import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('pull request CI has no write permissions or persistent checkout credentials', () => {
  assert.match(workflow, /^permissions:\n  contents: read$/m);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /^\s*(?:issues|pull-requests|actions|deployments|packages): write$/m);
});

test('CI uses immutable vetted checkout and setup-node actions', () => {
  assert.match(workflow, /uses: actions\/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09/);
  assert.match(workflow, /uses: actions\/setup-node@a0853c24544627f65ddf259abe73b1d18a591444/);
  assert.doesNotMatch(workflow, /uses: actions\/(?:checkout|setup-node)@v[0-9]+\b/);
  assert.match(workflow, /node-version: 22/);
});

test('native Worker login limiter is explicitly scoped with a bounded policy', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  const limiters = config.ratelimits || [];
  assert.equal(limiters.length, 1);
  assert.equal(limiters[0].name, 'APP_LOGIN_RATE_LIMITER');
  assert.match(limiters[0].namespace_id, /^[0-9]+$/);
  assert.deepEqual(limiters[0].simple, { limit: 8, period: 60 });
});

test('production release probes rate-limited login before declaring success', () => {
  const release = readFileSync(new URL('../.github/workflows/production-release-v060.yml', import.meta.url), 'utf8');
  const throttle = release.indexOf('Verify production login throttle binding without authenticating');
  const detail = release.indexOf('Verify deployed entity-detail app structure');
  assert.ok(throttle > 0 && detail > throttle);
  assert.ok(release.includes('invalid-release-login-'));
  assert.ok(release.includes('--data-urlencode'));
  assert.ok(release.includes('location: /app/login?error=1'));
  assert.ok(release.includes('Invalid login must not create an authenticated session'));
});
