import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv } from './helpers/d1.js';
import {
  collectOfficialSnapshotFacts,
  getOfficialHorseSnapshotsAsOf,
  getOfficialPersonAnnualSnapshotsAsOf,
  parseOfficialRecord,
  syncOfficialSnapshotsFromSource,
  syncOnePendingOfficialSnapshotSource
} from '../src/import/official-snapshots.js';
import { planOfficialSnapshotCleanup } from '../src/storage-cleanup-plans.js';

function seedEntities(db) {
  db.prepare("INSERT INTO horses (id, canonical_name) VALUES ('horse-a','Synthetic Horse')").run();
  db.prepare("INSERT INTO horse_external_ids (horse_id, source_type, external_id) VALUES ('horse-a','official','100')").run();
  db.prepare("INSERT INTO drivers (id, canonical_name) VALUES ('driver-a','Synthetic Driver')").run();
  db.prepare("INSERT INTO driver_external_ids (driver_id, source_type, external_id) VALUES ('driver-a','official','200')").run();
  db.prepare("INSERT INTO trainers (id, canonical_name) VALUES ('trainer-a','Synthetic Trainer')").run();
  db.prepare("INSERT INTO trainer_external_ids (trainer_id, source_type, external_id) VALUES ('trainer-a','official','300')").run();
}

function addSource(db, id, fetchedAt, key) {
  db.prepare("INSERT INTO source_records (id, source_type, external_id, fetched_at, raw_object_key, quality_status) VALUES (?, 'official_provider', ?, ?, ?, 'normalized_verified_subset')")
    .run(id, `game:${id}`, fetchedAt, key);
}

async function putPayload(env, key, payload) {
  await env.RAW_BUCKET.put(key, JSON.stringify(payload), { httpMetadata: { contentType: 'application/json' } });
}

function payload({ age = 4, lifeStarts = 10, yearStarts = 6, recordSeconds = 14 } = {}) {
  return {
    races: [{
      id: 'synthetic-race',
      starts: [{
        horse: {
          id: 100,
          name: 'Synthetic Horse',
          age,
          record: { code: 'aM', startMethod: 'auto', distance: 'medium', time: { minutes: 1, seconds: recordSeconds, tenths: 5 } },
          trainer: {
            id: 300,
            firstName: 'Synthetic',
            lastName: 'Trainer',
            statistics: { years: { 2026: { starts: 80, earnings: 900000, placement: { 1: 12, 2: 9, 3: 8 }, winPercentage: 1500 } } }
          },
          statistics: {
            years: {
              2026: {
                starts: yearStarts,
                earnings: 123400,
                placement: { 1: 2, 2: 1, 3: 0 },
                records: [{ code: 'aM', startMethod: 'auto', distance: 'medium', time: { minutes: 1, seconds: recordSeconds, tenths: 5 }, place: 1 }]
              }
            },
            life: {
              starts: lifeStarts,
              earnings: 456700,
              placement: { 1: 3, 2: 2, 3: 1 },
              records: [],
              winPercentage: 3000,
              placePercentage: 6000,
              earningsPerStart: 45670,
              startPoints: 1200
            }
          }
        },
        driver: {
          id: 200,
          firstName: 'Synthetic',
          lastName: 'Driver',
          statistics: { years: { 2026: { starts: 100, earnings: 1000000, placement: { 1: 20, 2: 15, 3: 10 }, winPercentage: 2000 } } }
        }
      }]
    }]
  };
}

test('A4 parser preserves partial records and null separately from zero', () => {
  const record = parseOfficialRecord({ startMethod: 'auto', time: { minutes: 1 } });
  assert.deepEqual(record, {
    code: null,
    startMethod: 'auto',
    distanceGroup: null,
    timeMinutes: 1,
    timeSeconds: null,
    timeTenths: null,
    place: null
  });
  const facts = collectOfficialSnapshotFacts({
    races: [{ starts: [{ horse: { id: 100, statistics: { life: { starts: 0, placement: { 1: 0 } } } } }] }]
  });
  const life = facts.horseStats.get('100|life');
  assert.equal(life.starts, 0);
  assert.equal(life.wins, 0);
  assert.equal(life.seconds, null);
  assert.equal(life.earningsRaw, null);
});

