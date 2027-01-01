import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import { stableId } from '../src/ids.js';
import {
  getOfficialHorseSnapshotsAsOf,
  SNAPSHOT_PAGE_MAX_FACTS, syncOfficialSnapshotPage,
  syncOfficialSnapshotsFromSource,
  syncOnePendingOfficialSnapshotSource
} from '../src/import/official-snapshots.js';

const ZERO_COUNTS = Object.freeze({ horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0, skippedUnmapped: 0 });
const COUNT_FIELDS = Object.keys(ZERO_COUNTS);
const SNAPSHOT_INSERT = /INSERT OR IGNORE INTO (horse_profile_snapshots|horse_stat_snapshots|horse_record_snapshots|person_stat_snapshots|official_snapshot_observations)/;

function syntheticPayload() {
  return { races: [{ starts: [{
    horse: {
      id: 100, age: 4,
      record: { time: { minutes: 1, seconds: 14, tenths: 5 } },
      statistics: {
        life: { starts: 10, placement: { 1: 0 } },
        years: { 2026: { starts: 5, records: [{ time: { minutes: 1, seconds: 15 } }] } }
      },
      trainer: { id: 300, statistics: { years: { 2026: { starts: 20 } } } }
    },
    driver: { id: 200, statistics: { years: { 2026: { starts: 30 } } } }
  }] }] };
}

async function addSource(fixture, id, capturedAt, payload) {
  fixture.db.prepare(`INSERT INTO source_records
    (id,source_type,external_id,fetched_at,raw_object_key,quality_status)
    VALUES (?,'official_provider',?,?,?,'normalized_verified_subset')`)
    .run(id, `game:${id}`, capturedAt, id);
  await fixture.env.RAW_BUCKET.put(id, JSON.stringify(payload));
}

async function fixture(payload = syntheticPayload()) {
  const result = createTestEnv();
  result.db.exec(`
    INSERT INTO horses(id,canonical_name) VALUES('horse-a','Synthetic Horse');
    INSERT INTO horse_external_ids(horse_id,source_type,external_id) VALUES('horse-a','official','100');
    INSERT INTO drivers(id,canonical_name) VALUES('driver-a','Synthetic Driver');
    INSERT INTO driver_external_ids(driver_id,source_type,external_id) VALUES('driver-a','official','200');
    INSERT INTO trainers(id,canonical_name) VALUES('trainer-a','Synthetic Trainer');
    INSERT INTO trainer_external_ids(trainer_id,source_type,external_id) VALUES('trainer-a','official','300');
  `);
  await addSource(result, 'page-source', '2026-12-05T10:00:00Z', payload);
  return result;
}

function activateRevisionFence(db) {
  db.prepare(`INSERT INTO historical_recovery_runs
    (id,source_sha,phase,expected_epoch,started_epoch)
    VALUES ('synthetic-active-fence',?,'inventory',0,0)`).run('a'.repeat(40));
}

// D1 uses total_changes(), unlike node:sqlite's direct statement .changes.
// Keep this behavior local to these tests; the real migration triggers run.
function d1RuntimeMetadata(fixture, options = {}) {
  const original = fixture.env.DB;
  const writes = [];
  const mappings = [];
  const DB = {
    prepare(sql) {
      const statement = original.prepare(sql);
      const wrapper = {
        bind(...args) { statement.bind(...args); return wrapper; },
        async first() {
          if (/SELECT \w+_id AS id FROM \w+_external_ids/.test(sql)) mappings.push(sql);
          return statement.first();
        },
        all() { return statement.all(); },
        async run() {
          const table = SNAPSHOT_INSERT.exec(sql)?.[1];
          if (table && options.skipTable === table) return { success: true, meta: { changes: 2 } };
          const before = fixture.db.prepare('SELECT total_changes() AS n').get().n;
          const result = await statement.run();
          const changes = fixture.db.prepare('SELECT total_changes() AS n').get().n - before;
          if (table) writes.push({ table, changes });
          if (table) options.afterWrite?.(table);
          return { ...result, meta: table && Object.hasOwn(options, 'metadata') ? options.metadata : { ...result.meta, changes } };
        }
      };
      return wrapper;
    }
  };
  return { env: { ...fixture.env, DB }, writes, mappings };
}

