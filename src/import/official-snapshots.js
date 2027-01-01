import { stableId } from '../ids.js';

const SOURCE_TYPE = 'official_provider';
const EXTERNAL_SOURCE = 'official';
const NORMALIZED_QUALITY = 'normalized_verified_subset';
const SNAPSHOT_QUALITY = 'verified_official_snapshot';

function maybeText(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text || null;
}

function participantExternalId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric <= 0) return null;
  return text;
}

function optionalInteger(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value == null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max} when present`);
  }
  return value;
}

function yearNumber(value, label) {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 1800 || year > 2200) throw new Error(`${label} must be a four-digit year`);
  return year;
}

function placement(block, place) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return null;
  return optionalInteger(block[String(place)] ?? block[place], `placement.${place}`);
}

function hasAnyValue(object) {
  return Object.values(object).some((value) => value != null);
}

export function parseOfficialRecord(value, label = 'official record') {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object when present`);
  const time = value.time == null ? null : value.time;
  if (time != null && (typeof time !== 'object' || Array.isArray(time))) throw new Error(`${label}.time must be an object when present`);
  const record = {
    code: maybeText(value.code),
    startMethod: maybeText(value.startMethod),
    distanceGroup: maybeText(value.distance),
    timeMinutes: optionalInteger(time?.minutes, `${label}.time.minutes`),
    timeSeconds: optionalInteger(time?.seconds, `${label}.time.seconds`, { min: 0, max: 59 }),
    timeTenths: optionalInteger(time?.tenths, `${label}.time.tenths`, { min: 0, max: 9 }),
    place: optionalInteger(value.place, `${label}.place`)
  };
  return hasAnyValue(record) ? record : null;
}

export function parseHorseAggregate(value, label = 'horse statistics') {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object when present`);
  const aggregate = {
    starts: optionalInteger(value.starts, `${label}.starts`),
    earningsRaw: optionalInteger(value.earnings, `${label}.earnings`),
    wins: placement(value.placement, 1),
    seconds: placement(value.placement, 2),
    thirds: placement(value.placement, 3),
    winPercentageRaw: optionalInteger(value.winPercentage, `${label}.winPercentage`),
    placePercentageRaw: optionalInteger(value.placePercentage, `${label}.placePercentage`),
    earningsPerStartRaw: optionalInteger(value.earningsPerStart, `${label}.earningsPerStart`),
    startPoints: optionalInteger(value.startPoints, `${label}.startPoints`)
  };
  return hasAnyValue(aggregate) ? aggregate : null;
}

export function parsePersonAnnualAggregate(value, label = 'person statistics') {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object when present`);
  const aggregate = {
    starts: optionalInteger(value.starts, `${label}.starts`),
    earningsRaw: optionalInteger(value.earnings, `${label}.earnings`),
    wins: placement(value.placement, 1),
    seconds: placement(value.placement, 2),
    thirds: placement(value.placement, 3),
    winPercentageRaw: optionalInteger(value.winPercentage, `${label}.winPercentage`)
  };
  return hasAnyValue(aggregate) ? aggregate : null;
}

