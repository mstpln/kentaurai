import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYSIS_PACK_V3_CONTRACT,
  assertAnalysisPackMarketBlind,
  buildAnalysisPackV3Files,
  createPreMarketAnalysisPackV3,
  createAnalysisPackV3Response,
  findAnalysisPackMarketLeaks
} from '../src/analysis-pack-v3.js';
import { assertAnalysisPackReplaySafe } from '../src/analysis-pack-v3-asof-guard.js';
import { persistAnalysisFormSnapshots } from '../src/analysis-form-snapshot-v1.js';
import { createTestEnv } from './helpers/d1.js';

const AS_OF = '2099-01-02T11:00:00.000Z';
const GENERATED_AT = '2099-01-02T11:05:00.000Z';

function syntheticLegs({ entriesPerLeg = 2, padding = '' } = {}) {
  return Array.from({ length: 8 }, (_, legIndex) => ({
    leg_number: legIndex + 1,
    race: {
      race_id: `race_${legIndex + 1}`,
      track: { id: `track_${legIndex + 1}`, name: `Synthetic Track ${legIndex + 1}` },
      field: { total_entries: entriesPerLeg, analysis_eligible_entries: entriesPerLeg }
    },
    entries: Array.from({ length: entriesPerLeg }, (_, entryIndex) => ({
      race_entry_id: `entry_${legIndex + 1}_${entryIndex + 1}`,
      horse_id: `horse_${legIndex + 1}_${entryIndex + 1}`,
      current_facts: { analysis_eligible: true, scratched: false },
      features: { performance: { note: padding } },
      relevant_history: [],
      current_signals: []
    })),
    warnings: []
  }));
}

function packInput(legs = syntheticLegs()) {
  return {
    round: {
      round_id: 'V85_SYNTHETIC_D1',
      game_type: 'V85',
      round_date: '2099-01-02',
      pre_market_cutoff_at: '2099-01-02T12:00:00.000Z',
      pre_market_cutoff_source: 'bet_stop_at'
    },
    legs,
    asOf: AS_OF,
    generatedAt: GENERATED_AT,
    cutoffSource: 'bet_stop_at',
    warnings: [],
    sourceFamilyCoverage: { official_entry_observations: { observed: 16, eligible: 16, share: 1 } },
    sourceFreshness: { official_current: AS_OF },
    featureVersions: { capacity: 'capacity_v1' },
    parserVersions: { race_proposition: 'race-proposition-v1' },
    reconstructionVersions: { xlabs_position: 'xlabs-position-reconstruction-v1' }
  };
}

test('D1 pack produces exact eight-leg deterministic manifest, files, hashes and fingerprint', async () => {
  const first = await buildAnalysisPackV3Files(packInput());
  const second = await buildAnalysisPackV3Files(packInput());

  assert.equal(first.contractVersion, ANALYSIS_PACK_V3_CONTRACT);
  assert.equal(first.manifest.contains_current_market, false);
  assert.equal(first.manifest.round_id, 'V85_SYNTHETIC_D1');
  assert.equal(first.manifest.expected_files.length, 9);
  assert.deepEqual(first.manifest.source_freshness, { official_current: AS_OF });
  assert.deepEqual(first.manifest.expected_files, second.manifest.expected_files);
  assert.equal(first.factsFingerprint, second.factsFingerprint);
  assert.equal(first.packId, second.packId);
  assert.equal(first.manifestContent, second.manifestContent);
  assert.deepEqual(first.files.map((file) => file.name), [
    '00_round_pre_market.json',
    '01_leg_1.json', '02_leg_2.json', '03_leg_3.json', '04_leg_4.json',
    '05_leg_5.json', '06_leg_6.json', '07_leg_7.json', '08_leg_8.json'
  ]);
  for (const file of first.files) {
    const metadata = first.manifest.expected_files.find((item) => item.name === file.name);
    assert.ok(metadata);
    assert.equal(metadata.bytes, new TextEncoder().encode(file.content).byteLength);
    assert.match(metadata.sha256, /^sha256:[0-9a-f]{64}$/);
    assert.equal(findAnalysisPackMarketLeaks(file.payload).length, 0);
  }
});

test('historical V85/V86 pack fingerprints retain the pre-V75 contract exactly', async () => {
  // Frozen from the synthetic pack above on main before the V75 addition.
  for (const [type, fingerprint, packId] of [
    ['V85', 'sha256:82497600bedcfe4a10ceac66e1d69d8f7c5c7cb608c746c6d0aacc8a46100a60', 'pack_11f98fd57610e3b1f5e6001d'],
    ['V86', 'sha256:c54969f129e6eaf8e9afc6654d71b5304c141cc8925a8be4238f7817c39c87e5', 'pack_188395a15bc6d37dc70b4111']
  ]) {
    const input = packInput();
    input.round.game_type = type;
    input.round.round_id = type + '_SYNTHETIC_D1';
    const pack = await buildAnalysisPackV3Files(input);
    assert.equal(pack.factsFingerprint, fingerprint);
    assert.equal(pack.packId, packId);
  }
});