test('A4 source replay is idempotent and never infers horse birth year from observed age', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-old', '2026-09-10T10:00:00Z', 'old');
  await putPayload(env, 'old', payload());

  const first = await syncOfficialSnapshotsFromSource(env, 'source-old');
  assert.equal(first.status, 'complete');
  assert.equal(first.reused, false);
  const counts = {
    profile: db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n,
    stats: db.prepare('SELECT COUNT(*) AS n FROM horse_stat_snapshots').get().n,
    records: db.prepare('SELECT COUNT(*) AS n FROM horse_record_snapshots').get().n,
    persons: db.prepare('SELECT COUNT(*) AS n FROM person_stat_snapshots').get().n
  };
  const second = await syncOfficialSnapshotsFromSource(env, 'source-old');
  assert.equal(second.reused, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, counts.profile);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_stat_snapshots').get().n, counts.stats);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_record_snapshots').get().n, counts.records);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM person_stat_snapshots').get().n, counts.persons);
  assert.equal(db.prepare("SELECT birth_year FROM horses WHERE id='horse-a'").get().birth_year, null);
});

test('A4 as-of reads exclude future observations and preserve changed source snapshots', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-old', '2026-09-10T10:00:00Z', 'old');
  addSource(db, 'source-new', '2026-09-12T10:00:00Z', 'new');
  await putPayload(env, 'old', payload({ age: 4, lifeStarts: 10, yearStarts: 6, recordSeconds: 14 }));
  await putPayload(env, 'new', payload({ age: 5, lifeStarts: 12, yearStarts: 8, recordSeconds: 12 }));
  await syncOfficialSnapshotsFromSource(env, 'source-old');
  await syncOfficialSnapshotsFromSource(env, 'source-new');

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 2, 'both source snapshots must be retained');
  let snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-11T00:00:00Z');
  let horse = snapshots.get('horse-a');
  assert.equal(horse.age.years, 4);
  assert.equal(horse.officialStatistics.life.starts, 10);
  assert.equal(horse.currentRecord.time.seconds, 14);
  assert.equal(horse.age.sourceRecordId, 'source-old');

  snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-13T00:00:00Z');
  horse = snapshots.get('horse-a');
  assert.equal(horse.age.years, 5);
  assert.equal(horse.officialStatistics.life.starts, 12);
  assert.equal(horse.currentRecord.time.seconds, 12);
  assert.equal(horse.age.sourceRecordId, 'source-new');

  let persons = await getOfficialPersonAnnualSnapshotsAsOf(env, 'driver', ['driver-a'], '2026-09-11T00:00:00Z');
  assert.equal(persons.get('driver-a').starts, 100);
  assert.equal(persons.get('driver-a').sourceRecordId, 'source-old');
  persons = await getOfficialPersonAnnualSnapshotsAsOf(env, 'trainer', ['trainer-a'], '2026-09-13T00:00:00Z');
  assert.equal(persons.get('trainer-a').starts, 80);
  assert.equal(persons.get('trainer-a').sourceRecordId, 'source-new');
});

test('A4 as-of reads compare instants correctly across timezone offsets', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-offset', '2026-09-10T12:30:00+02:00', 'offset');
  await putPayload(env, 'offset', payload({ age: 6 }));
  await syncOfficialSnapshotsFromSource(env, 'source-offset');

  let snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-10T10:15:00Z');
  assert.equal(snapshots.get('horse-a').age, null);
  snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-10T10:45:00Z');
  assert.equal(snapshots.get('horse-a').age.years, 6);
});