function raceBlocks(payload) {
  if (Array.isArray(payload?.races)) return payload.races.map((race) => Array.isArray(race?.starts) ? race.starts : []);
  return [Array.isArray(payload?.starts) ? payload.starts : []];
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function sameFact(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function sameColumns(row, values) {
  return Object.entries(values).every(([column, value]) => Object.is(row?.[column] ?? null, value ?? null));
}

const SNAPSHOT_IMPORT_FAMILIES = Object.freeze([
  ['horse_profile', 'horse_profile_snapshots', 'horseProfiles'],
  ['horse_stat', 'horse_stat_snapshots', 'horseStats'],
  ['horse_record', 'horse_record_snapshots', 'horseRecords'],
  ['person_stat', 'person_stat_snapshots', 'personStats']
]);

const SNAPSHOT_TABLES = new Set(SNAPSHOT_IMPORT_FAMILIES.map((definition) => definition[1]));

// INSERT OR IGNORE can suppress a genuine conflict as well as an idempotent
// retry. Never claim a changed snapshot was stored unless the row exists with
// the same source, entity, timestamp, scope and factual content.
async function verifySnapshotWrite(env, table, snapshotId, expected, writeResult) {
  if (!SNAPSHOT_TABLES.has(table)) throw new Error('unsupported official snapshot table');
  // D1 reports total_changes(), including revision-fence trigger updates.
  // One write is the ordinary INSERT fast path; every other or absent value
  // requires the same exact persisted-row proof as an idempotent retry.
  if (writeResult?.meta?.changes === 1) return;
  const columns = Object.keys(expected);
  if (!columns.length || columns.some((column) => !/^[a-z_]+$/.test(column))) {
    throw new Error('official snapshot verification columns are invalid');
  }
  const sql = 'SELECT 1 AS valid FROM ' + table + ' WHERE id=? AND ' +
    columns.map((column) => column + ' IS ?').join(' AND ') + ' LIMIT 1';
  const matching = await env.DB.prepare(sql).bind(snapshotId, ...Object.values(expected)).first();
  if (!matching) throw new Error('official snapshot write was ignored or conflicted');
}

// Completed import counts must match one logical representation per accepted
// fact: a direct snapshot owned by the source OR an observation referencing
// an older snapshot. Never count a direct row and its own observation twice.
async function verifySnapshotSourceCounts(env, sourceRecordId, expected) {
  for (const [family, table, countField] of SNAPSHOT_IMPORT_FAMILIES) {
    const expectedCount = Number(expected?.[countField]);
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 0) {
      throw new Error('official snapshot source count is invalid');
    }
    const sql = 'SELECT ' +
      '(SELECT COUNT(*) FROM ' + table + ' direct_snapshot WHERE direct_snapshot.source_record_id=?) +' +
      '(SELECT COUNT(*) FROM official_snapshot_observations observation ' +
      ' WHERE observation.source_record_id=? AND observation.snapshot_family=? ' +
      ' AND NOT EXISTS (SELECT 1 FROM ' + table + ' owned ' +
      ' WHERE owned.id=observation.snapshot_id AND owned.source_record_id=observation.source_record_id)) ' +
      'AS actual_count';
    const row = await env.DB.prepare(sql).bind(sourceRecordId, sourceRecordId, family).first();
    if (Number(row?.actual_count) !== expectedCount) {
      throw new Error('official snapshot source representation count mismatch: ' + family);
    }
  }
}

async function recordSnapshotObservation(env, source, family, entityKey, scopeKey, snapshotId, factualChanged) {
  const write = await env.DB.prepare(`
    INSERT OR IGNORE INTO official_snapshot_observations
      (source_record_id,snapshot_family,entity_key,scope_key,observed_at,snapshot_id,factual_changed)
    VALUES (?,?,?,?,?,?,?)
  `).bind(source.id, family, entityKey, scopeKey, source.fetched_at, snapshotId, factualChanged ? 1 : 0).run();
  if (write?.meta?.changes === 1) return;
  const previous = await env.DB.prepare(`
    SELECT observed_at,snapshot_id,factual_changed FROM official_snapshot_observations
    WHERE source_record_id=? AND snapshot_family=? AND entity_key=? AND scope_key=?
  `).bind(source.id, family, entityKey, scopeKey).first();
  if (!previous || previous.observed_at !== source.fetched_at ||
      previous.snapshot_id !== snapshotId || Number(previous.factual_changed) !== (factualChanged ? 1 : 0)) {
    throw new Error('official observation write was ignored or conflicted');
  }
}

function collectUnique(map, key, fact, label) {
  const prior = map.get(key);
  if (prior && !sameFact(prior, fact)) throw new Error(`official source contains conflicting ${label} values for ${key}`);
  if (!prior) map.set(key, fact);
}

export function collectOfficialSnapshotFacts(payload) {
  const horseProfiles = new Map();
  const horseStats = new Map();
  const horseRecords = new Map();
  const personStats = new Map();

  for (const starts of raceBlocks(payload)) {
    for (const start of starts) {
      const horse = start?.horse;
      const horseExternalId = participantExternalId(horse?.id);
      if (horseExternalId) {
        const ageYears = optionalInteger(horse?.age, 'horse.age');
        if (ageYears != null) collectUnique(horseProfiles, horseExternalId, { externalId: horseExternalId, ageYears }, 'horse age');

        const currentRecord = parseOfficialRecord(horse?.record, 'horse.record');
        if (currentRecord) collectUnique(horseRecords, `${horseExternalId}|current|0`, {
          externalId: horseExternalId, recordScope: 'current', statYear: null, ordinal: 0, ...currentRecord
        }, 'horse current record');

        const statistics = horse?.statistics;
        if (statistics != null && (typeof statistics !== 'object' || Array.isArray(statistics))) throw new Error('horse.statistics must be an object when present');
        const life = parseHorseAggregate(statistics?.life, 'horse.statistics.life');
        if (life) collectUnique(horseStats, `${horseExternalId}|life`, {
          externalId: horseExternalId, snapshotScope: 'life', statYear: null, ...life
        }, 'horse lifetime statistics');
        const lifeRecords = statistics?.life?.records;
        if (lifeRecords != null && !Array.isArray(lifeRecords)) throw new Error('horse.statistics.life.records must be an array when present');
        (lifeRecords || []).forEach((recordValue, index) => {
          const record = parseOfficialRecord(recordValue, `horse.statistics.life.records[${index}]`);
          if (record) collectUnique(horseRecords, `${horseExternalId}|life|${index}`, {
            externalId: horseExternalId, recordScope: 'life', statYear: null, ordinal: index, ...record
          }, 'horse lifetime record');
        });

        const years = statistics?.years;
        if (years != null && (typeof years !== 'object' || Array.isArray(years))) throw new Error('horse.statistics.years must be an object when present');
        for (const [yearKey, yearValue] of Object.entries(years || {})) {
          const year = yearNumber(yearKey, 'horse statistics year');
          const aggregate = parseHorseAggregate(yearValue, `horse.statistics.years.${yearKey}`);
          if (aggregate) collectUnique(horseStats, `${horseExternalId}|year:${year}`, {
            externalId: horseExternalId, snapshotScope: `year:${year}`, statYear: year, ...aggregate
          }, 'horse annual statistics');
          const records = yearValue?.records;
          if (records != null && !Array.isArray(records)) throw new Error(`horse.statistics.years.${yearKey}.records must be an array when present`);
          (records || []).forEach((recordValue, index) => {
            const record = parseOfficialRecord(recordValue, `horse.statistics.years.${yearKey}.records[${index}]`);
            if (record) collectUnique(horseRecords, `${horseExternalId}|year:${year}|${index}`, {
              externalId: horseExternalId, recordScope: 'year', statYear: year, ordinal: index, ...record
            }, 'horse annual record');
          });
        }
      }

      for (const [personType, person] of [['driver', start?.driver], ['trainer', start?.horse?.trainer]]) {
        const externalId = participantExternalId(person?.id);
        if (!externalId) continue;
        const years = person?.statistics?.years;
        if (years != null && (typeof years !== 'object' || Array.isArray(years))) throw new Error(`${personType}.statistics.years must be an object when present`);
        for (const [yearKey, yearValue] of Object.entries(years || {})) {
          const year = yearNumber(yearKey, `${personType} statistics year`);
          const aggregate = parsePersonAnnualAggregate(yearValue, `${personType}.statistics.years.${yearKey}`);
          if (aggregate) collectUnique(personStats, `${personType}|${externalId}|${year}`, {
            personType, externalId, statYear: year, ...aggregate
          }, `${personType} annual statistics`);
        }
      }
    }
  }
  return { horseProfiles, horseStats, horseRecords, personStats };
}

async function mappedId(env, table, idColumn, externalId) {
  const row = await env.DB.prepare(`SELECT ${idColumn} AS id FROM ${table} WHERE source_type = ? AND external_id = ? LIMIT 1`)
    .bind(EXTERNAL_SOURCE, externalId).first();
  return row?.id || null;
}

// A replay must retain its already verified observation, even if another older
// capture has since introduced a more recent, identical historical change-point.
// Re-selecting that new predecessor would incorrectly try to rebind provenance.
async function existingSnapshotObservation(env, source, family, entityKey, scopeKey, table, expected) {
  if (!SNAPSHOT_TABLES.has(table)) throw new Error('unsupported official snapshot table');
  const previous = await env.DB.prepare(`
    SELECT observation.observed_at AS observation_time,observation.factual_changed,
      stored.*,julianday(stored.observed_at)<=julianday(?) AS not_future
    FROM official_snapshot_observations observation
    LEFT JOIN ${table} stored ON stored.id=observation.snapshot_id
    WHERE observation.source_record_id=? AND observation.snapshot_family=?
      AND observation.entity_key=? AND observation.scope_key=? LIMIT 1
  `).bind(source.fetched_at, source.id, family, entityKey, scopeKey).first();
  if (!previous) return null;
  const ownsSnapshot = previous.source_record_id === source.id;
  if (!previous.id || previous.observation_time !== source.fetched_at || previous.not_future !== 1 ||
      !sameColumns(previous, expected) || Number(previous.factual_changed) !== (ownsSnapshot ? 1 : 0) ||
      (ownsSnapshot && (previous.observed_at !== source.fetched_at || previous.quality_status !== SNAPSHOT_QUALITY))) {
    throw new Error('official observation write was ignored or conflicted');
  }
  return { inserted: false, snapshotId: previous.id };
}

async function insertHorseProfile(env, source, horseId, fact) {
  const observed = await existingSnapshotObservation(env, source, 'horse_profile', horseId, 'profile',
    'horse_profile_snapshots', { horse_id: horseId, age_years: fact.ageYears });
  if (observed) return observed;
  const previous = await env.DB.prepare(`
    SELECT id,age_years,source_record_id FROM horse_profile_snapshots
    WHERE horse_id=? AND julianday(observed_at)<=julianday(?)
    ORDER BY julianday(observed_at) DESC,id DESC LIMIT 1
  `).bind(horseId, source.fetched_at).first();
  if (previous && sameColumns(previous, { age_years: fact.ageYears })) {
    await recordSnapshotObservation(env, source, 'horse_profile', horseId, 'profile', previous.id, previous.source_record_id === source.id);
    return { inserted: false, snapshotId: previous.id };
  }
  const snapshotId = stableId('horse-profile-snapshot', horseId, source.id);
  const writeResult = await env.DB.prepare(`
    INSERT OR IGNORE INTO horse_profile_snapshots
      (id, horse_id, observed_at, age_years, source_record_id, quality_status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(snapshotId, horseId, source.fetched_at, fact.ageYears, source.id, SNAPSHOT_QUALITY).run();
  await verifySnapshotWrite(env, 'horse_profile_snapshots', snapshotId, {
    horse_id: horseId, observed_at: source.fetched_at, age_years: fact.ageYears,
    source_record_id: source.id, quality_status: SNAPSHOT_QUALITY
  }, writeResult);
  await recordSnapshotObservation(env, source, 'horse_profile', horseId, 'profile', snapshotId, true);
  return { inserted: true, snapshotId };
}

async function insertHorseStat(env, source, horseId, fact) {
  const values = {
    stat_year: fact.statYear, starts: fact.starts, earnings_raw: fact.earningsRaw, wins: fact.wins,
    seconds: fact.seconds, thirds: fact.thirds, win_percentage_raw: fact.winPercentageRaw,
    place_percentage_raw: fact.placePercentageRaw, earnings_per_start_raw: fact.earningsPerStartRaw,
    start_points: fact.startPoints
  };
  const observed = await existingSnapshotObservation(env, source, 'horse_stat', horseId, fact.snapshotScope,
    'horse_stat_snapshots', { horse_id: horseId, snapshot_scope: fact.snapshotScope, ...values });
  if (observed) return observed;
  const previous = await env.DB.prepare(`
    SELECT id,stat_year,starts,earnings_raw,wins,seconds,thirds,win_percentage_raw,place_percentage_raw,earnings_per_start_raw,start_points,source_record_id
    FROM horse_stat_snapshots
    WHERE horse_id=? AND snapshot_scope=? AND julianday(observed_at)<=julianday(?)
    ORDER BY julianday(observed_at) DESC,id DESC LIMIT 1
  `).bind(horseId, fact.snapshotScope, source.fetched_at).first();
  if (previous && sameColumns(previous, values)) {
    await recordSnapshotObservation(env, source, 'horse_stat', horseId, fact.snapshotScope, previous.id, previous.source_record_id === source.id);
    return { inserted: false, snapshotId: previous.id };
  }
  const snapshotId = stableId('horse-stat-snapshot', horseId, source.id, fact.snapshotScope);
  const writeResult = await env.DB.prepare(`
    INSERT OR IGNORE INTO horse_stat_snapshots
      (id, horse_id, observed_at, snapshot_scope, stat_year, starts, earnings_raw, wins, seconds, thirds,
       win_percentage_raw, place_percentage_raw, earnings_per_start_raw, start_points, source_record_id, quality_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    snapshotId, horseId, source.fetched_at,
    fact.snapshotScope, fact.statYear, fact.starts, fact.earningsRaw, fact.wins, fact.seconds, fact.thirds,
    fact.winPercentageRaw, fact.placePercentageRaw, fact.earningsPerStartRaw, fact.startPoints, source.id, SNAPSHOT_QUALITY
  ).run();
  await verifySnapshotWrite(env, 'horse_stat_snapshots', snapshotId, {
    horse_id: horseId, observed_at: source.fetched_at, snapshot_scope: fact.snapshotScope,
    stat_year: fact.statYear, starts: fact.starts, earnings_raw: fact.earningsRaw,
    wins: fact.wins, seconds: fact.seconds, thirds: fact.thirds,
    win_percentage_raw: fact.winPercentageRaw, place_percentage_raw: fact.placePercentageRaw,
    earnings_per_start_raw: fact.earningsPerStartRaw, start_points: fact.startPoints,
    source_record_id: source.id, quality_status: SNAPSHOT_QUALITY
  }, writeResult);
  await recordSnapshotObservation(env, source, 'horse_stat', horseId, fact.snapshotScope, snapshotId, true);
  return { inserted: true, snapshotId };
}

async function insertHorseRecord(env, source, horseId, fact) {
  const scopeKey = fact.recordScope === 'year' ? `year:${fact.statYear}` : fact.recordScope;
  const comparisonScope = `${scopeKey}:${fact.ordinal}`;
  const values = {
    code: fact.code, start_method: fact.startMethod, distance_group: fact.distanceGroup,
    time_minutes: fact.timeMinutes, time_seconds: fact.timeSeconds, time_tenths: fact.timeTenths, place: fact.place
  };
  const observed = await existingSnapshotObservation(env, source, 'horse_record', horseId, comparisonScope,
    'horse_record_snapshots', {
      horse_id: horseId, record_scope: fact.recordScope, stat_year: fact.statYear, record_ordinal: fact.ordinal, ...values
    });
  if (observed) return observed;
  const previous = await env.DB.prepare(`
    SELECT id,code,start_method,distance_group,time_minutes,time_seconds,time_tenths,place,source_record_id
    FROM horse_record_snapshots
    WHERE horse_id=? AND record_scope=? AND stat_year IS ? AND record_ordinal=?
      AND julianday(observed_at)<=julianday(?)
    ORDER BY julianday(observed_at) DESC,id DESC LIMIT 1
  `).bind(horseId, fact.recordScope, fact.statYear, fact.ordinal, source.fetched_at).first();
  if (previous && sameColumns(previous, values)) {
    await recordSnapshotObservation(env, source, 'horse_record', horseId, comparisonScope, previous.id, previous.source_record_id === source.id);
    return { inserted: false, snapshotId: previous.id };
  }
  const snapshotId = stableId('horse-record-snapshot', horseId, source.id, scopeKey, fact.ordinal);
  const writeResult = await env.DB.prepare(`
    INSERT OR IGNORE INTO horse_record_snapshots
      (id, horse_id, observed_at, record_scope, stat_year, record_ordinal, code, start_method, distance_group,
       time_minutes, time_seconds, time_tenths, place, source_record_id, quality_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    snapshotId, horseId, source.fetched_at,
    fact.recordScope, fact.statYear, fact.ordinal, fact.code, fact.startMethod, fact.distanceGroup,
    fact.timeMinutes, fact.timeSeconds, fact.timeTenths, fact.place, source.id, SNAPSHOT_QUALITY
  ).run();
  await verifySnapshotWrite(env, 'horse_record_snapshots', snapshotId, {
    horse_id: horseId, observed_at: source.fetched_at, record_scope: fact.recordScope,
    stat_year: fact.statYear, record_ordinal: fact.ordinal, code: fact.code,
    start_method: fact.startMethod, distance_group: fact.distanceGroup,
    time_minutes: fact.timeMinutes, time_seconds: fact.timeSeconds,
    time_tenths: fact.timeTenths, place: fact.place,
    source_record_id: source.id, quality_status: SNAPSHOT_QUALITY
  }, writeResult);
  await recordSnapshotObservation(env, source, 'horse_record', horseId, comparisonScope, snapshotId, true);
  return { inserted: true, snapshotId };
}

async function insertPersonStat(env, source, personId, fact) {
  const entityKey = `${fact.personType}:${personId}`;
  const values = {
    starts: fact.starts, earnings_raw: fact.earningsRaw, wins: fact.wins, seconds: fact.seconds,
    thirds: fact.thirds, win_percentage_raw: fact.winPercentageRaw
  };
  const observed = await existingSnapshotObservation(env, source, 'person_stat', entityKey, String(fact.statYear),
    'person_stat_snapshots', { person_type: fact.personType, person_id: personId, stat_year: fact.statYear, ...values });
  if (observed) return observed;
  const previous = await env.DB.prepare(`
    SELECT id,starts,earnings_raw,wins,seconds,thirds,win_percentage_raw,source_record_id
    FROM person_stat_snapshots
    WHERE person_type=? AND person_id=? AND stat_year=? AND julianday(observed_at)<=julianday(?)
    ORDER BY julianday(observed_at) DESC,id DESC LIMIT 1
  `).bind(fact.personType, personId, fact.statYear, source.fetched_at).first();
  if (previous && sameColumns(previous, values)) {
    await recordSnapshotObservation(env, source, 'person_stat', entityKey, String(fact.statYear), previous.id, previous.source_record_id === source.id);
    return { inserted: false, snapshotId: previous.id };
  }
  const snapshotId = stableId('person-stat-snapshot', fact.personType, personId, source.id, fact.statYear);
  const writeResult = await env.DB.prepare(`
    INSERT OR IGNORE INTO person_stat_snapshots
      (id, person_type, person_id, observed_at, stat_year, starts, earnings_raw, wins, seconds, thirds,
       win_percentage_raw, source_record_id, quality_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    snapshotId, fact.personType, personId,
    source.fetched_at, fact.statYear, fact.starts, fact.earningsRaw, fact.wins, fact.seconds, fact.thirds,
    fact.winPercentageRaw, source.id, SNAPSHOT_QUALITY
  ).run();
  await verifySnapshotWrite(env, 'person_stat_snapshots', snapshotId, {
    person_type: fact.personType, person_id: personId, observed_at: source.fetched_at,
    stat_year: fact.statYear, starts: fact.starts, earnings_raw: fact.earningsRaw,
    wins: fact.wins, seconds: fact.seconds, thirds: fact.thirds,
    win_percentage_raw: fact.winPercentageRaw,
    source_record_id: source.id, quality_status: SNAPSHOT_QUALITY
  }, writeResult);
  await recordSnapshotObservation(env, source, 'person_stat', entityKey, String(fact.statYear), snapshotId, true);
  return { inserted: true, snapshotId };
}

async function markSource(env, sourceRecordId, status, counts, errorMessage = null) {
  await env.DB.prepare(`
    INSERT INTO official_snapshot_source_sync
      (source_record_id, status, horse_profile_count, horse_stat_count, horse_record_count, person_stat_count,
       skipped_unmapped_count, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source_record_id) DO UPDATE SET
      status = excluded.status,
      horse_profile_count = excluded.horse_profile_count,
      horse_stat_count = excluded.horse_stat_count,
      horse_record_count = excluded.horse_record_count,
      person_stat_count = excluded.person_stat_count,
      skipped_unmapped_count = excluded.skipped_unmapped_count,
      error_message = excluded.error_message,
      processed_at = CURRENT_TIMESTAMP
  `).bind(
    sourceRecordId, status, counts.horseProfiles, counts.horseStats, counts.horseRecords, counts.personStats,
    counts.skippedUnmapped, errorMessage
  ).run();
}

export async function syncOfficialSnapshotsFromSource(env, sourceRecordId) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!env.RAW_BUCKET?.get) throw new Error('RAW_BUCKET read access is not configured');
  const id = String(sourceRecordId || '').trim();
  if (!id) throw new Error('source_record_id is required');

  const existingSync = await env.DB.prepare(`
    SELECT status,horse_profile_count AS horseProfiles,horse_stat_count AS horseStats,
      horse_record_count AS horseRecords,person_stat_count AS personStats
    FROM official_snapshot_source_sync WHERE source_record_id=? LIMIT 1
  `).bind(id).first();
  if (existingSync?.status === 'complete') {
    await verifySnapshotSourceCounts(env, id, existingSync);
    return { sourceRecordId: id, status: 'complete', reused: true };
  }

  const source = await env.DB.prepare(`
    SELECT id, source_type, fetched_at, raw_object_key, quality_status
    FROM source_records WHERE id = ? LIMIT 1
  `).bind(id).first();
  if (!source || source.source_type !== SOURCE_TYPE || source.quality_status !== NORMALIZED_QUALITY || !source.raw_object_key) {
    throw new Error('source record is not a normalized official raw capture');
  }

  const counts = { horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0, skippedUnmapped: 0 };
  try {
    const object = await env.RAW_BUCKET.get(source.raw_object_key);
    if (!object) throw new Error('captured raw object was not found');
    let payload;
    try { payload = JSON.parse(await object.text()); }
    catch (error) { throw new Error(`captured raw object is not valid JSON: ${error.message}`); }
    const facts = collectOfficialSnapshotFacts(payload);

    const horseIds = new Map();
    const externalHorseIds = new Set([
      ...[...facts.horseProfiles.values()].map((fact) => fact.externalId),
      ...[...facts.horseStats.values()].map((fact) => fact.externalId),
      ...[...facts.horseRecords.values()].map((fact) => fact.externalId)
    ]);
    for (const externalId of externalHorseIds) {
      const horseId = await mappedId(env, 'horse_external_ids', 'horse_id', externalId);
      if (horseId) horseIds.set(externalId, horseId); else counts.skippedUnmapped += 1;
    }

    for (const fact of facts.horseProfiles.values()) {
      const horseId = horseIds.get(fact.externalId); if (!horseId) continue;
      await insertHorseProfile(env, source, horseId, fact); counts.horseProfiles += 1;
    }
    for (const fact of facts.horseStats.values()) {
      const horseId = horseIds.get(fact.externalId); if (!horseId) continue;
      await insertHorseStat(env, source, horseId, fact); counts.horseStats += 1;
    }
    for (const fact of facts.horseRecords.values()) {
      const horseId = horseIds.get(fact.externalId); if (!horseId) continue;
      await insertHorseRecord(env, source, horseId, fact); counts.horseRecords += 1;
    }
    for (const fact of facts.personStats.values()) {
      const table = fact.personType === 'driver' ? 'driver_external_ids' : 'trainer_external_ids';
      const column = fact.personType === 'driver' ? 'driver_id' : 'trainer_id';
      const personId = await mappedId(env, table, column, fact.externalId);
      if (!personId) { counts.skippedUnmapped += 1; continue; }
      await insertPersonStat(env, source, personId, fact); counts.personStats += 1;
    }

    await verifySnapshotSourceCounts(env, id, counts);
    await markSource(env, id, 'complete', counts);
    return { sourceRecordId: id, status: 'complete', ...counts, reused: false };
  } catch (error) {
    await markSource(env, id, 'failed', counts, String(error?.message || error).slice(0, 500));
    throw error;
  }
}

const SNAPSHOT_COUNT_FIELDS = Object.freeze([
  'horseProfiles', 'horseStats', 'horseRecords', 'personStats', 'skippedUnmapped'
]);
// Preserve the established default and historical callers' page size.
const SNAPSHOT_PAGE_DEFAULT_FACTS = 8;
export const SNAPSHOT_PAGE_MAX_FACTS = 24;

function snapshotPageCounts(value, cursor) {
  if (value === undefined && cursor === 0) {
    return Object.fromEntries(SNAPSHOT_COUNT_FIELDS.map((field) => [field, 0]));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== SNAPSHOT_COUNT_FIELDS.length ||
      SNAPSHOT_COUNT_FIELDS.some((field) => !Object.hasOwn(value, field) ||
        !Number.isSafeInteger(value[field]) || value[field] < 0)) {
    throw new Error('official snapshot page counts are invalid');
  }
  return Object.fromEntries(SNAPSHOT_COUNT_FIELDS.map((field) => [field, value[field]]));
}

function snapshotPageTasks(facts) {
  const tasks = [];
  const firstHorseTask = new Map();
  for (const [field, insert] of [
    ['horseProfiles', insertHorseProfile], ['horseStats', insertHorseStat],
    ['horseRecords', insertHorseRecord], ['personStats', insertPersonStat]
  ]) {
    for (const fact of facts[field].values()) {
      if (field !== 'personStats' && !firstHorseTask.has(fact.externalId)) {
        firstHorseTask.set(fact.externalId, tasks.length);
      }
      tasks.push({ field, fact, insert });
    }
  }
  return { tasks, firstHorseTask };
}

function validateSnapshotPageCheckpoint(tasks, firstHorseTask, cursor, counts) {
  if (cursor > tasks.length) throw new Error('official snapshot page cursor is beyond the captured facts');
  const prefix = { horseProfiles: 0, horseStats: 0, horseRecords: 0, personStats: 0 };
  for (let index = 0; index < cursor; index += 1) prefix[tasks[index].field] += 1;
  const accepted = Object.keys(prefix).reduce((sum, field) => sum + counts[field], 0);
  const attemptedEntities = [...firstHorseTask.values()].filter((index) => index < cursor).length + prefix.personStats;
  if (!Number.isSafeInteger(accepted) ||
      Object.keys(prefix).some((field) => counts[field] > prefix[field]) ||
      counts.skippedUnmapped > attemptedEntities || accepted + counts.skippedUnmapped > cursor ||
      (accepted < cursor && counts.skippedUnmapped === 0)) {
    throw new Error('official snapshot page counts do not match the cursor');
  }
}

// The caller owns a durable cursor/counts checkpoint and an exclusive lease.
// Replaying a page after a failed write or lost checkpoint is safe: counts are
// advanced from the caller's prior checkpoint, never from a partial sync row.
// Task ordering depends only on the immutable captured payload, before any ID
// lookup. Incomplete pages stay invisible to readers requiring a complete sync.
export async function syncOfficialSnapshotPage(env, sourceRecordId, { cursor = 0, counts: checkpointCounts, maxFacts = SNAPSHOT_PAGE_DEFAULT_FACTS } = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!env.RAW_BUCKET?.get) throw new Error('RAW_BUCKET read access is not configured');
  const id = String(sourceRecordId || '').trim();
  if (!id) throw new Error('source_record_id is required');
  if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error('official snapshot page cursor is invalid');
  if (!Number.isSafeInteger(maxFacts) || maxFacts < 1 || maxFacts > SNAPSHOT_PAGE_MAX_FACTS) {
    throw new Error(`official snapshot page size must be between 1 and ${SNAPSHOT_PAGE_MAX_FACTS}`);
  }
  const counts = snapshotPageCounts(checkpointCounts, cursor);
  const existingSync = await env.DB.prepare(`
    SELECT status,horse_profile_count AS horseProfiles,horse_stat_count AS horseStats,
      horse_record_count AS horseRecords,person_stat_count AS personStats,
      skipped_unmapped_count AS skippedUnmapped
    FROM official_snapshot_source_sync WHERE source_record_id=? LIMIT 1
  `).bind(id).first();
  if (existingSync?.status === 'complete') {
    const completedCounts = snapshotPageCounts(Object.fromEntries(
      SNAPSHOT_COUNT_FIELDS.map((field) => [field, existingSync[field]])
    ), 0);
    await verifySnapshotSourceCounts(env, id, completedCounts);
    return { sourceRecordId: id, status: 'complete', done: true, nextCursor: cursor, counts: completedCounts, reused: true };
  }
  const source = await env.DB.prepare(`
    SELECT id,source_type,fetched_at,raw_object_key,quality_status
    FROM source_records WHERE id=? LIMIT 1
  `).bind(id).first();
  if (!source || source.source_type !== SOURCE_TYPE || source.quality_status !== NORMALIZED_QUALITY || !source.raw_object_key) {
    throw new Error('source record is not a normalized official raw capture');
  }
  try {
    const object = await env.RAW_BUCKET.get(source.raw_object_key);
    if (!object) throw new Error('captured raw object was not found');
    let payload;
    try { payload = JSON.parse(await object.text()); }
    catch (error) { throw new Error(`captured raw object is not valid JSON: ${error.message}`); }
    const { tasks, firstHorseTask } = snapshotPageTasks(collectOfficialSnapshotFacts(payload));
    validateSnapshotPageCheckpoint(tasks, firstHorseTask, cursor, counts);
    const nextCursor = Math.min(tasks.length, cursor + maxFacts);
    const mappedEntities = new Map();
    for (let index = cursor; index < nextCursor; index += 1) {
      const { field, fact, insert } = tasks[index];
      const personType = field === 'personStats' ? fact.personType : 'horse';
      const key = `${personType}:${fact.externalId}`;
      if (!mappedEntities.has(key)) {
        mappedEntities.set(key, await mappedId(env, `${personType}_external_ids`, `${personType}_id`, fact.externalId));
      }
      const entityId = mappedEntities.get(key);
      if (!entityId) {
        if (field === 'personStats' || firstHorseTask.get(fact.externalId) === index) counts.skippedUnmapped += 1;
        continue;
      }
      await insert(env, source, entityId, fact);
      counts[field] += 1;
    }
    validateSnapshotPageCheckpoint(tasks, firstHorseTask, nextCursor, counts);
    const done = nextCursor === tasks.length;
    if (done) {
      await verifySnapshotSourceCounts(env, id, counts);
      await markSource(env, id, 'complete', counts);
    }
    return { sourceRecordId: id, status: done ? 'complete' : 'running', done, nextCursor, counts, reused: false };
  } catch (error) {
    await markSource(env, id, 'failed', counts, String(error?.message || error).slice(0, 500));
    throw error;
  }
}