async function finishPages(env, sourceId, { cursor = 0, counts = ZERO_COUNTS, maxFacts = 2 } = {}) {
  for (let step = 0; step < 100; step += 1) {
    const result = await syncOfficialSnapshotPage(env, sourceId, { cursor, counts, maxFacts });
    assert.ok(result.nextCursor >= cursor);
    if (result.done) return result;
    assert.ok(result.nextCursor > cursor && result.nextCursor - cursor <= maxFacts);
    cursor = result.nextCursor;
    counts = result.counts;
  }
  throw new Error('synthetic snapshot pages did not finish');
}

test('real revision fences and D1 total-change metadata preserve all snapshot families', async () => {
  const f = await fixture();
  activateRevisionFence(f.db);
  const runtime = d1RuntimeMetadata(f);
  const result = await syncOfficialSnapshotsFromSource(runtime.env, 'page-source');
  assert.equal(result.status, 'complete');
  assert.deepEqual(Object.fromEntries(COUNT_FIELDS.map(field => [field, result[field]])),
    { horseProfiles: 1, horseStats: 2, horseRecords: 2, personStats: 2, skippedUnmapped: 0 });
  assert.equal(runtime.writes.length, 14);
  assert.ok(runtime.writes.every(write => write.changes === 2), 'each insertion also advances the actual historical fence');
  assert.ok(f.db.prepare('SELECT revision FROM historical_recovery_epoch').get().revision >= 14);
  const stat = f.db.prepare("SELECT starts,wins,seconds,earnings_raw FROM horse_stat_snapshots WHERE snapshot_scope='life'").get();
  assert.deepEqual({ ...stat }, { starts: 10, wins: 0, seconds: null, earnings_raw: null });
});

test('the production partial-profile prefix and a lost page checkpoint replay exactly once', async () => {
  const f = await fixture();
  activateRevisionFence(f.db);
  let failOnce = true;
  const runtime = d1RuntimeMetadata(f, { afterWrite(table) {
    if (table === 'horse_profile_snapshots' && failOnce) {
      failOnce = false;
      throw new Error('official snapshot insert outcome is unknown');
    }
  } });
  await assert.rejects(syncOfficialSnapshotPage(runtime.env, 'page-source'), /insert outcome is unknown/);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_observations').get().n, 0);
  assert.deepEqual({ ...f.db.prepare('SELECT status,horse_profile_count FROM official_snapshot_source_sync').get() },
    { status: 'failed', horse_profile_count: 0 });

  const first = await syncOfficialSnapshotPage(runtime.env, 'page-source', { cursor: 0, counts: ZERO_COUNTS, maxFacts: 2 });
  assert.equal(first.done, false);
  assert.equal(first.nextCursor, 2);
  assert.deepEqual(first.counts, { ...ZERO_COUNTS, horseProfiles: 1, horseStats: 1 });
  const replay = await syncOfficialSnapshotPage(runtime.env, 'page-source', { cursor: 0, counts: ZERO_COUNTS, maxFacts: 2 });
  assert.deepEqual(replay, first, 'persisted facts do not double-increment replayed checkpoint counters');
  assert.equal((await getOfficialHorseSnapshotsAsOf(runtime.env, ['horse-a'], '2026-12-06T00:00:00Z')).get('horse-a').age, null);
  const result = await finishPages(runtime.env, 'page-source', { cursor: first.nextCursor, counts: first.counts });
  assert.equal(result.done, true);
  assert.deepEqual(result.counts, { horseProfiles: 1, horseStats: 2, horseRecords: 2, personStats: 2, skippedUnmapped: 0 });
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_observations').get().n, 7);
  assert.equal(f.db.prepare('SELECT status FROM official_snapshot_source_sync').get().status, 'complete');
  assert.equal((await getOfficialHorseSnapshotsAsOf(runtime.env, ['horse-a'], '2026-12-06T00:00:00Z')).get('horse-a').age.years, 4);
});

test('borrowed observations with triggered writes preserve original facts and new source provenance', async () => {
  const f = await fixture();
  await syncOfficialSnapshotsFromSource(f.env, 'page-source');
  await addSource(f, 'later-source', '2026-12-06T10:00:00Z', syntheticPayload());
  activateRevisionFence(f.db);
  const runtime = d1RuntimeMetadata(f);
  const result = await finishPages(runtime.env, 'later-source');
  assert.deepEqual(result.counts, { horseProfiles: 1, horseStats: 2, horseRecords: 2, personStats: 2, skippedUnmapped: 0 });
  assert.equal(runtime.writes.length, 7);
  assert.ok(runtime.writes.every(write => write.table === 'official_snapshot_observations' && write.changes === 2));
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM horse_profile_snapshots WHERE source_record_id='later-source'").get().n, 0);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_observations WHERE source_record_id='later-source' AND factual_changed=0").get().n, 7);
});