test('V75 packs require seven ordered legs and reject the unsupported pre-relaunch rule date', async () => {
  const input = packInput(syntheticLegs().slice(0, 7));
  input.round.game_type = 'V75';
  input.round.round_id = 'V75_SYNTHETIC_D1';
  input.round.round_date = '2026-11-28';
  const pack = await buildAnalysisPackV3Files(input);
  assert.equal(pack.files.length, 8);
  assert.equal(pack.files.at(-1).name, '07_leg_7.json');
  await assert.rejects(() => buildAnalysisPackV3Files({ ...input, legs:syntheticLegs() }), /exactly seven legs/);
  const duplicate = structuredClone(input);
  duplicate.legs[6].leg_number = 6;
  await assert.rejects(() => buildAnalysisPackV3Files(duplicate), /numbered 1 through 7/);
  input.round.round_date = '2026-11-27';
  await assert.rejects(() => buildAnalysisPackV3Files(input), /unsupported game rule date/);
});

test('D1 pack rejects missing/duplicate leg contract and denied current-market fields', async () => {
  await assert.rejects(() => buildAnalysisPackV3Files(packInput(syntheticLegs().slice(0, 7))), /exactly eight legs/);
  const duplicate = syntheticLegs();
  duplicate[7].leg_number = 7;
  await assert.rejects(() => buildAnalysisPackV3Files(packInput(duplicate)), /numbered 1 through 8/);

  const leak = {
    nested: { bettingPercent: 12.4, betDistribution: { favorite: 42 }, streckPercent: 33 },
    deeper: [{ winnerOdds: 4.2 }, { recommended: true }],
    turnoverSek: 1000
  };
  const paths = findAnalysisPackMarketLeaks(leak);
  assert.ok(paths.some((path) => path.endsWith('.bettingPercent')));
  assert.ok(paths.some((path) => path.endsWith('.betDistribution')));
  assert.ok(paths.some((path) => path.endsWith('.streckPercent')));
  assert.ok(paths.some((path) => path.endsWith('.winnerOdds')));
  assert.ok(paths.some((path) => path.endsWith('.recommended')));
  assert.ok(paths.some((path) => path.endsWith('.turnoverSek')));
  assert.throws(() => assertAnalysisPackMarketBlind(leak), /denied current-market fields/);

  const contaminated = syntheticLegs();
  contaminated[0].entries[0].market_rank = 1;
  await assert.rejects(() => buildAnalysisPackV3Files(packInput(contaminated)), /denied current-market fields/);
});

test('D1 large leg files split deterministically without truncating entries', async () => {
  const limit = 3500;
  const input = packInput(syntheticLegs({ entriesPerLeg: 4, padding: 'x'.repeat(900) }));
  const first = await buildAnalysisPackV3Files(input, { maxFileBytes: limit });
  const second = await buildAnalysisPackV3Files(input, { maxFileBytes: limit });
  assert.deepEqual(first.manifest.expected_files, second.manifest.expected_files);
  assert.ok(first.files.some((file) => file.name.includes('_part_')));
  assert.ok(first.files.every((file) => file.bytes <= limit));

  const legFiles = first.files.filter((file) => /^\d{2}_leg_\d/.test(file.name));
  const ids = legFiles.flatMap((file) => file.payload.entries.map((entry) => entry.race_entry_id));
  assert.equal(ids.length, 32);
  assert.equal(new Set(ids).size, 32);
  assert.deepEqual(ids.sort(), syntheticLegs({ entriesPerLeg: 4 }).flatMap((leg) => leg.entries.map((entry) => entry.race_entry_id)).sort());
});

function seedAsOfRound(db) {
  db.prepare(`INSERT INTO game_rounds (id,game_type,round_date,scheduled_start_at,bet_stop_at,status) VALUES ('round_d1','V85','2099-01-02','2099-01-02T12:10:00Z','2099-01-02T12:00:00Z','upcoming')`).run();
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('official_before','official_provider','game:round_d1','2099-01-02T11:00:00Z','hash-before','normalized_verified_subset')`).run();
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('official_after','official_provider','game:round_d1','2099-01-02T12:05:00Z','hash-after','normalized_verified_subset')`).run();
  for (let leg = 1; leg <= 8; leg += 1) {
    const track = `track_${leg}`;
    const race = `race_${leg}`;
    const horse = `horse_${leg}`;
    const driver = `driver_${leg}`;
    const trainer = `trainer_${leg}`;
    const entry = `entry_${leg}`;
    db.prepare(`INSERT INTO tracks (id,canonical_name,country_code) VALUES (?,?,'SE')`).run(track, `Synthetic Track ${leg}`);
    db.prepare(`INSERT INTO track_external_ids (track_id,source_type,external_id) VALUES (?,'official',?)`).run(track, String(100 + leg));
    db.prepare(`INSERT INTO horses (id,canonical_name) VALUES (?,?)`).run(horse, `Synthetic Horse ${leg}`);
    db.prepare(`INSERT INTO horse_external_ids (horse_id,source_type,external_id) VALUES (?,'official',?)`).run(horse, String(200 + leg));
    db.prepare(`INSERT INTO drivers (id,canonical_name) VALUES (?,?)`).run(driver, `Synthetic Driver ${leg}`);
    db.prepare(`INSERT INTO driver_external_ids (driver_id,source_type,external_id) VALUES (?,'official',?)`).run(driver, String(300 + leg));
    db.prepare(`INSERT INTO trainers (id,canonical_name) VALUES (?,?)`).run(trainer, `Synthetic Trainer ${leg}`);
    db.prepare(`INSERT INTO trainer_external_ids (trainer_id,source_type,external_id) VALUES (?,'official',?)`).run(trainer, String(400 + leg));
    db.prepare(`INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,status) VALUES (?,?, '2099-01-02', ?, ?,2140,'auto','upcoming')`).run(race, track, leg, `2099-01-02T12:${String(9 + leg).padStart(2, '0')}:00Z`);
    db.prepare(`INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES ('round_d1',?,?)`).run(leg, race);
    db.prepare(`INSERT INTO race_entries (id,race_id,horse_id,driver_id,trainer_id,start_number,actual_lane,start_tier,handicap_m,actual_start_distance_m,scratched) VALUES (?,?,?,?,?,?,?,1,0,2140,0)`).run(entry, race, horse, driver, trainer, leg, leg);
    const raceFields = JSON.stringify({ date: '2099-01-02', raceNumber: leg, distanceM: 2140, startMethod: 'auto', scheduledStartAt: `2099-01-02T12:${String(9 + leg).padStart(2, '0')}:00Z`, trackExternalId: String(100 + leg), status: 'upcoming' });
    const entryFields = JSON.stringify({ startNumber: leg, postPosition: leg, startTier: 1, handicapM: 0, actualStartDistanceM: 2140, scratched: false, scratchSemanticsVerified: true, horseExternalId: String(200 + leg), driverExternalId: String(300 + leg), trainerExternalId: String(400 + leg) });
    db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race', ?, 'official_before','2099-01-02T11:00:00Z',?,'normalized_verified_subset')`).run(`obs_race_${leg}`, race, raceFields);
    db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race_entry', ?, 'official_before','2099-01-02T11:00:00Z',?,'normalized_verified_subset')`).run(`obs_entry_${leg}`, entry, entryFields);
  }
}