export async function syncOnePendingOfficialSnapshotSource(env, options = {}) {
  if (!env.DB || !env.RAW_BUCKET?.get) return { status: 'not_configured' };
  const minFetchedAt = options.minFetchedAt == null ? null : String(options.minFetchedAt);
  const source = minFetchedAt
    ? await env.DB.prepare(`
        SELECT sr.id
        FROM source_records sr
        LEFT JOIN official_snapshot_source_sync os ON os.source_record_id = sr.id
        WHERE sr.source_type = ?
          AND sr.quality_status = ?
          AND sr.raw_object_key IS NOT NULL
          AND sr.fetched_at >= ?
          AND os.source_record_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM v75_backfill_jobs recovery
            WHERE recovery.game_source_record_id=sr.id AND recovery.status IN ('running','failed'))
        ORDER BY sr.fetched_at ASC, sr.id ASC
        LIMIT 1
      `).bind(SOURCE_TYPE, NORMALIZED_QUALITY, minFetchedAt).first()
    : await env.DB.prepare(`
        SELECT sr.id
        FROM source_records sr
        LEFT JOIN official_snapshot_source_sync os ON os.source_record_id = sr.id
        WHERE sr.source_type = ?
          AND sr.quality_status = ?
          AND sr.raw_object_key IS NOT NULL
          AND os.source_record_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM v75_backfill_jobs recovery
            WHERE recovery.game_source_record_id=sr.id AND recovery.status IN ('running','failed'))
        ORDER BY sr.fetched_at ASC, sr.id ASC
        LIMIT 1
      `).bind(SOURCE_TYPE, NORMALIZED_QUALITY).first();
  if (!source?.id) return { status: 'idle' };
  try { return await syncOfficialSnapshotsFromSource(env, source.id); }
  catch (error) {
    console.error('official snapshot source sync failed', error);
    return { sourceRecordId: source.id, status: 'failed', message: String(error?.message || error) };
  }
}