test('nonstandard change metadata requires matching persisted rows for both write types', async () => {
  for (const metadata of [{ changes: 3 }, {}, { changes: null }, { changes: 0 }]) {
    const f = await fixture({ races: [{ starts: [{ horse: { id: 100, age: 4 } }] }] });
    const runtime = d1RuntimeMetadata(f, { metadata });
    assert.equal((await syncOfficialSnapshotPage(runtime.env, 'page-source')).done, true);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_observations').get().n, 1);
  }
  for (const skipTable of ['horse_profile_snapshots', 'official_snapshot_observations']) {
    const f = await fixture({ races: [{ starts: [{ horse: { id: 100, age: 4 } }] }] });
    const runtime = d1RuntimeMetadata(f, { skipTable });
    await assert.rejects(syncOfficialSnapshotPage(runtime.env, 'page-source'), /write was ignored or conflicted/);
    assert.equal(f.db.prepare('SELECT status FROM official_snapshot_source_sync').get().status, 'failed');
  }
});

test('nonstandard metadata cannot hide conflicting snapshot identity or observation provenance', async () => {
  const f = await fixture({ races: [{ starts: [{ horse: { id: 100, age: 4 } }] }] });
  await addSource(f, 'other-source', '2026-12-04T10:00:00Z', {});
  f.db.prepare(`INSERT INTO horse_profile_snapshots(id,horse_id,observed_at,age_years,source_record_id)
    VALUES (?,'horse-a','2026-12-04T10:00:00Z',9,'other-source')`)
    .run(stableId('horse-profile-snapshot', 'horse-a', 'page-source'));
  const runtime = d1RuntimeMetadata(f, { metadata: { changes: 3 } });
  await assert.rejects(syncOfficialSnapshotPage(runtime.env, 'page-source'), /snapshot write was ignored or conflicted/);
  assert.equal(f.db.prepare('SELECT age_years FROM horse_profile_snapshots').get().age_years, 9);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_observations').get().n, 0);

  const g = await fixture({ races: [{ starts: [{ horse: { id: 100, age: 4 } }] }] });
  g.db.prepare(`INSERT INTO official_snapshot_observations
    (source_record_id,snapshot_family,entity_key,scope_key,observed_at,snapshot_id,factual_changed)
    VALUES ('page-source','horse_profile','horse-a','profile','2026-12-05T09:00:00Z','different-snapshot',0)`).run();
  await assert.rejects(syncOfficialSnapshotPage(d1RuntimeMetadata(g, { metadata: {} }).env, 'page-source'),
    /observation write was ignored or conflicted/);
  assert.equal(g.db.prepare('SELECT snapshot_id FROM official_snapshot_observations').get().snapshot_id, 'different-snapshot');
});

test('each page limits fact work and canonical lookups even for a 95-horse capture', async () => {
  const body = { races: [{ starts: Array.from({ length: 95 }, (_, index) => ({ horse: { id: 100 + index, age: 4 } })) }] };
  const f = await fixture(body);
  for (let index = 1; index < 95; index += 1) {
    f.db.prepare('INSERT INTO horses(id,canonical_name) VALUES (?,?)').run(`horse-${index}`, `Synthetic Horse ${index}`);
    f.db.prepare("INSERT INTO horse_external_ids(horse_id,source_type,external_id) VALUES (?,'official',?)")
      .run(`horse-${index}`, String(100 + index));
  }
  activateRevisionFence(f.db);
  const runtime = d1RuntimeMetadata(f);
  const before = f.d1Metrics.statements;
  const result = await syncOfficialSnapshotPage(runtime.env, 'page-source');
  assert.equal(result.done, false);
  assert.equal(result.nextCursor, 8);
  assert.equal(result.counts.horseProfiles, 8);
  assert.equal(runtime.mappings.length, 8, 'no pre-page lookup of the other 87 horses');
  assert.equal(runtime.writes.length, 16);
  assert.ok(f.d1Metrics.statements - before <= 58, 'eight facts plus bounded setup, replay checks and trigger-aware row verification');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_source_sync').get().n, 0, 'healthy incomplete pages are not failures or complete sources');
  assert.equal((await getOfficialHorseSnapshotsAsOf(runtime.env, ['horse-a'], '2026-12-06T00:00:00Z')).get('horse-a').age, null);
});