test('A4 coverage comparison counts only granular results known by the selected as-of', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-old', '2026-09-10T10:00:00Z', 'old');
  await putPayload(env, 'old', payload({ lifeStarts: 10 }));
  await syncOfficialSnapshotsFromSource(env, 'source-old');

  db.prepare("INSERT INTO tracks (id, canonical_name) VALUES ('track-a','Synthetic Track')").run();
  db.prepare("INSERT INTO races (id, track_id, race_date, race_number) VALUES ('race-a','track-a','2026-09-01',1)").run();
  db.prepare("INSERT INTO race_entries (id, race_id, horse_id, start_number, scratched) VALUES ('entry-a','race-a','horse-a',1,0)").run();
  addSource(db, 'result-source', '2026-09-11T10:00:00Z', 'result');
  db.prepare("INSERT INTO race_results (race_entry_id, placing, result_status, source_record_id) VALUES ('entry-a',1,'official','result-source')").run();

  let snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-11T09:00:00Z');
  assert.deepEqual(snapshots.get('horse-a').coverage, {
    ownKnownStarts: 0, officialLifeStarts: 10, gap: 10, ratio: 0, status: 'partial'
  });
  snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-11T11:00:00Z');
  assert.deepEqual(snapshots.get('horse-a').coverage, {
    ownKnownStarts: 1, officialLifeStarts: 10, gap: 9, ratio: 0.1, status: 'partial'
  });
});

test('A4 conflicting duplicate facts in one source fail closed and are recorded as failed', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-conflict', '2026-09-10T10:00:00Z', 'conflict');
  const conflicting = {
    races: [
      { starts: [{ horse: { id: 100, age: 4 } }] },
      { starts: [{ horse: { id: 100, age: 5 } }] }
    ]
  };
  await putPayload(env, 'conflict', conflicting);
  await assert.rejects(() => syncOfficialSnapshotsFromSource(env, 'source-conflict'), /conflicting horse age/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 0);
  const sync = db.prepare("SELECT status, error_message FROM official_snapshot_source_sync WHERE source_record_id='source-conflict'").get();
  assert.equal(sync.status, 'failed');
  assert.match(sync.error_message, /conflicting horse age/);
});

test('automatic official snapshot promotion ignores old normalized backlog outside the recent window', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'snapshot-old-backlog', '2026-09-01T10:00:00Z', 'snapshot-old-backlog');
  addSource(db, 'snapshot-recent', '2026-09-12T10:00:00Z', 'snapshot-recent');
  addSource(db, 'snapshot-recent-newer', '2026-09-13T10:00:00Z', 'snapshot-recent-newer');
  await putPayload(env, 'snapshot-old-backlog', payload({ age:3 }));
  await putPayload(env, 'snapshot-recent', payload({ age:5 }));
  await putPayload(env, 'snapshot-recent-newer', payload({ age:6 }));

  const result = await syncOnePendingOfficialSnapshotSource(env, { minFetchedAt:'2026-09-10T00:00:00Z' });
  assert.equal(result.sourceRecordId, 'snapshot-recent', 'recent snapshot promotion remains chronological');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_source_sync WHERE source_record_id='snapshot-recent'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_source_sync WHERE source_record_id='snapshot-old-backlog'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_source_sync WHERE source_record_id='snapshot-recent-newer'").get().n, 0);
});

test('A4 as-of readers ignore rows from a failed source sync', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'source-failed', '2026-09-10T10:00:00Z', 'unused');
  db.prepare("INSERT INTO horse_profile_snapshots (id, horse_id, observed_at, age_years, source_record_id) VALUES ('profile-failed','horse-a','2026-09-10T10:00:00Z',9,'source-failed')").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status,horse_profile_count,error_message) VALUES ('source-failed','failed',1,'synthetic write failure')").run();

  const snapshots = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-11T00:00:00Z');
  assert.equal(snapshots.get('horse-a').age, null);
});