function requireAsOf(value) {
  const text = String(value || '').trim();
  if (!text || !Number.isFinite(Date.parse(text))) throw new Error('asOf must be a valid timestamp');
  return new Date(Date.parse(text)).toISOString();
}

const SQL_CHUNK_SIZE = 80;

function chunks(values, size = SQL_CHUNK_SIZE) {
  const out = [];
  for (let index = 0; index < values.length; index += size) out.push(values.slice(index, index + size));
  return out;
}

function placeholders(values) { return values.map(() => '?').join(','); }

function statFromRow(row) {
  if (!row) return null;
  return {
    starts: row.starts == null ? null : Number(row.starts),
    earningsRaw: row.earnings_raw == null ? null : Number(row.earnings_raw),
    wins: row.wins == null ? null : Number(row.wins),
    seconds: row.seconds == null ? null : Number(row.seconds),
    thirds: row.thirds == null ? null : Number(row.thirds),
    winPercentageRaw: row.win_percentage_raw == null ? null : Number(row.win_percentage_raw),
    placePercentageRaw: row.place_percentage_raw == null ? null : Number(row.place_percentage_raw),
    earningsPerStartRaw: row.earnings_per_start_raw == null ? null : Number(row.earnings_per_start_raw),
    startPoints: row.start_points == null ? null : Number(row.start_points),
    observedAt: row.effective_observed_at || row.observed_at,
    sourceRecordId: row.effective_source_record_id || row.source_record_id
  };
}