test('larger opt-in page remains bounded under D1 trigger-inclusive metadata', async () => {
  const starts=Array.from({length:95},(_,i)=>({horse:{id:100+i,age:4}}));
  const f=await fixture({races:[{starts}]});
  for(let i=1;i<95;i++){
    f.db.prepare('INSERT INTO horses(id,canonical_name) VALUES(?,?)').run('horse-'+i,'Synthetic Horse '+i);
    f.db.prepare("INSERT INTO horse_external_ids(horse_id,source_type,external_id) VALUES(?,'official',?)").run('horse-'+i,String(100+i));
  }
  activateRevisionFence(f.db);
  const runtime=d1RuntimeMetadata(f),before=f.d1Metrics.statements;
  const r=await syncOfficialSnapshotPage(runtime.env,'page-source',{maxFacts:SNAPSHOT_PAGE_MAX_FACTS});
  assert.equal(r.nextCursor,24);
  assert.equal(r.counts.horseProfiles,24);
  assert.equal(runtime.mappings.length,24);
  assert.equal(runtime.writes.length,48);
  assert.ok(f.d1Metrics.statements-before<=174,'bounded trigger-aware statement work');
  assert.equal(r.done,false);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_source_sync').get().n,0);
  const replay=await syncOfficialSnapshotPage(runtime.env,'page-source',{maxFacts:SNAPSHOT_PAGE_MAX_FACTS});
  assert.deepEqual(replay,r);
  const completed=await finishPages(runtime.env,'page-source',{cursor:r.nextCursor,counts:r.counts,maxFacts:SNAPSHOT_PAGE_MAX_FACTS});
  assert.equal(completed.counts.horseProfiles,95);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM official_snapshot_observations').get().n,95);
});

test('paged skipped counts retain unique-horse and per-person-year full-sync semantics', async () => {
  const body = syntheticPayload();
  body.races[0].starts.push({ horse: {
    id: 999,
    statistics: { life: { starts: 1 }, years: { 2025: { starts: 1 }, 2026: { starts: 2 } } },
    record: { time: { seconds: 20 } }
  }, driver: { id: 999, statistics: { years: { 2025: { starts: 1 }, 2026: { starts: 2 } } } } });
  const f = await fixture(body);
  const full = await syncOfficialSnapshotsFromSource(f.env, 'page-source');
  await addSource(f, 'paged-source', '2026-12-06T10:00:00Z', body);
  const paged = await finishPages(f.env, 'paged-source', { maxFacts: 1 });
  assert.deepEqual(paged.counts, Object.fromEntries(COUNT_FIELDS.map(field => [field, full[field]])));
  assert.equal(paged.counts.skippedUnmapped, 3, 'one missing horse across four facts plus two missing person-year facts');
  assert.deepEqual(ZERO_COUNTS, { horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0, skippedUnmapped: 0 });
});

test('a replay retains borrowed observations when intervening older captures change the newest prior base', async () => {
  const body = syntheticPayload();
  const f = await fixture(body);
  f.db.prepare("UPDATE source_records SET fetched_at='2026-12-01T10:00:00Z' WHERE id='page-source'").run();
  await syncOfficialSnapshotsFromSource(f.env, 'page-source');
  await addSource(f, 'target-source', '2026-12-04T10:00:00Z', body);
  // Persist the whole page, then simulate losing the caller's checkpoint.
  const before = await syncOfficialSnapshotPage(f.env, 'target-source', { maxFacts: 6 });
  assert.equal(before.done, false);
  const originalObservations = f.db.prepare(`SELECT snapshot_family,entity_key,scope_key,snapshot_id
    FROM official_snapshot_observations WHERE source_record_id='target-source'
    ORDER BY snapshot_family,entity_key,scope_key`).all();
  const changed = structuredClone(body);
  const horse = changed.races[0].starts[0].horse;
  horse.age = 6;
  horse.statistics.life.starts = 15;
  horse.statistics.years[2026].starts = 8;
  horse.record.time.seconds = 13;
  horse.statistics.years[2026].records[0].time.seconds = 14;
  changed.races[0].starts[0].driver.statistics.years[2026].starts = 40;
  horse.trainer.statistics.years[2026].starts = 25;
  await addSource(f, 'intervening-change', '2026-12-02T10:00:00Z', changed);
  await syncOfficialSnapshotsFromSource(f.env, 'intervening-change');
  await addSource(f, 'intervening-return', '2026-12-03T10:00:00Z', body);
  await syncOfficialSnapshotsFromSource(f.env, 'intervening-return');

  const replay = await syncOfficialSnapshotPage(f.env, 'target-source', { maxFacts: 6 });
  assert.deepEqual(replay, before);
  assert.deepEqual(f.db.prepare(`SELECT snapshot_family,entity_key,scope_key,snapshot_id
    FROM official_snapshot_observations WHERE source_record_id='target-source'
    ORDER BY snapshot_family,entity_key,scope_key`).all(), originalObservations);
  const done = await finishPages(f.env, 'target-source', { cursor: replay.nextCursor, counts: replay.counts });
  assert.equal(done.done, true);
  assert.equal(done.counts.personStats, 2);
});

