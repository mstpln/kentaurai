import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/production-d1-migrations.yml', import.meta.url), 'utf8');
const releaseWorkflow = readFileSync(new URL('../.github/workflows/production-release-v060.yml', import.meta.url), 'utf8');
const buildsPolicy = readFileSync(new URL('../scripts/cloudflare-builds-policy.mjs', import.meta.url), 'utf8');
const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
const cleanupAuditIndexMigrations = [
  '0051_storage_cleanup_audit_indexes.sql',
  '0052_storage_cleanup_horse_profile_source_index.sql',
  '0053_storage_cleanup_horse_stat_source_index.sql',
  '0054_storage_cleanup_horse_record_source_index.sql',
  '0055_storage_cleanup_person_stat_source_index.sql',
  '0056_storage_cleanup_sync_status_source_index.sql'
].map((name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));


test('production migration workflow is manual and main-only', () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /APPLY_PRODUCTION_MIGRATIONS/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
});

test('production migration workflow uses Cloudflare repository configuration without embedding credential values', () => {
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /vars\.CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(workflow, /CLOUDFLARE_API_TOKEN:\s*['\"]?[A-Za-z0-9_-]{20,}['\"]?\s*$/m);
  assert.doesNotMatch(workflow, /CLOUDFLARE_ACCOUNT_ID:\s*['\"]?[a-f0-9]{32}['\"]?\s*$/mi);
});

test('production migration workflow keeps Cloudflare credentials out of checkout and QA steps', () => {
  const checkoutBlock = workflow.slice(workflow.indexOf('- name: Checkout'), workflow.indexOf('- name: Use Node.js 22'));
  const qaBlock = workflow.slice(workflow.indexOf('- name: Run QA before production change'), workflow.indexOf('- name: Validate Cloudflare configuration'));
  assert.doesNotMatch(checkoutBlock, /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(qaBlock, /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
});

test('production migration workflow runs QA before the remote migration', () => {
  const qa = workflow.indexOf('npm run qa');
  const migrate = workflow.indexOf('npm run db:migrate:remote');
  assert.ok(qa >= 0, 'QA step missing');
  assert.ok(migrate >= 0, 'remote migration step missing');
  assert.ok(qa < migrate, 'QA must run before the production migration');
});

test('production migration workflow pins third-party actions to immutable commit SHAs', () => {
  assert.match(workflow, /actions\/checkout@[a-f0-9]{40}/);
  assert.match(workflow, /actions\/setup-node@[a-f0-9]{40}/);
});

test('production migration workflow prevents overlapping database writes', () => {
  assert.match(workflow, /kentaurai-production-d1-migrations/);
  assert.match(workflow, /cancel-in-progress: false/);
});



test('cleanup audit index recovery isolates production index creation into idempotent migrations', () => {
  const [marker, ...indexMigrations] = cleanupAuditIndexMigrations;
  assert.match(marker, /SELECT 1;/);
  assert.doesNotMatch(marker, /CREATE INDEX/);
  assert.equal(indexMigrations.length, 5);
  for (const migration of indexMigrations) {
    assert.match(migration, /CREATE INDEX IF NOT EXISTS/);
    assert.equal((migration.match(/CREATE INDEX/g) || []).length, 1);
  }
});

test('production release disables direct Cloudflare Git promotion before migrations', () => {
  const promotionGate = releaseWorkflow.indexOf('Enforce single production promotion path');
  const migrate = releaseWorkflow.indexOf('Apply pending production migrations');
  assert.ok(promotionGate >= 0, 'Cloudflare promotion gate step missing');
  assert.ok(migrate >= 0, 'production migration step missing');
  assert.ok(promotionGate < migrate, 'Cloudflare promotion gate must run before production migrations');
  assert.match(releaseWorkflow, /CLOUDFLARE_BUILDS_API_TOKEN/);
  assert.match(releaseWorkflow, /scripts\/cloudflare-builds-policy\.mjs --apply/);
  assert.match(releaseWorkflow, /secrets\.CLOUDFLARE_BUILDS_API_TOKEN \|\| secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(buildsPolicy, /npx wrangler versions upload/);
  assert.match(buildsPolicy, /single_release_promotion_path_v1/);
  assert.match(buildsPolicy, /builds\/workers\/.*\/triggers/);
  assert.match(buildsPolicy, /builds\/triggers\/.*PATCH|method: 'PATCH'/s);
});

test('production release validates and deploys Cloudflare usage runtime secrets without logging values', () => {
  const validate = releaseWorkflow.indexOf('Validate read-only Cloudflare usage access');
  const migrate = releaseWorkflow.indexOf('Apply pending production migrations');
  const deploy = releaseWorkflow.indexOf('Deploy Worker');
  const verifyBindings = releaseWorkflow.indexOf('Verify deployed usage secret bindings');
  assert.ok(validate >= 0, 'usage credential validation step missing');
  assert.ok(migrate >= 0, 'migration step missing');
  assert.ok(deploy >= 0, 'deploy step missing');
  assert.ok(verifyBindings >= 0, 'usage binding verification step missing');
  assert.ok(validate < migrate, 'usage credentials must be validated before production migration');
  assert.ok(deploy < verifyBindings, 'runtime binding verification must follow deployment');
  assert.match(releaseWorkflow, /secrets\.CLOUDFLARE_USAGE_API_TOKEN/);
  assert.match(releaseWorkflow, /KentaurAiUsageCredentialProbe\(\\\$accountTag: string!, \\\$databaseId: string!, \\\$date: Date, \\\$startTime: Time!, \\\$endTime: Time!, \\\$r2BucketName: string!\)/);
  assert.match(releaseWorkflow, /D1_DATABASE_ID: d8189e0e-6127-4ef2-88cc-534cb2217340/);
  assert.match(releaseWorkflow, /d1AnalyticsAdaptiveGroups\(limit: 1, filter: \{ date_geq: \\\$date, date_leq: \\\$date, databaseId: \\\$databaseId \}\)/);
  assert.match(releaseWorkflow, /d1StorageAdaptiveGroups\(limit: 1, filter: \{ date_geq: \\\$date, date_leq: \\\$date, databaseId: \\\$databaseId \}\)/);
  assert.match(releaseWorkflow, /databaseId:process\.env\.D1_DATABASE_ID/);
  assert.match(releaseWorkflow, /Array\.isArray\(a\.d1AnalyticsAdaptiveGroups\)/);
  assert.match(releaseWorkflow, /Array\.isArray\(a\.d1StorageAdaptiveGroups\)/);
  assert.match(releaseWorkflow, /r2StorageAdaptiveGroups/);
  assert.match(releaseWorkflow, /payloadSize metadataSize/);
  assert.match(releaseWorkflow, /r2BucketName:'kentaurai-raw'/);
  assert.match(releaseWorkflow, /billable-usage"/);
  assert.match(releaseWorkflow, /--secrets-file "\$runtime_secrets_file"/);
  assert.match(releaseWorkflow, /workers\/scripts\/kentaurai-api\/secrets\/\$secret_name/);
  assert.match(releaseWorkflow, /d\?\.result\?\.type!==['"]secret_text['"]/);
  assert.doesNotMatch(releaseWorkflow, /echo\s+["']?\$CLOUDFLARE_USAGE_API_TOKEN/);
  assert.doesNotMatch(releaseWorkflow, /cat\s+["']?\$runtime_secrets_file/);
  assert.match(wrangler, /"secrets"\s*:\s*\{[\s\S]*"required"\s*:\s*\[[\s\S]*"CLOUDFLARE_ACCOUNT_ID"[\s\S]*"CLOUDFLARE_USAGE_API_TOKEN"[\s\S]*\][\s\S]*\}/);
});

test('production release verifies required migrations and private observability routes', () => {
  assert.match(releaseWorkflow, /0034_settings_alert_acknowledgements\.sql/);
  assert.match(releaseWorkflow, /settings_alert_acknowledgements/);
  assert.match(releaseWorkflow, /0045_storage_cleanup_sessions\.sql/);
  assert.match(releaseWorkflow, /0046_snapshot_observation_lookup_index\.sql/);
  assert.match(releaseWorkflow, /0047_storage_cleanup_session_audits\.sql/);
  assert.match(releaseWorkflow, /0048_live_pending_cost_indexes\.sql/);
  assert.match(releaseWorkflow, /0049_runtime_controls\.sql/);
  assert.match(releaseWorkflow, /0050_cost_efficiency_v2\.sql/);
  assert.match(releaseWorkflow, /0051_storage_cleanup_audit_indexes\.sql/);
  assert.match(releaseWorkflow, /0052_storage_cleanup_horse_profile_source_index\.sql/);
  assert.match(releaseWorkflow, /0053_storage_cleanup_horse_stat_source_index\.sql/);
  assert.match(releaseWorkflow, /0054_storage_cleanup_horse_record_source_index\.sql/);
  assert.match(releaseWorkflow, /0055_storage_cleanup_person_stat_source_index\.sql/);
  assert.match(releaseWorkflow, /0056_storage_cleanup_sync_status_source_index\.sql/);
  assert.match(releaseWorkflow, /idx_horse_profile_snapshots_source_record/);
  assert.match(releaseWorkflow, /idx_horse_stat_snapshots_source_record/);
  assert.match(releaseWorkflow, /idx_horse_record_snapshots_source_record/);
  assert.match(releaseWorkflow, /idx_person_stat_snapshots_source_record/);
  assert.match(releaseWorkflow, /idx_official_snapshot_source_sync_status_source/);
  assert.match(releaseWorkflow, /official_live_normalization_state/);
  assert.match(releaseWorkflow, /idx_import_runs_live_normalize_success_cursor/);
  assert.match(releaseWorkflow, /idx_import_runs_scheduled_orchestrator_started/);
  assert.match(releaseWorkflow, /idx_source_records_recent_normalized_official/);
  assert.match(releaseWorkflow, /SELECT name FROM sqlite_master WHERE type='table' AND name IN \('storage_cleanup_sessions','storage_cleanup_session_targets','storage_cleanup_session_audits'\)/);
  assert.match(releaseWorkflow, /storage_cleanup_sessions/);
  assert.match(releaseWorkflow, /storage_cleanup_session_targets/);
  assert.match(releaseWorkflow, /storage_cleanup_session_audits/);
  assert.match(releaseWorkflow, /idx_storage_cleanup_sessions_one_running_source/);
  assert.match(releaseWorkflow, /idx_official_snapshot_observations_snapshot_lookup/);
  assert.match(releaseWorkflow, /idx_storage_cleanup_session_audits_source/);
  assert.match(releaseWorkflow, /idx_source_records_live_game_pending/);
  assert.match(releaseWorkflow, /idx_import_runs_live_normalize_failures/);
  assert.match(releaseWorkflow, /\/app\/api\/settings\/status/);
  assert.match(releaseWorkflow, /\/app\/api\/settings\/alerts'/);
  assert.match(releaseWorkflow, /\/app\/api\/settings\/alerts\/acknowledge/);
  assert.match(releaseWorkflow, /\/v1\/storage-cleanup\/audit/);
  assert.match(releaseWorkflow, /\/v1\/storage-cleanup\/session\/audit/);
  assert.match(releaseWorkflow, /\/v1\/storage-cleanup\/session\/start/);
  assert.match(releaseWorkflow, /\/v1\/storage-cleanup\/session\/checkpoint/);
});

test('cleanup atomic fencing migration uses D1-safe trigger guards and LF line endings', () => {
  // D1's remote SQL splitter has historically mistaken CASE...END inside a
  // CREATE TRIGGER body for the trigger END, producing SQLITE_ERROR 7500.
  const sql = readFileSync(new URL('../migrations/0067_cleanup_audit_atomic_fencing.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\r/, 'remote D1 migration must not use CRLF');
  assert.doesNotMatch(sql, /SELECT\s+CASE\s+WHEN\s+NOT\s+EXISTS/i);
  const guards = [
    ['storage_cleanup_audit_page_insert_guard', 'cleanup audit page guard failed'],
    ['storage_cleanup_audit_page_accept_guard', 'cleanup audit page acceptance guard failed'],
    ['storage_cleanup_revision_guard_insert', 'cleanup authorization revision guard failed']
  ];
  for (const [name, message] of guards) {
    const start = sql.indexOf('CREATE TRIGGER ' + name);
    assert.ok(start >= 0, name + ' must remain present');
    const body = sql.slice(start, sql.indexOf('\nEND;', start) + 5);
    assert.ok(body.includes("SELECT RAISE(ABORT,'" + message + "') WHERE NOT EXISTS"),
      name + ' must use D1-compatible RAISE/WHERE NOT EXISTS');
  }
  assert.equal((sql.match(/CREATE TRIGGER /g) || []).length, 24,
    'all three authorization guards and 21 dataset revision triggers must remain');
  const attrs = readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8');
  assert.match(attrs, /migrations\/\*\.sql text eol=lf/);
});


test('reviewed production release marker has a validated immutable source SHA and unique nonce', () => {
  const marker = readFileSync(new URL('../.github/production-release-v060.trigger',import.meta.url),'utf8');
  assert.match(marker, /^release=kentaurai-v0\.6\.0$/m);
  assert.match(marker, /^source_main=[a-f0-9]{40}$/m);
  assert.match(marker, /^release_nonce=\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/m);
  assert.match(releaseWorkflow, /branches:\s*\n\s*- main/);
  assert.match(releaseWorkflow, /- '\.github\/production-release-v060\.trigger'/);
  assert.match(releaseWorkflow, /git merge-base --is-ancestor/);
});


test('horse-card raw verification is optional marker-gated, exact-deployment scoped and follows deployment',()=>{
  const deploy=releaseWorkflow.indexOf('Deploy Worker');
  const health=releaseWorkflow.indexOf('Verify deployed public health endpoint and exact app version');
  const check=releaseWorkflow.indexOf('Verify private horse-card raw source parity when required');
  assert.ok(deploy>=0&&deploy<health&&health<check);
  assert.match(releaseWorkflow,/horse_card_verify=required/);
  assert.match(releaseWorkflow,/HORSE_CARD_VERIFY_CAPABILITY/);
  assert.match(releaseWorkflow,/randomBytes\(32\)/);
  assert.match(releaseWorkflow,/deployment_sha:process\.env\.GITHUB_SHA/);
  assert.match(releaseWorkflow,/v1\/diagnostics\/horse-cards/);
  assert.match(releaseWorkflow,/test "\$denied" = 401/);
});