export async function getOfficialHorseSnapshotsAsOf(env, horseIds, asOf, {includePreviousYear=false,targetYear=null}={}) {
  if (!env.DB) throw new Error('DB is not configured');
  const ids = [...new Set((horseIds || []).filter(Boolean).map(String))];
  if (!ids.length) return new Map();
  const cutoff = requireAsOf(asOf);
  const year = targetYear==null?new Date(cutoff).getUTCFullYear():yearNumber(targetYear,'target year');
  const result = new Map(ids.map((id) => [id, {
    age: null, currentRecord: null, officialStatistics: { year: null, life: null, ...(includePreviousYear?{previousYear:null}:{}) },
    coverage: { ownKnownStarts: 0, officialLifeStarts: null, gap: null, ratio: null, status: 'no_official_life' }
  }]));

  // Materialize the requested horse IDs before joining retained observations.
  // CROSS JOIN fixes the lookup direction, preventing production statistics
  // from preferring a national scan of source sync or observation tables.
  for (const group of chunks(ids)) {
    const { results: profiles } = await env.DB.prepare(`
      WITH base AS MATERIALIZED (
        SELECT hps.*
        FROM horse_profile_snapshots hps INDEXED BY idx_horse_profile_snapshots_asof
        WHERE hps.horse_id IN (${placeholders(group)})
      ), events AS (
        SELECT base.*, base.observed_at AS effective_observed_at, base.source_record_id AS effective_source_record_id
        FROM base
        UNION ALL
        SELECT base.*, oso.observed_at AS effective_observed_at, oso.source_record_id AS effective_source_record_id
        FROM base
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='horse_profile' AND oso.snapshot_id=base.id
        WHERE NOT (oso.source_record_id=base.source_record_id AND oso.observed_at=base.observed_at)
      ), ranked AS (
        SELECT events.*,
          ROW_NUMBER() OVER (PARTITION BY events.horse_id ORDER BY julianday(events.effective_observed_at) DESC, events.effective_source_record_id DESC, events.id DESC) AS rn
        FROM events
        CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=events.effective_source_record_id AND os.status='complete'
        CROSS JOIN source_records sr ON sr.id=events.effective_source_record_id
        WHERE julianday(events.effective_observed_at) <= julianday(?)
          AND julianday(sr.fetched_at) <= julianday(?)
      ) SELECT * FROM ranked WHERE rn = 1
    `).bind(...group, cutoff, cutoff).all();
    for (const row of profiles) result.get(row.horse_id).age = {
      years: row.age_years == null ? null : Number(row.age_years), observedAt: row.effective_observed_at || row.observed_at,
      sourceRecordId: row.effective_source_record_id || row.source_record_id
    };
  }

  const scope = `year:${year}`;
  for (const group of chunks(ids)) {
    const { results: stats } = await env.DB.prepare(`
      WITH base AS MATERIALIZED (
        SELECT hss.*
        FROM horse_stat_snapshots hss INDEXED BY idx_horse_stat_snapshots_asof
        WHERE hss.horse_id IN (${placeholders(group)}) AND hss.snapshot_scope IN ('life', ?${includePreviousYear?', ?':''})
      ), events AS (
        SELECT base.*, base.observed_at AS effective_observed_at, base.source_record_id AS effective_source_record_id
        FROM base
        UNION ALL
        SELECT base.*, oso.observed_at AS effective_observed_at, oso.source_record_id AS effective_source_record_id
        FROM base
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='horse_stat' AND oso.snapshot_id=base.id
        WHERE NOT (oso.source_record_id=base.source_record_id AND oso.observed_at=base.observed_at)
      ), ranked AS (
        SELECT events.*,
          ROW_NUMBER() OVER (PARTITION BY events.horse_id,events.snapshot_scope ORDER BY julianday(events.effective_observed_at) DESC, events.effective_source_record_id DESC, events.id DESC) AS rn
        FROM events
        CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=events.effective_source_record_id AND os.status='complete'
        CROSS JOIN source_records sr ON sr.id=events.effective_source_record_id
        WHERE julianday(events.effective_observed_at) <= julianday(?)
          AND julianday(sr.fetched_at) <= julianday(?)
      ) SELECT * FROM ranked WHERE rn = 1
    `).bind(...group, scope, ...(includePreviousYear?[`year:${year-1}`]:[]), cutoff, cutoff).all();
    for (const row of stats) {
      if (row.snapshot_scope === 'life') result.get(row.horse_id).officialStatistics.life = statFromRow(row);
      else if(row.snapshot_scope===scope)result.get(row.horse_id).officialStatistics.year=statFromRow(row);
      else if(includePreviousYear)result.get(row.horse_id).officialStatistics.previousYear=statFromRow(row);
    }
  }

  for (const group of chunks(ids)) {
    const { results: records } = await env.DB.prepare(`
      WITH base AS MATERIALIZED (
        SELECT hrs.*
        FROM horse_record_snapshots hrs INDEXED BY idx_horse_record_snapshots_asof
        WHERE hrs.horse_id IN (${placeholders(group)}) AND hrs.record_scope='current'
      ), events AS (
        SELECT base.*, base.observed_at AS effective_observed_at, base.source_record_id AS effective_source_record_id
        FROM base
        UNION ALL
        SELECT base.*, oso.observed_at AS effective_observed_at, oso.source_record_id AS effective_source_record_id
        FROM base
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='horse_record' AND oso.snapshot_id=base.id
        WHERE NOT (oso.source_record_id=base.source_record_id AND oso.observed_at=base.observed_at)
      ), ranked AS (
        SELECT events.*,
          ROW_NUMBER() OVER (PARTITION BY events.horse_id ORDER BY julianday(events.effective_observed_at) DESC, events.effective_source_record_id DESC, events.id DESC) AS rn
        FROM events
        CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=events.effective_source_record_id AND os.status='complete'
        CROSS JOIN source_records sr ON sr.id=events.effective_source_record_id
        WHERE julianday(events.effective_observed_at) <= julianday(?)
          AND julianday(sr.fetched_at) <= julianday(?)
      ) SELECT * FROM ranked WHERE rn = 1
    `).bind(...group, cutoff, cutoff).all();
    for (const row of records) result.get(row.horse_id).currentRecord = {
      code: row.code || null, startMethod: row.start_method || null, distanceGroup: row.distance_group || null,
      time: { minutes: row.time_minutes == null ? null : Number(row.time_minutes), seconds: row.time_seconds == null ? null : Number(row.time_seconds), tenths: row.time_tenths == null ? null : Number(row.time_tenths) },
      place: row.place == null ? null : Number(row.place), observedAt: row.effective_observed_at || row.observed_at,
      sourceRecordId: row.effective_source_record_id || row.source_record_id
    };
  }

  for (const group of chunks(ids)) {
    const { results: own } = await env.DB.prepare(`
      SELECT re.horse_id, COUNT(*) AS n
      FROM race_entries re INDEXED BY idx_entries_horse
      CROSS JOIN race_results rr ON rr.race_entry_id = re.id
      CROSS JOIN source_records sr ON sr.id = rr.source_record_id
      WHERE re.horse_id IN (${placeholders(group)})
        AND re.scratched = 0
        AND rr.result_status = 'official'
        AND julianday(sr.fetched_at) <= julianday(?)
      GROUP BY re.horse_id
    `).bind(...group, cutoff).all();
    for (const row of own) result.get(row.horse_id).coverage.ownKnownStarts = Number(row.n);
  }
  for (const value of result.values()) {
    const officialStarts = value.officialStatistics.life?.starts ?? null;
    value.coverage.officialLifeStarts = officialStarts;
    if (officialStarts == null) continue;
    const ownStarts = value.coverage.ownKnownStarts;
    value.coverage.gap = officialStarts - ownStarts;
    value.coverage.ratio = officialStarts > 0 ? ownStarts / officialStarts : null;
    value.coverage.status = ownStarts > officialStarts ? 'source_conflict' : ownStarts === officialStarts ? 'complete' : 'partial';
  }
  return result;
}