test('malformed page inputs and inconsistent cursor counters fail closed', async () => {
  const f = await fixture();
  for (const options of [
    { cursor: -1 }, { maxFacts: 0 }, { maxFacts: SNAPSHOT_PAGE_MAX_FACTS + 1 }, { cursor: 1 },
    { counts: { ...ZERO_COUNTS, horseProfiles: '0' } },
    { counts: { ...ZERO_COUNTS, extra: 0 } },
    { counts: { ...ZERO_COUNTS, horseProfiles: 1 } },
    { cursor: 8, counts: ZERO_COUNTS },
    { cursor: 1, counts: ZERO_COUNTS },
    { cursor: 1, counts: { ...ZERO_COUNTS, horseStats: 1 } }
  ]) await assert.rejects(syncOfficialSnapshotPage(f.env, 'page-source', options), /official snapshot page/);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 0);
});

test('completion verifies the entire representation and completed reuse reads no raw object', async () => {
  const f = await fixture();
  const result = await finishPages(f.env, 'page-source');
  const noRaw = { ...f.env, RAW_BUCKET: { get() { throw new Error('raw must not be reread for verified reuse'); } } };
  const replay = await syncOfficialSnapshotPage(noRaw, 'page-source', { cursor: result.nextCursor, counts: result.counts });
  assert.equal(replay.done, true);
  assert.equal(replay.reused, true);
  assert.equal(replay.nextCursor, result.nextCursor);
  assert.deepEqual(replay.counts, result.counts);
  f.db.prepare('UPDATE official_snapshot_source_sync SET horse_profile_count=horse_profile_count+1').run();
  await assert.rejects(syncOfficialSnapshotPage(noRaw, 'page-source'), /source representation count mismatch/);

  const g = await fixture();
  g.db.exec(`INSERT INTO horses(id,canonical_name) VALUES('extra-horse','Synthetic Extra');
    INSERT INTO horse_profile_snapshots(id,horse_id,observed_at,age_years,source_record_id)
    VALUES('extra-profile','extra-horse','2026-12-05T10:00:00Z',4,'page-source');`);
  await assert.rejects(finishPages(g.env, 'page-source'), /source representation count mismatch/);
  assert.equal(g.db.prepare('SELECT status FROM official_snapshot_source_sync').get().status, 'failed');
});

test('automatic snapshot promotion leaves running and failed V75 recovery sources to their owner', async () => {
  for (const options of [{}, { minFetchedAt: '2026-12-01T00:00:00Z' }]) {
    const f = await fixture();
    await addSource(f, 'failed-source', '2026-12-06T10:00:00Z', syntheticPayload());
    await addSource(f, 'ordinary-source', '2026-12-07T10:00:00Z', syntheticPayload());
    for (const [status, source] of [['running', 'page-source'], ['failed', 'failed-source']]) {
      f.db.prepare(`INSERT INTO v75_backfill_jobs
        (id,start_date,end_date,next_date,status,game_source_record_id)
        VALUES (?,'2026-11-28','2026-12-08','2026-12-05',?,?)`).run(`recovery-${status}`, status, source);
    }
    const result = await syncOnePendingOfficialSnapshotSource(f.env, options);
    assert.equal(result.sourceRecordId, 'ordinary-source');
    assert.equal((await syncOnePendingOfficialSnapshotSource(f.env, options)).status, 'idle');
    f.db.prepare("UPDATE v75_backfill_jobs SET status='completed' WHERE status='running'").run();
    assert.equal((await syncOnePendingOfficialSnapshotSource(f.env, options)).sourceRecordId, 'page-source');
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_source_sync WHERE source_record_id='failed-source'").get().n, 0);
  }
});
