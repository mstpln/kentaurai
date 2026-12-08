import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V75 pause diagnosis is reviewed-main-only, bounded and cannot start recovery or change Worker access', () => {
  const workflow = readFileSync(new URL('../.github/workflows/production-v75-recovery-diagnostic.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /push:\s*\n\s+branches: \[main\]\s*\n\s+paths:\s*\n\s+- '\.github\/workflows\/production-v75-recovery-diagnostic\.yml'/);
  assert.doesNotMatch(workflow, /\b(?:pull_request|pull_request_target|schedule|workflow_run):/);
  assert.match(workflow, /github\.repository == 'mstpln\/kentaurai' && github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /contents: read\s+actions: read/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /timeout-minutes: 12/);
  assert.match(workflow, /group: kentaurai-production-operation\s+cancel-in-progress: false/);
  assert.doesNotMatch(workflow, /\b(?:wrangler|curl)\b[^\n]*(?:secret put|secret delete|deploy|migrations|backfill\/(?:start|step))/);
  assert.doesNotMatch(workflow, /run-production-v75-recovery\.mjs|ADMIN_TOKEN|APP_PASSWORD|V75_BACKFILL_CAPABILITY|upload-artifact|actions: write/);
  const qa = workflow.indexOf('      - name: Full QA before private diagnostics');
  const preflight = workflow.indexOf('      - name: Verify the healthy released Worker');
  const read = workflow.indexOf('      - name: Read the classified recovery pause');
  assert.ok(qa > 0 && preflight > qa && read > preflight);
  assert.doesNotMatch(workflow.slice(0, preflight), /secrets\.CLOUDFLARE_API_TOKEN|vars\.CLOUDFLARE_ACCOUNT_ID/);
  assert.match(workflow, /RELEASED_SHA: \$\{\{ steps\.release\.outputs\.sha \}\}/);
  assert.match(workflow, /V75_START_DATE: \$\{\{ steps\.inputs\.outputs\.start_date \}\}/);
  assert.match(workflow, /V75_END_DATE: \$\{\{ steps\.inputs\.outputs\.end_date \}\}/);
  assert.match(workflow, /V75_END_DATE: \$\{\{ github\.event_name == 'push' && '2026-12-08' \|\| inputs\.end_date \|\| '' \}\}/);
  assert.match(workflow, /production-release-v060\.yml\/runs\?branch=main&status=success&per_page=1/);
  assert.match(workflow, /run: node scripts\/v75-recovery-diagnostic-preflight\.mjs/);
  assert.match(workflow, /run: node scripts\/diagnose-v75-recovery\.mjs/);
});