export async function getOfficialPersonAnnualSnapshotsAsOf(env, personType, personIds, asOf, statYear = null) {
  if (!env.DB) throw new Error('DB is not configured');
  if (!['driver', 'trainer'].includes(personType)) throw new Error('personType must be driver or trainer');
  const ids = [...new Set((personIds || []).filter(Boolean).map(String))];
  if (!ids.length) return new Map();
  const cutoff = requireAsOf(asOf);
  const year = statYear == null ? new Date(cutoff).getUTCFullYear() : yearNumber(statYear, 'statYear');
  const out = new Map(ids.map((id) => [id, null]));
  for (const group of chunks(ids)) {
    const { results } = await env.DB.prepare(`
      WITH base AS MATERIALIZED (
        SELECT pss.*
        FROM person_stat_snapshots pss INDEXED BY idx_person_stat_snapshots_asof
        WHERE pss.person_type=? AND pss.person_id IN (${placeholders(group)}) AND pss.stat_year=?
      ), events AS (
        SELECT base.*, base.observed_at AS effective_observed_at, base.source_record_id AS effective_source_record_id
        FROM base
        UNION ALL
        SELECT base.*, oso.observed_at AS effective_observed_at, oso.source_record_id AS effective_source_record_id
        FROM base
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='person_stat' AND oso.snapshot_id=base.id
        WHERE NOT (oso.source_record_id=base.source_record_id AND oso.observed_at=base.observed_at)
      ), ranked AS (
        SELECT events.*,
          ROW_NUMBER() OVER (PARTITION BY events.person_id ORDER BY julianday(events.effective_observed_at) DESC, events.effective_source_record_id DESC, events.id DESC) AS rn
        FROM events
        CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=events.effective_source_record_id AND os.status='complete'
        CROSS JOIN source_records sr ON sr.id=events.effective_source_record_id
        WHERE julianday(events.effective_observed_at) <= julianday(?)
          AND julianday(sr.fetched_at) <= julianday(?)
      ) SELECT * FROM ranked WHERE rn = 1
    `).bind(personType, ...group, year, cutoff, cutoff).all();
    for (const row of results) out.set(row.person_id, {
      starts: row.starts == null ? null : Number(row.starts), earningsRaw: row.earnings_raw == null ? null : Number(row.earnings_raw),
      wins: row.wins == null ? null : Number(row.wins), seconds: row.seconds == null ? null : Number(row.seconds),
      thirds: row.thirds == null ? null : Number(row.thirds), winPercentageRaw: row.win_percentage_raw == null ? null : Number(row.win_percentage_raw),
      statYear: Number(row.stat_year), observedAt: row.effective_observed_at || row.observed_at,
      sourceRecordId: row.effective_source_record_id || row.source_record_id
    });
  }
  return out;
}