test('A4 horse as-of reader returns every requested ID across the D1 parameter boundary', async () => {
  const { db, env } = createTestEnv();
  addSource(db, 'bulk-before', '2026-09-10T10:00:00Z', 'bulk-before');
  addSource(db, 'bulk-after', '2026-09-12T10:00:00Z', 'bulk-after');
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status,horse_profile_count) VALUES ('bulk-before','complete',127)").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status,horse_profile_count) VALUES ('bulk-after','complete',1)").run();
  const ids = [];
  for (let index = 1; index <= 128; index += 1) {
    const id = `bulk-horse-${index}`;
    ids.push(id);
    db.prepare('INSERT INTO horses (id,canonical_name) VALUES (?,?)').run(id, `Bulk Horse ${index}`);
    if (index < 128) db.prepare('INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id) VALUES (?,?,?,?,?)')
      .run(`bulk-profile-${index}`, id, '2026-09-10T10:00:00Z', index, 'bulk-before');
  }
  db.prepare("INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id) VALUES ('bulk-profile-future','bulk-horse-1','2026-09-12T10:00:00Z',99,'bulk-after')").run();

  const snapshots = await getOfficialHorseSnapshotsAsOf(env, [...ids, ids[0]], '2026-09-11T00:00:00Z');
  assert.equal(snapshots.size, 128);
  assert.deepEqual([...snapshots.keys()], ids);
  assert.equal(snapshots.get('bulk-horse-1').age.years, 1);
  assert.equal(snapshots.get('bulk-horse-127').age.years, 127);
  assert.equal(snapshots.get('bulk-horse-128').age, null);
  assert.equal([...snapshots.keys()].filter((id) => id === 'bulk-horse-1').length, 1);
});

test('A4 person as-of reader returns every requested ID across the D1 parameter boundary', async () => {
  const { db, env } = createTestEnv();
  addSource(db, 'bulk-person-before', '2026-09-10T10:00:00Z', 'bulk-person-before');
  addSource(db, 'bulk-person-after', '2026-09-12T10:00:00Z', 'bulk-person-after');
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status,person_stat_count) VALUES ('bulk-person-before','complete',127)").run();
  db.prepare("INSERT INTO official_snapshot_source_sync (source_record_id,status,person_stat_count) VALUES ('bulk-person-after','complete',1)").run();
  const ids = [];
  for (let index = 1; index <= 128; index += 1) {
    const id = `bulk-driver-${index}`;
    ids.push(id);
    db.prepare('INSERT INTO drivers (id,canonical_name) VALUES (?,?)').run(id, `Bulk Driver ${index}`);
    if (index < 128) db.prepare(`INSERT INTO person_stat_snapshots
      (id,person_type,person_id,observed_at,stat_year,starts,wins,seconds,thirds,source_record_id)
      VALUES (?,'driver',?,'2026-09-10T10:00:00Z',2026,?,?,0,0,'bulk-person-before')`)
      .run(`bulk-person-stat-${index}`, id, index, index === 1 ? 1 : 0);
  }
  db.prepare(`INSERT INTO person_stat_snapshots
    (id,person_type,person_id,observed_at,stat_year,starts,wins,seconds,thirds,source_record_id)
    VALUES ('bulk-person-stat-future','driver','bulk-driver-1','2026-09-12T10:00:00Z',2026,999,999,0,0,'bulk-person-after')`).run();

  const snapshots = await getOfficialPersonAnnualSnapshotsAsOf(env, 'driver', [...ids, ids[0]], '2026-09-11T00:00:00Z');
  assert.equal(snapshots.size, 128);
  assert.deepEqual([...snapshots.keys()], ids);
  assert.equal(snapshots.get('bulk-driver-1').starts, 1);
  assert.equal(snapshots.get('bulk-driver-127').starts, 127);
  assert.equal(snapshots.get('bulk-driver-128'), null);
  assert.equal([...snapshots.keys()].filter((id) => id === 'bulk-driver-1').length, 1);
});

test('identical factual observations reuse change-points while retaining source provenance', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  for (const [id, date] of [['same-a','2026-09-10T10:00:00Z'],['same-b','2026-09-11T10:00:00Z']]) {
    addSource(db, id, date, id);
    await putPayload(env, id, payload());
    await syncOfficialSnapshotsFromSource(env, id);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_stat_snapshots').get().n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM person_stat_snapshots').get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_observations WHERE source_record_id='same-b' AND factual_changed=0").get().n, 7);
  const current = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-12T00:00:00Z');
  assert.equal(current.get('horse-a').age.sourceRecordId, 'same-b');
});