test('admin Step 1 pack response freezes Form snapshots for the exported pack', async () => {
  const { env, db } = createTestEnv();
  seedAsOfRound(db);
  const response = await createAnalysisPackV3Response(env,'round_d1',{asOf:'2099-01-02T11:30:00Z'});
  assert.equal(response.status,200);
  const manifest = await response.json();
  const rows = db.prepare('SELECT game_round_id,step1_pack_id,as_of,form_version,used_starts FROM analysis_entry_form_snapshots ORDER BY leg_number').all();
  assert.equal(rows.length,8);
  assert.equal(new Set(rows.map(row=>row.step1_pack_id)).size,1);
  assert.equal(rows[0].step1_pack_id,manifest.pack_id);
  assert.equal(rows[0].game_round_id,'round_d1');
  assert.equal(rows[0].as_of,manifest.as_of);
  assert.equal(rows[0].form_version,'horse-form-index-v1');
  assert.equal(rows[0].used_starts,0);
});

test('D1 as-of guard passes current target state and rejects later-state leakage into replay', async () => {
  const { env, db } = createTestEnv();
  seedAsOfRound(db);
  const clean = await assertAnalysisPackReplaySafe(env, 'round_d1', '2099-01-02T11:30:00Z');
  assert.equal(clean.checked_entries, 8);
  assert.equal(clean.checked_races, 8);
  assert.equal(clean.as_of, '2099-01-02T11:30:00.000Z');

  db.prepare(`UPDATE race_entries SET actual_lane=9 WHERE id='entry_1'`).run();
  db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('obs_entry_1_after','race_entry','entry_1','official_after','2099-01-02T12:05:00Z',?,'normalized_verified_subset')`).run(JSON.stringify({ startNumber: 1, postPosition: 9, startTier: 1, handicapM: 0, actualStartDistanceM: 2140, scratched: false, scratchSemanticsVerified: true, horseExternalId: '201', driverExternalId: '301', trainerExternalId: '401' }));

  await assert.rejects(
    () => assertAnalysisPackReplaySafe(env, 'round_d1', '2099-01-02T12:10:00Z'),
    /refusing a potentially contaminated replay.*actual_lane/
  );
});


test('D1 Step 1 excludes editorial and interview signals entirely', async () => {
  const { env, db } = createTestEnv();
  seedAsOfRound(db);
  db.prepare("INSERT INTO source_records (id,source_type,external_id,fetched_at,quality_status) VALUES ('editorial-step1','editorial_manual','synthetic','2099-01-02T11:10:00Z','manual_structured')").run();

  db.prepare("INSERT INTO editorial_items (id,race_entry_id,horse_id,speaker_name,speaker_role,published_at,source_name,rights_status,source_record_id) VALUES ('editorial-trainer','entry_1','horse_1','Synthetic Trainer','trainer','2099-01-02T11:05:00Z','Synthetic','structured_only','editorial-step1')").run();
  db.prepare("INSERT INTO editorial_signals (id,editorial_item_id,signal_type,value_text,polarity,fact_or_opinion,confidence) VALUES ('signal-trainer','editorial-trainer','tactics','offensive','positive','opinion',0.8)").run();

  const pack = await createPreMarketAnalysisPackV3(env,'round_d1',{asOf:'2099-01-02T11:30:00Z'});
  const leg1 = pack.files.find((file) => file.name === '01_leg_1.json').payload;
  const signals = leg1.entries.find((entry) => entry.race_entry_id === 'entry_1').current_signals;
  assert.deepEqual(signals, []);
  assert.equal(Object.hasOwn(pack.manifest.source_family_coverage, 'editorial_signals'), false);
  assert.equal(Object.hasOwn(pack.manifest.source_freshness, 'editorial'), false);
});


function seedWideStep1Round(db) {
  db.prepare(`INSERT INTO tracks (id,canonical_name,country_code) VALUES ('wide_track','Wide Synthetic Track','SE')`).run();
  db.prepare(`INSERT INTO game_rounds (id,game_type,round_date,scheduled_start_at,bet_stop_at,status) VALUES ('wide_round','V85','2099-02-01','2099-02-01T13:00:00Z','2099-02-01T12:55:00Z','upcoming')`).run();
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('wide_official','official_provider','game:wide_round','2099-02-01T11:00:00Z','wide-hash','normalized_verified_subset')`).run();
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('wide_official_future','official_provider','game:wide_round:future','2099-02-01T12:00:00Z','wide-future-hash','normalized_verified_subset')`).run();
  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('wide_editorial','editorial_manual','wide-editorial','2099-02-01T11:05:00Z','wide-editorial-hash','manual_structured')`).run();

  const counts = [16,16,16,16,16,16,16,16];
  let serial = 0;
  for (let leg = 1; leg <= 8; leg += 1) {
    const race = `wide_race_${leg}`;
    db.prepare(`INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,status) VALUES (?,'wide_track','2099-02-01',?, ?,2140,'auto','upcoming')`)
      .run(race, leg, `2099-02-01T13:${String(leg).padStart(2,'0')}:00Z`);
    db.prepare(`INSERT INTO game_legs (game_round_id,leg_number,race_id) VALUES ('wide_round',?,?)`).run(leg,race);
    const raceFields = JSON.stringify({ date:'2099-02-01', raceNumber:leg, distanceM:2140, startMethod:'auto', scheduledStartAt:`2099-02-01T13:${String(leg).padStart(2,'0')}:00Z`, status:'upcoming' });
    db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race', ?, 'wide_official','2099-02-01T11:00:00Z',?,'normalized_verified_subset')`)
      .run(`wide_obs_race_${leg}`,race,raceFields);

    for (let start = 1; start <= counts[leg - 1]; start += 1) {
      serial += 1;
      const horse = `wide_horse_${serial}`;
      const driver = `wide_driver_${serial}`;
      const trainer = `wide_trainer_${serial}`;
      const entry = `wide_entry_${serial}`;
      db.prepare(`INSERT INTO horses (id,canonical_name) VALUES (?,?)`).run(horse,`Wide Horse ${serial}`);
      db.prepare(`INSERT INTO drivers (id,canonical_name) VALUES (?,?)`).run(driver,`Wide Driver ${serial}`);
      db.prepare(`INSERT INTO trainers (id,canonical_name) VALUES (?,?)`).run(trainer,`Wide Trainer ${serial}`);
      db.prepare(`INSERT INTO race_entries (id,race_id,horse_id,driver_id,trainer_id,start_number,actual_lane,start_tier,handicap_m,actual_start_distance_m,scratched) VALUES (?,?,?,?,?,?,?,1,0,2140,0)`)
        .run(entry,race,horse,driver,trainer,start,start);
      const entryFields = JSON.stringify({ startNumber:start, postPosition:start, startTier:1, handicapM:0, actualStartDistanceM:2140, scratched:false, scratchSemanticsVerified:true, horseName:`Wide Horse ${serial}`, driverName:`Wide Driver ${serial}`, trainerName:`Wide Trainer ${serial}` });
      db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES (?, 'race_entry', ?, 'wide_official','2099-02-01T11:00:00Z',?,'normalized_verified_subset')`)
        .run(`wide_obs_entry_${serial}`,entry,entryFields);
      db.prepare(`INSERT INTO editorial_items (id,race_entry_id,horse_id,speaker_name,speaker_role,published_at,source_name,rights_status,source_record_id) VALUES (?,?,?,?, 'trainer','2099-02-01T11:02:00Z','Synthetic','structured_only','wide_editorial')`)
        .run(`wide_editorial_item_${serial}`,entry,horse,`Trainer ${serial}`);
      db.prepare(`INSERT INTO editorial_signals (id,editorial_item_id,signal_type,value_text,polarity,fact_or_opinion,confidence) VALUES (?,?, 'tactics','normal','neutral','fact',0.7)`)
        .run(`wide_editorial_signal_${serial}`,`wide_editorial_item_${serial}`);
    }
  }
  for (let leg = 1; leg <= 8; leg += 1) {
    const historyRace = `wide_history_race_${leg}`;
    const officialSource = `wide_history_official_${leg}`;
    const xlabsSource = `wide_history_xlabs_${leg}`;
    db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES (?,'official_provider',?,'2099-01-20T15:00:00Z',?,'normalized_verified_subset')`)
      .run(officialSource,`history:${leg}`,`history-official-hash-${leg}`);
    db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES (?,'xlabs_race_json',?,'2099-01-20T15:05:00Z',?,'normalized_verified_subset')`)
      .run(xlabsSource,`history-xlabs:${leg}`,`history-xlabs-hash-${leg}`);
    db.prepare(`INSERT INTO races (id,track_id,race_date,race_number,scheduled_start_at,distance_m,start_method,field_size,race_name,main_class,status,source_quality) VALUES (?,'wide_track','2099-01-20',? ,?,2140,'auto',16,'Synthetic history','Klass I','result','normalized_verified_subset')`)
      .run(historyRace,leg,`2099-01-20T13:${String(leg).padStart(2,'0')}:00Z`);

    for (let start = 1; start <= 16; start += 1) {
      const index = (leg - 1) * 16 + start;
      const historyEntry = `wide_history_entry_${index}`;
      db.prepare(`INSERT INTO race_entries (id,race_id,horse_id,driver_id,trainer_id,start_number,actual_lane,start_tier,handicap_m,actual_start_distance_m,scratched,data_quality) VALUES (?,?,?,?,?,?,?,?,?,?,0,'synthetic')`)
        .run(historyEntry,historyRace,`wide_horse_${index}`,`wide_driver_${index}`,`wide_trainer_${index}`,start,start,1,0,2140);
      db.prepare(`INSERT INTO race_results (race_entry_id,placing,gallop,disqualified,result_status,source_record_id) VALUES (?,?,?,?, 'official',?)`)
        .run(historyEntry,start,start % 13 === 0 ? 1 : 0,0,officialSource);
      db.prepare(`INSERT INTO equipment (id,race_entry_id,shoes_front,shoes_rear,barefoot_front,barefoot_rear,sulky_type,verification_status,source_record_id) VALUES (?,?, 'shod','shod',0,0,'standard','reported',?)`)
        .run(`wide_history_equipment_${index}`,historyEntry,officialSource);
      db.prepare(`INSERT INTO xlabs_intervals
        (id,race_entry_id,source_record_id,interval_start_m,interval_end_m,elapsed_ms,km_pace_ms,
         measured_distance_m,local_target_frame_count,local_window_frame_count,local_frame_coverage,
         eligibility_status,mapper_version)
        VALUES (?,?,?,0,100,7200,72000,100,11,11,1,'valid','xlabs-intervals-v2')`)
        .run(`wide_history_interval_${index}`,historyEntry,xlabsSource);
      db.prepare(`INSERT INTO xlabs_data (id,race_entry_id,first_200_time,last_400_time,actual_distance_m,extra_distance_m,quality_status,source_record_id)
        VALUES (?,?,'1.12,0 min/km','1.11,0 min/km',2160,20,'xlabs-telemetry-v1',?)`)
        .run(`wide_history_xlabs_data_${index}`,historyEntry,xlabsSource);
      db.prepare(`INSERT INTO equipment (id,race_entry_id,shoes_front,shoes_rear,barefoot_front,barefoot_rear,sulky_type,verification_status,source_record_id) VALUES (?,?, 'shod','shod',0,0,'standard','reported','wide_official')`)
        .run(`wide_current_equipment_${index}`,`wide_entry_${index}`);
    }
  }

  db.prepare(`INSERT INTO source_records (id,source_type,external_id,fetched_at,content_hash,quality_status) VALUES ('wide_xlabs_future','xlabs_race_json','wide-future-xlabs','2099-02-01T12:00:00Z','wide-future-xlabs-hash','normalized_verified_subset')`).run();
  db.prepare(`INSERT INTO equipment (id,race_entry_id,shoes_front,shoes_rear,barefoot_front,barefoot_rear,sulky_type,verification_status,source_record_id)
    VALUES ('wide_future_equipment','wide_history_entry_1','barefoot','barefoot',1,1,'american','reported','wide_official_future')`).run();
  db.prepare(`INSERT INTO xlabs_intervals
    (id,race_entry_id,source_record_id,interval_start_m,interval_end_m,elapsed_ms,km_pace_ms,
     measured_distance_m,local_target_frame_count,local_window_frame_count,local_frame_coverage,
     eligibility_status,mapper_version)
    VALUES ('wide_future_interval','wide_history_entry_1','wide_xlabs_future',0,100,6000,60000,100,11,11,1,'valid','xlabs-intervals-v2')`).run();

  db.prepare(`INSERT INTO normalized_observations (id,entity_type,entity_id,source_record_id,observed_at,fields_json,quality_status) VALUES ('wide_obs_entry_future', 'race_entry', 'wide_entry_1', 'wide_official_future','2099-02-01T12:00:00Z',?,'normalized_verified_subset')`)
    .run(JSON.stringify({ startNumber:1, postPosition:99, startTier:1, handicapM:0, actualStartDistanceM:2140, scratched:false, scratchSemanticsVerified:true }));
  assert.equal(serial,128);
}

test('D1 Step 1 handles a full 128-entry round without truncation, market leakage or post-as-of leakage', async () => {
  const { env, db, d1Metrics } = createTestEnv();
  seedWideStep1Round(db);
  db.prepare(`INSERT INTO race_positions
    (id,race_entry_id,observed_at_m,leader,event_json,source_record_id,evidence_type,confidence,classification_version)
    VALUES ('wide_trip_1','wide_history_entry_1',500,1,?,'wide_history_xlabs_1','calculated_xlabs',0.95,'xlabs-trip-classification-v1')`)
    .run(JSON.stringify({ scenario_key:'leader', scenario_label:'Spets' }));

  const pack = await createPreMarketAnalysisPackV3(env,'wide_round',{asOf:'2099-02-01T11:30:00Z'});
  await persistAnalysisFormSnapshots(env,pack);
  assert.ok(
    d1Metrics.statements < 400,
    `production-sized Step 1 export exceeded D1 statement budget: ${d1Metrics.statements}`
  );
  const legFiles = pack.files.filter((file) => /^\d{2}_leg_\d/.test(file.name));
  const entries = legFiles.flatMap((file) => file.payload.entries || []);

  assert.equal(legFiles.length,8);
  assert.equal(entries.length,128);
  assert.equal(new Set(entries.map((entry) => entry.race_entry_id)).size,128);
  assert.equal(new Set(entries.map((entry) => entry.current_facts.driver.id)).size,128);
  assert.equal(new Set(entries.map((entry) => entry.current_facts.trainer.id)).size,128);
  assert.equal(entries.filter((entry) => (entry.current_signals || []).length > 0).length,0);
  assert.equal(entries.find((entry) => entry.race_entry_id === 'wide_entry_1').current_facts.actual_lane,1);
  assert.equal(entries.filter((entry) => entry.history_selection?.counts?.totalSafe === 1).length,128);
  assert.equal(entries.filter((entry) => entry.relevant_history?.length === 1).length,128);
  assert.equal(entries.find((entry) => entry.race_entry_id === 'wide_entry_1').relevant_history[0].trip_scenario_500m_remaining.scenario_key,'leader');
  assert.ok(legFiles.every((file) => file.payload.track_analysis?.contract_version === 'kentaurai-track-analysis-v1'));
  assert.equal(pack.manifest.source_family_coverage.trip_scenario_selected_history.observed,1);
  assert.equal(entries.filter((entry) => entry.xlabs?.evidence_profile?.features?.opening_100_km_pace_ms?.measurement_depth?.measured_starts === 1).length,128);
  assert.equal(entries.filter((entry) => entry.features?.person_context?.driver?.baseline_365d?.starts === 1).length,128);
  assert.equal(entries.filter((entry) => entry.features?.race_priors?.priors?.race_outcome?.win_rate?.sample_size > 0).length,128);
  assert.equal(pack.manifest.source_family_coverage.relevant_history.observed,128);
  assert.equal(pack.manifest.source_family_coverage.xlabs_measured_history.observed,128);
  assert.equal(Object.hasOwn(pack.manifest.source_family_coverage,'editorial_signals'),false);
  assert.equal(pack.manifest.contains_current_market,false);
  assert.equal(pack.files.some((file) => file.content.includes('wide_official_future')),false);
  assert.equal(pack.files.some((file) => file.content.includes('wide_xlabs_future')),false);
  for (const file of pack.files) assert.equal(findAnalysisPackMarketLeaks(file.payload).length,0);
});

test('standalone round export covers all 128 starters and verified history/market without registering anything', async () => {
  const { buildRoundDataExport } = await import('../src/round-data-export.js');
  const { env, db, d1Metrics } = createTestEnv();
  seedWideStep1Round(db);
  db.prepare("UPDATE game_rounds SET game_type='V86' WHERE id='wide_round'").run();
  db.prepare("INSERT INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES ('export-ok','wide_round',1,'wide_entry_1','2099-02-01T11:10:00Z',42,1,'wide_official'),('export-after','wide_round',1,'wide_entry_1','2099-02-01T11:15:00Z',99,1,'wide_official_future')").run();
  db.prepare("INSERT INTO odds_snapshots (id,race_entry_id,captured_at,market_type,odds,source_record_id) VALUES ('export-win','wide_entry_1','2099-02-01T11:15:00Z','win',3.2,'wide_official')").run();
  const result=await buildRoundDataExport(env,'wide_round',{asOf:'2099-02-01T11:30:00Z'});
  const data=JSON.parse(result.content);
  const entries=data.sports.legs.flatMap(leg=>leg.entries);
  assert.equal(data.sports.legs.length,8);
  assert.equal(data.collection.status,'complete');
  assert.equal(data.collection.analysis_ready,true);
  assert.deepEqual(data.collection.unavailable_sections,[]);
  assert.equal(entries.length,128);
  assert.equal(new Set(entries.map(entry=>entry.race_entry_id)).size,128);
  assert.ok(entries.every(entry=>entry.current_facts.horse.name&&entry.relevant_history.length===1&&entry.horse_form_index&&entry.stored_history_context.last_12_months.starts===1));
  assert.equal(entries[0].current_facts.actual_lane,1);
  assert.equal(data.market.betting[0].latest.market_ownership_percent,42);
  assert.equal(data.market.betting[0].snapshot_count,1);
  assert.equal(data.market.odds[0].latest.odds,3.2);
  assert.ok(data.sports.legs.every(leg=>leg.starting_position_by_race_type));
  const metric=entries[0].features.performance.families.capacity.metrics.best_relevant_xlabs_last400_km_seconds;
  assert.equal(metric.value,71);
  const fields=data.reading_guide.evidence_envelope.fields;
  const meta=Object.fromEntries(fields.map((key,i)=>[key,data.evidence_catalog[metric.evidence_ref][i]]));
  assert.equal(meta.sample_size,1);assert.equal(meta.evidence_level,'B');
  const sourceIndices=entries[0].features.performance.families.capacity.provenance.source_refs.catalog_indices;
  assert.ok(sourceIndices.length>0&&sourceIndices.every(index=>data.source_ref_catalog[index].source_record_id));
  assert.equal(data.sports.person_form_scope.start_date,'2098-02-01');
  assert.equal(Object.values(data.sports.track_contexts)[0].population_scope.national_baseline_included,false);
  for(const leg of data.sports.legs){
    const scope=leg.xlabs_diagnostics.population_shift.population_scope;
    assert.equal(scope.type,'selected_track_last_365_days');
    assert.equal(scope.national_baseline,false);
    assert.equal(scope.track_id,leg.race.track.id);
  }
  assert.equal(Object.keys(data.sports.driver_form_sport).length,128);
  assert.equal(Object.keys(data.sports.trainer_form).length,128);
  assert.equal(Object.keys(data.market.driver_form_with_historical_market).length,128);
  const { getCalendarYearPersonFormsBatch, getCalendarYearDetailForm }=await import('../src/entity-detail-calendar-statistics.js');
  const opts={asOfDate:'2099-02-01',asOfInstant:'2099-02-01T11:30:00Z',year:2099,formAcrossYears:true,formTargetDate:'2099-02-01'};
  for(const [role,id] of [['drivers','wide_driver_1'],['trainers','wide_trainer_1']]){
    const single=await getCalendarYearDetailForm(env,role,id,opts);
    const batch=await getCalendarYearPersonFormsBatch(env,role,[id],opts);
    assert.deepEqual(batch.get(id),single.formLast);
  }
  assert.equal(Object.keys(data.sports.track_contexts).length,1);
  assert.ok(!result.content.includes('wide_editorial'));
  assert.ok(!result.content.includes('current_signals'));
  assert.ok(!result.content.includes('system_policy'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM analysis_entry_form_snapshots').get().n,0);
  assert.equal(d1Metrics.runs||0,0);
  assert.equal(result.metrics.rowsWritten,0);
  assert.ok(result.metrics.statements<450);
  assert.equal(result.bytes,new TextEncoder().encode(result.content).byteLength);
  console.info('standalone wide fixture', JSON.stringify({bytes:result.bytes,...result.metrics}));
});

test('standalone V75 and GS75 exports contain all seven legs, including scratches, and reject closed round',async()=>{
  const {buildRoundDataExport}=await import('../src/round-data-export.js');
  for(const type of ['V75','GS75']){
    const {db,env}=createTestEnv();
    seedAsOfRound(db);
    db.prepare('UPDATE game_rounds SET game_type=? WHERE id=?').run(type,'round_d1');
    db.prepare('DELETE FROM game_legs WHERE game_round_id=? AND leg_number=8').run('round_d1');
    db.prepare("UPDATE normalized_observations SET fields_json=json_set(fields_json,'$.scratched',json('true')) WHERE id='obs_entry_7'").run();
    const result=await buildRoundDataExport(env,'round_d1',{asOf:'2099-01-02T11:30:00Z'});
    const output=JSON.parse(result.content);
    assert.equal(output.round.game_type,type);
    assert.equal(output.sports.legs.length,7);
    assert.equal(output.sports.legs[6].entries[0].current_facts.scratched,true);
    assert.equal(output.sports.legs[6].entries[0].features,null);
    assert.equal(output.sports.legs[6].entries[0].horse_form_index,null);
    await assert.rejects(buildRoundDataExport(env,'round_d1',{asOf:'2099-01-02T12:00:00Z'}),/round_closed/);
  }
});

test('authenticated full round export delivers an exact-byte JSON attachment through the Worker',async t=>{
  const {db,env,d1Metrics,objects}=createTestEnv();
  seedAsOfRound(db);
  db.prepare("UPDATE game_rounds SET game_type='V86' WHERE id='round_d1'").run();
  env.APP_PASSWORD='synthetic-test-secret';
  t.mock.timers.enable({apis:['Date'],now:new Date('2099-01-02T11:30:00Z')});
  const {createAppSessionCookie}=await import('../src/app-auth.js');
  const {default:worker}=await import('../src/worker-v079.js');
  const cookie=(await createAppSessionCookie(env)).split(';')[0];
  const response=await worker.fetch(new Request('https://test.invalid/app/api/round-export?round_id=round_d1',{
    headers:{cookie,'x-kentaurai-export':'1','sec-fetch-site':'same-origin'}
  }),env,{});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/^application\/json/);
  assert.match(response.headers.get('content-disposition'),/^attachment; filename="kentaurai-V86-2099-01-02-[0-9]{8}T[0-9]{9}Z[.]json"$/);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const bytes=new Uint8Array(await response.arrayBuffer());
  assert.equal(Number(response.headers.get('x-export-bytes')),bytes.byteLength);
  const data=JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(data.sports.legs.length,8);
  assert.equal(data.contract_version,'kentaurai-round-data-export-v1');
  assert.equal(d1Metrics.runs||0,0);
  assert.equal(objects.size,0);
  assert.equal(Number(response.headers.get('x-export-rows-read'))>0,true);
  assert.equal(Number(response.headers.get('x-export-statements')),data.collection.statements);
  assert.equal(response.headers.get('x-export-first-incomplete'),'');
  assert.equal(response.headers.get('x-export-first-reason'),'');
  const reads=d1Metrics.statements;
  const duplicate=await worker.fetch(new Request('https://test.invalid/app/api/round-export?round_id=round_d1',{
    headers:{cookie,'x-kentaurai-export':'1','sec-fetch-site':'same-origin'}
  }),env,{});
  assert.equal(duplicate.status,429);
  assert.equal(d1Metrics.statements,reads);
});

test('standalone observation selection uses indexed recent ranges and exact fallback without changing as-of evidence',async()=>{
  const {loadLatestObservations}=await import('../src/analysis-pack-v3.js');
  const {db,env}=createTestEnv();
  const insertSource=db.prepare("INSERT INTO source_records(id,source_type,external_id,fetched_at,quality_status) VALUES (?,'official_provider',?,?,'normalized_verified_subset')");
  const insertObs=db.prepare("INSERT INTO normalized_observations(id,entity_type,entity_id,source_record_id,observed_at,fields_json) VALUES (?,'horse',?,?,?,?)");
  const add=(id,horse,date,fetched=date)=>{insertSource.run('src-'+id,'fixture:'+id,fetched);insertObs.run(id,horse,'src-'+id,date,JSON.stringify({name:id}));};
  add('old','recent','2026-01-01T10:00:00Z');
  add('recent-a','recent','2026-12-24T11:00:00Z');
  add('recent-z','recent','2026-12-24T12:00:00+01:00');
  add('future','recent','2026-12-25T13:00:00Z');
  add('late-fetch','recent','2026-12-25T11:00:00Z','2026-12-25T13:00:00Z');
  add('old-only','fallback','2026-01-02T10:00:00Z');
  add('boundary','boundary','2026-12-17T01:00:00+01:00');
  const captures=[];const prepare=env.DB.prepare.bind(env.DB);
  env.DB.prepare=sql=>{const statement=prepare(sql),bind=statement.bind.bind(statement);statement.bind=(...args)=>{captures.push({sql,args});return bind(...args)};return statement};
  const ids=['recent','fallback','boundary','absent'],asOf='2026-12-25T12:30:00Z';
  const optimized=await loadLatestObservations(env,'horse',ids,asOf,{standaloneRoundExport:true});
  assert.equal(optimized.get('recent').fields.name,'recent-z');
  assert.equal(optimized.get('fallback').fields.name,'old-only');
  assert.equal(optimized.get('boundary').fields.name,'boundary');
  assert.equal(optimized.has('absent'),false);
  assert.equal(captures.length,2);
  assert.deepEqual(captures[1].args.slice(1,-2),['fallback','boundary','absent']);
  const plan=db.prepare('EXPLAIN QUERY PLAN '+captures[0].sql).all(...captures[0].args).map(row=>row.detail).join('\n');
  assert.match(plan,/SEARCH o USING INDEX idx_normalized_observations_entity .*observed_at/);
  assert.match(plan,/SEARCH sr USING INDEX .*source_records.*\(id=\?\)/);
  assert.doesNotMatch(plan,/SCAN sr/);
  const old=await loadLatestObservations(env,'horse',ids,asOf);
  assert.deepEqual(optimized,old);
  const {loadStandaloneRoundObservations}=await import('../src/analysis-pack-v3.js');
  db.prepare("INSERT INTO normalized_observations(id,entity_type,entity_id,source_record_id,observed_at,fields_json) VALUES ('driver-recent','driver','recent','src-recent-a','2026-12-24T11:00:00Z','{\"name\":\"driver\"}')").run();
  const baselineDriver=await loadLatestObservations(env,'driver',['recent','absent'],asOf);
  captures.length=0;
  const combined=await loadStandaloneRoundObservations(env,{horse:ids,driver:['recent','absent']},asOf);
  assert.deepEqual(combined.horse,old);assert.deepEqual(combined.driver,baselineDriver);
  assert.equal(captures.length,2,'typed selectors share the same two indexed reads');
  const combinedPlan=db.prepare('EXPLAIN QUERY PLAN '+captures[0].sql).all(...captures[0].args).map(row=>row.detail).join('\n');
  assert.match(combinedPlan,/SEARCH o USING INDEX idx_normalized_observations_entity .*observed_at/);
  assert.doesNotMatch(combinedPlan,/SCAN sr/);
});


test('budget-limited export preserves verified round, history and market, marks unfinished Form and never reads again',async()=>{
  const { buildRoundDataExport, ROUND_EXPORT_LIMITS } = await import('../src/round-data-export.js');
  const {env,db}=createTestEnv();seedWideStep1Round(db);
  db.prepare("UPDATE game_rounds SET game_type='V86' WHERE id='wide_round'").run();
  db.prepare("INSERT INTO betting_snapshots (id,game_round_id,leg_number,race_entry_id,captured_at,bet_percent,market_rank,source_record_id) VALUES ('limited-bet','wide_round',1,'wide_entry_1','2099-02-01T11:10:00Z',42,1,'wide_official')").run();
  const original=env.DB;let stopped=false,requestsAfterStop=0,formTargets=0;
  env.DB={prepare(sql){const stmt=original.prepare(sql);function wrap(bound){return {bind(...args){return wrap(stmt.bind(...args));},async all(){if(stopped)requestsAfterStop++;const result=await bound.all();if(sql.includes('WITH distinct_candidates')&&++formTargets===2){result.meta.rows_read=ROUND_EXPORT_LIMITS.rowsRead;stopped=true;}return result;}};}return wrap(stmt);}};
  const result=await buildRoundDataExport(env,'wide_round',{asOf:'2099-02-01T11:30:00Z',limits:ROUND_EXPORT_LIMITS});
  const data=JSON.parse(result.content);
  assert.equal(data.collection.status,'limited');assert.equal(data.collection.analysis_ready,false);assert.equal(data.collection.statements,result.metrics.statements);assert.match(result.filename,/-begransad[.]json$/);
  assert.equal(data.sports.legs.length,8);assert.equal(data.sports.legs.flatMap(leg=>leg.entries).length,128);
  assert.equal(data.market.betting[0].latest.market_ownership_percent,42);
  assert.equal(data.collection.sections.current_facts.status,'complete');
  assert.equal(data.collection.sections.relevant_history.status,'complete');
  assert.equal(data.collection.sections.market.status,'complete');
  assert.equal(data.collection.sections.horse_form.status,'partial');
  assert.equal(data.collection.sections.horse_form.completed,1);
  assert.equal(data.collection.first_incomplete_section,'horse_form');
  assert.equal(data.collection.first_incomplete_reason,'read_budget');
  assert.equal(result.firstReason,'read_budget');
  assert.equal(result.filename,'kentaurai-V86-2099-02-01-20990201T113000000Z-begransad.json');
  assert.ok(data.sports.legs[0].entries.every(entry=>entry.horse_form_index));
  assert.ok(data.sports.legs[1].entries.every(entry=>entry.horse_form_index===null));
  assert.equal(data.coverage.source_families.xlabs_measured_history,null);
  assert.equal(requestsAfterStop,0);assert.equal(result.metrics.rowsWritten,0);
  assert.equal(data.collection.rows_read,result.metrics.rowsRead);
});
