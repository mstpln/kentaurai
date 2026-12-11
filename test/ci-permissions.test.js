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