test('same-time identical snapshot observations use stable source-id provenance ordering', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  for (const id of ['tie-a','tie-z']) {
    addSource(db, id, '2026-09-10T10:00:00Z', id);
    await putPayload(env, id, payload({ age: 4 }));
    await syncOfficialSnapshotsFromSource(env, id);
  }

  const horse = (await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-10T11:00:00Z')).get('horse-a');
  assert.equal(horse.age.years, 4);
  assert.equal(horse.age.sourceRecordId, 'tie-z');

  const driver = (await getOfficialPersonAnnualSnapshotsAsOf(
    env, 'driver', ['driver-a'], '2026-09-10T11:00:00Z'
  )).get('driver-a');
  assert.equal(driver.sourceRecordId, 'tie-z');
});

test('A to B to A creates three sequential change-points and preserves null/value transitions', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  const cases = [
    ['state-a1','2026-09-10T10:00:00Z',4,1200],
    ['state-b','2026-09-11T10:00:00Z',5,null],
    ['state-a2','2026-09-12T10:00:00Z',4,1200]
  ];
  for (const [id, date, age, startPoints] of cases) {
    addSource(db, id, date, id);
    const body = payload({ age });
    body.races[0].starts[0].horse.statistics.life.startPoints = startPoints;
    await putPayload(env, id, body);
    await syncOfficialSnapshotsFromSource(env, id);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 3);
  assert.deepEqual(db.prepare("SELECT start_points FROM horse_stat_snapshots WHERE snapshot_scope='life' ORDER BY observed_at").all().map((row) => row.start_points), [1200, null, 1200]);
});

test('snapshot cleanup dry-run removes only sequential repeats and mutates nothing', async () => {
  const { db, env } = createTestEnv();
  db.prepare("INSERT INTO horses (id,canonical_name) VALUES ('cleanup-horse','Cleanup Horse')").run();
  for (let index = 0; index < 6; index += 1) {
    const source = `cleanup-source-${index}`;
    addSource(db, source, `2026-09-${10 + index}T10:00:00Z`, source);
    db.prepare('INSERT INTO horse_profile_snapshots (id,horse_id,observed_at,age_years,source_record_id) VALUES (?,?,?,?,?)')
      .run(`cleanup-${index}`, 'cleanup-horse', `2026-09-${10 + index}T10:00:00Z`, [4,4,4,5,5,4][index], source);
  }
  const first = await planOfficialSnapshotCleanup(env, { family: 'horse_profile', limit: 20 });
  const second = await planOfficialSnapshotCleanup(env, { family: 'horse_profile', limit: 20 });
  assert.deepEqual(first, second);
  assert.equal(first.rowsRetained, 3);
  assert.equal(first.rowsRemovable, 3);
  assert.equal(JSON.stringify(first).includes('cleanup-'), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM horse_profile_snapshots').get().n, 6);
});


test('snapshot as-of observation join has a dedicated snapshot lookup index', () => {
  const { db } = createTestEnv();
  const index = db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_official_snapshot_observations_snapshot_lookup'").get();
  assert.match(index.sql, /official_snapshot_observations\(snapshot_family, snapshot_id, observed_at DESC, source_record_id DESC\)/);

  const plan = db.prepare(`
    EXPLAIN QUERY PLAN
    SELECT hps.id
    FROM horse_profile_snapshots hps
    LEFT JOIN official_snapshot_observations oso
      ON oso.snapshot_family='horse_profile' AND oso.snapshot_id=hps.id
    WHERE hps.horse_id=?
  `).all('synthetic-horse');
  assert.match(JSON.stringify(plan), /idx_official_snapshot_observations_snapshot_lookup/);
});


test('legacy base snapshots remain visible before a later identical observation reuses them', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'legacy-base-source', '2026-09-10T10:00:00Z', 'legacy-base');
  db.prepare(`
    INSERT INTO official_snapshot_source_sync
      (source_record_id,status,horse_profile_count,horse_stat_count,horse_record_count,person_stat_count)
    VALUES ('legacy-base-source','complete',1,1,1,1)
  `).run();
  db.prepare(`
    INSERT INTO horse_profile_snapshots
      (id,horse_id,observed_at,age_years,source_record_id)
    VALUES ('legacy-profile','horse-a','2026-09-10T10:00:00Z',4,'legacy-base-source')
  `).run();
  db.prepare(`
    INSERT INTO horse_stat_snapshots
      (id,horse_id,observed_at,snapshot_scope,stat_year,starts,earnings_raw,wins,seconds,thirds,
       win_percentage_raw,place_percentage_raw,earnings_per_start_raw,start_points,source_record_id)
    VALUES (
      'legacy-life','horse-a','2026-09-10T10:00:00Z','life',NULL,10,456700,3,2,1,
      3000,6000,45670,1200,'legacy-base-source'
    )
  `).run();
  db.prepare(`
    INSERT INTO horse_record_snapshots
      (id,horse_id,observed_at,record_scope,stat_year,record_ordinal,code,start_method,distance_group,
       time_minutes,time_seconds,time_tenths,place,source_record_id)
    VALUES (
      'legacy-current','horse-a','2026-09-10T10:00:00Z','current',NULL,0,'aM','auto','medium',
      1,14,5,NULL,'legacy-base-source'
    )
  `).run();
  db.prepare(`
    INSERT INTO person_stat_snapshots
      (id,person_type,person_id,observed_at,stat_year,starts,earnings_raw,wins,seconds,thirds,
       win_percentage_raw,source_record_id)
    VALUES (
      'legacy-driver','driver','driver-a','2026-09-10T10:00:00Z',2026,100,1000000,20,15,10,
      2000,'legacy-base-source'
    )
  `).run();

  addSource(db, 'same-later-source', '2026-09-12T10:00:00Z', 'same-later');
  await putPayload(env, 'same-later', payload());
  await syncOfficialSnapshotsFromSource(env, 'same-later-source');

  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_observations WHERE source_record_id='legacy-base-source'").get().n,
    0,
    'the regression must exercise a pre-observation legacy base source'
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM official_snapshot_observations WHERE source_record_id='same-later-source' AND factual_changed=0").get().n,
    4
  );

  const before = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-11T00:00:00Z');
  const beforeHorse = before.get('horse-a');
  assert.equal(beforeHorse.age.sourceRecordId, 'legacy-base-source');
  assert.equal(beforeHorse.officialStatistics.life.sourceRecordId, 'legacy-base-source');
  assert.equal(beforeHorse.currentRecord.sourceRecordId, 'legacy-base-source');

  const beforeDriver = await getOfficialPersonAnnualSnapshotsAsOf(
    env, 'driver', ['driver-a'], '2026-09-11T00:00:00Z', 2026
  );
  assert.equal(beforeDriver.get('driver-a').sourceRecordId, 'legacy-base-source');

  const after = await getOfficialHorseSnapshotsAsOf(env, ['horse-a'], '2026-09-13T00:00:00Z');
  const afterHorse = after.get('horse-a');
  assert.equal(afterHorse.age.sourceRecordId, 'same-later-source');
  assert.equal(afterHorse.officialStatistics.life.sourceRecordId, 'same-later-source');
  assert.equal(afterHorse.currentRecord.sourceRecordId, 'same-later-source');

  const afterDriver = await getOfficialPersonAnnualSnapshotsAsOf(
    env, 'driver', ['driver-a'], '2026-09-13T00:00:00Z', 2026
  );
  assert.equal(afterDriver.get('driver-a').sourceRecordId, 'same-later-source');
});


test('colliding normalized source IDs cannot silently reuse another source snapshot', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  // Distinct immutable source IDs produce the same canonical snapshot ID.
  addSource(db, 'synthetic.source', '2026-09-10T10:00:00Z', 'collision-a');
  addSource(db, 'synthetic_source', '2026-09-11T10:00:00Z', 'collision-b');
  await putPayload(env, 'collision-a', payload({ age: 4 }));
  await putPayload(env, 'collision-b', payload({ age: 5 }));
  assert.equal((await syncOfficialSnapshotsFromSource(env, 'synthetic.source')).status, 'complete');
  await assert.rejects(() => syncOfficialSnapshotsFromSource(env, 'synthetic_source'),
    /official snapshot write was ignored or conflicted/);
  const row = db.prepare("SELECT age_years,source_record_id FROM horse_profile_snapshots WHERE horse_id='horse-a'").get();
  assert.equal(row.age_years, 4);
  assert.equal(row.source_record_id, 'synthetic.source');
  assert.equal(db.prepare("SELECT status FROM official_snapshot_source_sync WHERE source_record_id='synthetic_source'").get().status, 'failed');
});

test('complete source cannot be silently reused if recorded source counts are wrong', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'count-source', '2026-09-10T10:00:00Z', 'count-raw');
  await putPayload(env, 'count-raw', payload());
  const result = await syncOfficialSnapshotsFromSource(env, 'count-source');
  assert.equal(result.status,'complete');
  const observedCount = db.prepare("SELECT horse_profile_count AS count FROM official_snapshot_source_sync WHERE source_record_id='count-source'").get().count;
  db.prepare("UPDATE official_snapshot_source_sync SET horse_profile_count=horse_profile_count+1 WHERE source_record_id='count-source'").run();
  await assert.rejects(() => syncOfficialSnapshotsFromSource(env, 'count-source'),
    /official snapshot source representation count mismatch: horse_profile/);
  assert.equal(db.prepare("SELECT status FROM official_snapshot_source_sync WHERE source_record_id='count-source'").get().status,'complete');
  assert.equal(db.prepare("SELECT horse_profile_count AS count FROM official_snapshot_source_sync WHERE source_record_id='count-source'").get().count, observedCount+1);
});

test('idempotent retry from failed sync safely reuses matching partial snapshots', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  addSource(db, 'partial-source', '2026-09-10T10:00:00Z', 'partial-raw');
  await putPayload(env, 'partial-raw', payload());
  assert.equal((await syncOfficialSnapshotsFromSource(env, 'partial-source')).status, 'complete');
  // Mark failed to simulate recovery after the facts were successfully stored.
  db.prepare("UPDATE official_snapshot_source_sync SET status='failed' WHERE source_record_id='partial-source'").run();
  assert.equal((await syncOfficialSnapshotsFromSource(env, 'partial-source')).status,'complete');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM horse_profile_snapshots WHERE source_record_id='partial-source'").get().n,1);
});

test('horse as-of reads use target indexes before observation and source lookup', async () => {
  const { db, env } = createTestEnv();
  seedEntities(db);
  const plans=[];
  const original=env.DB;
  const wrapped={...env,DB:{prepare(sql){const stmt=original.prepare(sql);return {bind(...args){const bound=stmt.bind(...args);return {all(){plans.push({sql,plan:db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args)});return bound.all();}};}};}}};
  await getOfficialHorseSnapshotsAsOf(wrapped,['horse-a'],'2026-09-11T00:00:00Z',{includePreviousYear:true});
  for (const family of ['profile','stat','record']) {
    const item=plans.find(x=>x.sql.includes('FROM horse_'+family+'_snapshots'));
    assert.ok(item);
    const plan=item.plan.map(x=>x.detail).join('\n');
    assert.match(plan,new RegExp('SEARCH .*idx_horse_'+family+'_snapshots_asof'));
    assert.match(plan,/SEARCH .*idx_official_snapshot_observations_snapshot_lookup/);
    assert.doesNotMatch(plan,/SCAN (?:oso|os|sr)(?:\s|$)/);
  }
});
