import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../src/worker-settings.js';
import releaseWorker from '../src/worker-v064.js';
import { createAppSessionCookie } from '../src/app-auth.js';
import {
  getTrackDetail,
  getTrackCoverage,
  getTrackHomeTrainers,
  getTrackLaneStats,
  listTracks,
  trackDistanceGroup
} from '../src/routes/tracks.js';
import { createTestEnv } from './helpers/d1.js';
import { getTrackLaneStatsV064 } from '../src/routes/tracks-v064.js';

function seedTrackData(db) {
  db.prepare(`INSERT INTO tracks (
    id, canonical_name, city, country_code, lap_length_m, home_stretch_m,
    curve_radius_m, banking_degrees, width_m, surface, open_stretch_lanes,
    angled_mobile_wing, start_notes, track_notes, street_address, postal_code, website_url
  ) VALUES (
    'track-a', 'Synthetic Track', 'Teststad', 'SE', 1000, 200,
    85.5, 12.0, 22.0, 'grus', 1, 1, 'Syntetisk startnotering', 'Syntetisk bannotering',
    'Testgatan 1', '123 45', 'https://example.test/track'
  )`).run();
  db.prepare(`INSERT INTO track_external_ids (track_id, source_type, external_id) VALUES ('track-a','official','88')`).run();
  db.prepare(`INSERT INTO tracks (id, canonical_name, city, country_code) VALUES ('track-b','Another Track','Annanstad','SE')`).run();

  for (const [id, date, distance, method] of [
    ['race-1', '2026-06-01', 2140, 'auto'],
    ['race-2', '2026-06-02', 2148, 'autostart'],
    ['race-3', '2025-06-03', 2140, 'auto'],
    ['race-4', '2026-06-04', 2640, 'volte'],
    ['race-5', '2026-06-05', 3000, 'auto'],
    ['race-6', '2026-06-06', 2700, 'auto']
  ]) db.prepare(`INSERT INTO races (id, track_id, race_date, race_number, distance_m, start_method, status) VALUES (?, 'track-a', ?, 1, ?, ?, 'results')`).run(id, date, distance, method);

  for (let i = 1; i <= 9; i += 1) db.prepare(`INSERT INTO horses (id, canonical_name) VALUES (?, ?)`).run(`horse-${i}`, `Synthetic Horse ${i}`);

  const entries = [
    ['entry-1','race-1','horse-1',1,0,1,0,0],
    ['entry-2','race-1','horse-2',2,0,2,0,1],
    ['entry-3','race-2','horse-3',1,0,1,1,0],
    ['entry-4','race-2','horse-4',2,0,2,0,0],
    ['entry-5','race-2','horse-5',3,1,3,0,0],
    ['entry-6','race-3','horse-6',1,0,1,0,0],
    ['entry-7','race-4','horse-7',1,0,1,0,0],
    ['entry-8','race-5','horse-8',1,0,1,0,0],
    ['entry-9','race-6','horse-9',1,0,1,0,0]
  ];
  for (const [entryId,raceId,horseId,lane,scratched,placing,gallop,disqualified] of entries) {
    db.prepare(`INSERT INTO race_entries (id, race_id, horse_id, start_number, actual_lane, scratched) VALUES (?, ?, ?, ?, ?, ?)`).run(entryId,raceId,horseId,lane,lane,scratched);
    if (!scratched) db.prepare(`INSERT INTO race_results (race_entry_id, placing, gallop, disqualified, result_status) VALUES (?, ?, ?, ?, 'official')`).run(entryId,placing,gallop,disqualified);
  }

  db.prepare(`INSERT INTO trainers (id, canonical_name) VALUES ('trainer-home','Home Trainer')`).run();
  db.prepare(`INSERT INTO trainers (id, canonical_name) VALUES ('trainer-old','Old Home Trainer')`).run();
  db.prepare(`INSERT INTO trainers (id, canonical_name) VALUES ('trainer-private','Unverified Trainer')`).run();
  db.prepare(`INSERT INTO source_records (id, source_type, external_id, fetched_at) VALUES ('source-official','official_provider','game:test','2026-09-01T10:00:00Z')`).run();
  db.prepare(`INSERT INTO source_records (id, source_type, external_id, fetched_at) VALUES ('source-official-old','official_provider','game:test-old','2026-08-01T10:00:00Z')`).run();
  db.prepare(`INSERT INTO source_records (id, source_type, external_id, fetched_at) VALUES ('source-other','synthetic_other','other:test','2026-09-01T10:00:00Z')`).run();

  db.prepare(`INSERT INTO normalized_observations (id, entity_type, entity_id, source_record_id, observed_at, fields_json, quality_status) VALUES ('obs-home','trainer','trainer-home','source-official','2026-09-01T10:00:00Z',?,'normalized_verified_subset')`).run(JSON.stringify({ homeTrackExternalId: '88', homeTrackName: 'Synthetic Track', location: 'Teststad' }));
  db.prepare(`INSERT INTO normalized_observations (id, entity_type, entity_id, source_record_id, observed_at, fields_json, quality_status) VALUES ('obs-old-1','trainer','trainer-old','source-official-old','2026-08-01T10:00:00Z',?,'normalized_verified_subset')`).run(JSON.stringify({ homeTrackExternalId: '88', homeTrackName: 'Synthetic Track' }));
  db.prepare(`INSERT INTO normalized_observations (id, entity_type, entity_id, source_record_id, observed_at, fields_json, quality_status) VALUES ('obs-old-2','trainer','trainer-old','source-official','2026-09-01T10:00:00Z',?,'normalized_verified_subset')`).run(JSON.stringify({ homeTrackExternalId: '99', homeTrackName: 'Other Track' }));
  db.prepare(`INSERT INTO normalized_observations (id, entity_type, entity_id, source_record_id, observed_at, fields_json, quality_status) VALUES ('obs-private','trainer','trainer-private','source-other','2026-09-01T10:00:00Z',?,'normalized_verified_subset')`).run(JSON.stringify({ homeTrackExternalId: '88', homeTrackName: 'Synthetic Track' }));
}

test('track distance grouping mirrors the canonical presentation groups', () => {
  assert.equal(trackDistanceGroup(2140), '2140');
  assert.equal(trackDistanceGroup(2148), '2140');
  assert.equal(trackDistanceGroup(2700), '2640');
  assert.equal(trackDistanceGroup(2740), '2640');
  assert.equal(trackDistanceGroup(2800), 'other-long');
  assert.equal(trackDistanceGroup(3040), '3140');
  assert.equal(trackDistanceGroup(4300), 'other-long');
});

test('track list and detail expose verified profile fields and database coverage', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  const list = await listTracks(env, { limit: 20, offset: 0 });
  assert.equal(list.total, 2);
  assert.equal(list.items[0].name, 'Another Track');
  assert.equal(list.items[1].name, 'Synthetic Track');
  assert.equal(list.items[1].races, 6);

  const detail = await getTrackDetail(env, 'track-a');
  assert.equal(detail.name, 'Synthetic Track');
  assert.equal(detail.city, 'Teststad');
  assert.equal(detail.profile.lapLengthM, 1000);
  assert.equal(detail.profile.homeStretchM, 200);
  assert.equal(detail.profile.curveRadiusM, 85.5);
  assert.equal(detail.profile.openStretchLanes, 1);
  assert.equal(detail.profile.angledMobileWing, true);
  assert.equal(detail.address.street, 'Testgatan 1');
  assert.equal(detail.address.postalCode, '123 45');
  assert.equal(detail.websiteUrl, 'https://example.test/track');
  assert.match(detail.description, /Verifierade mått/);
  assert.match(detail.description, /Syntetisk bannotering/);
  assert.equal(detail.coverage.races, 6);
  assert.equal(detail.coverage.homeTrainers, 1);
  assert.ok(detail.distanceGroups.some((row) => row.key === '2140'));
  assert.ok(detail.distanceGroups.some((row) => row.key === '2640'));
  assert.ok(detail.distanceGroups.some((row) => row.key === 'other-long'));
});


test('track detail exposes current detailed geometry and distance-specific first-turn facts', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  db.prepare(`INSERT INTO track_profile_fact_observations (
    id, track_id, fact_type, numeric_value, evidence_type, source_type, source_url,
    verified_at, layout_effective_from, status
  ) VALUES
    ('profile-old','track-a','width_1640_m',20.0,'verified','measurement','https://example.test/old','2025-01-01T10:00:00Z','2025-01-01','active'),
    ('profile-current','track-a','width_1640_m',21.5,'verified','measurement','https://example.test/current','2026-01-01T10:00:00Z','2026-01-01','active'),
    ('profile-lap','track-a','lap_length_m',1001.0,'verified','measurement','https://example.test/lap','2026-01-01T10:00:00Z','2026-01-01','active'),
    ('profile-stretch','track-a','home_stretch_m',199.0,'verified','measurement','https://example.test/stretch','2026-01-01T10:00:00Z','2026-01-01','active'),
    ('profile-open','track-a','open_stretch_lanes',2.0,'verified','official_sport','https://example.test/open','2026-01-01T10:00:00Z','2026-01-01','active'),
    ('profile-wing','track-a','angled_mobile_wing',0.0,'verified','official_sport','https://example.test/wing','2026-01-01T10:00:00Z','2026-01-01','active'),
    ('profile-radius','track-a','first_turn_radius_m',86.0,'verified','official_sport','https://example.test/radius','2026-01-02T10:00:00Z','2026-01-01','active'),
    ('profile-banking','track-a','first_turn_banking_percent',14.0,'verified','official_sport','https://example.test/banking','2026-01-02T10:00:00Z','2026-01-01','active')`).run();
  db.prepare(`INSERT INTO track_first_turn_distances (
    id, track_id, race_distance_m, start_method, distance_to_first_turn_m,
    evidence_type, source_type, source_url, verified_at, layout_effective_from, status, calculation_note
  ) VALUES
    ('turn-1640','track-a',1640,'auto',176.0,'verified','official_sport','https://example.test/turn-1640','2026-01-03T10:00:00Z','2026-01-01','active',NULL),
    ('turn-2140','track-a',2140,'auto',181.5,'calculated','calculation','https://example.test/turn-2140','2026-01-03T10:00:00Z','2026-01-01','active','Synthetic geometry calculation')`).run();

  const detail = await getTrackDetail(env, 'track-a');
  assert.equal(detail.profile.lapLengthM, 1001);
  assert.equal(detail.profile.homeStretchM, 199);
  assert.equal(detail.profile.openStretchLanes, 2);
  assert.equal(detail.profile.angledMobileWing, false);
  assert.equal(detail.profile.width1640M, 21.5);
  assert.equal(detail.profile.firstTurnRadiusM, 86);
  assert.equal(detail.profile.firstTurnBankingPercent, 14);
  assert.deepEqual(detail.profile.firstTurnDistances.map((row) => ({
    raceDistanceM: row.raceDistanceM,
    startMethod: row.startMethod,
    distanceToFirstTurnM: row.distanceToFirstTurnM,
    evidenceType: row.evidenceType
  })), [
    { raceDistanceM: 1640, startMethod: 'auto', distanceToFirstTurnM: 176, evidenceType: 'verified' },
    { raceDistanceM: 2140, startMethod: 'auto', distanceToFirstTurnM: 181.5, evidenceType: 'calculated' }
  ]);
  assert.equal(detail.profile.evidence.hasVerified, true);
  assert.equal(detail.profile.evidence.hasCalculated, true);
  assert.equal(detail.profile.evidence.layoutEffectiveFrom, '2026-01-01');
});


test('track detail does not fail when a malformed trainer observation exists', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  db.prepare(`
    INSERT INTO normalized_observations (
      id, entity_type, entity_id, source_record_id, observed_at, fields_json, quality_status
    ) VALUES (
      'obs-malformed','trainer','trainer-private','source-official','2026-09-02T10:00:00Z','{not-json}','normalized_verified_subset'
    )
  `).run();

  const detail = await getTrackDetail(env, 'track-a');
  assert.equal(detail.name, 'Synthetic Track');

  const trainers = await getTrackHomeTrainers(env, 'track-a');
  assert.equal(trainers.total, 1);
  assert.deepEqual(trainers.items.map((row) => row.name), ['Home Trainer']);
});

test('lane statistics combine track, canonical distance and start method and exclude scratched entries', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  const data = await getTrackLaneStats(env, 'track-a', { year: '2026', startMethod: 'auto', distanceGroup: '2140' });
  assert.equal(data.totals.starts, 4);
  assert.equal(data.totals.resultStarts, 4);
  assert.equal(data.rows.length, 2);
  const lane1 = data.rows.find((row) => row.lane === 1);
  const lane2 = data.rows.find((row) => row.lane === 2);
  assert.equal(lane1.starts, 2);
  assert.equal(lane1.wins, 2);
  assert.equal(lane1.winRate, 1);
  assert.equal(lane1.gallopRate, 0.5);
  assert.equal(lane2.starts, 2);
  assert.equal(lane2.wins, 0);
  assert.equal(lane2.top3Rate, 1);
});

test('other-long lane statistics exclude distances assigned to the 2640 tolerance group', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  const otherLong = await getTrackLaneStats(env, 'track-a', { year: '2026', startMethod: 'auto', distanceGroup: 'other-long' });
  assert.equal(otherLong.totals.starts, 1);
  const standard2640 = await getTrackLaneStats(env, 'track-a', { year: '2026', startMethod: 'auto', distanceGroup: '2640' });
  assert.equal(standard2640.totals.starts, 1);
});

test('home trainers use only the latest verified official home-track observation', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  const data = await getTrackHomeTrainers(env, 'track-a');
  assert.equal(data.total, 1);
  assert.deepEqual(data.items.map((row) => row.name), ['Home Trainer']);
  assert.equal(data.items[0].location, 'Teststad');
});

test('track app routes require a private app session and return track data when authenticated', async () => {
  const { env, db } = createTestEnv();
  seedTrackData(db);
  env.APP_PASSWORD = 'synthetic-app-password-with-high-entropy';

  let response = await worker.fetch(new Request('https://example.test/app/api/tracks/track-a'), env);
  assert.equal(response.status, 401);

  const cookie = (await createAppSessionCookie(env)).split(';')[0];
  response = await worker.fetch(new Request('https://example.test/app/api/tracks/track-a', { headers: { cookie } }), env);
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.equal(detail.name, 'Synthetic Track');

  response = await worker.fetch(new Request('https://example.test/app/api/tracks/track-a/lane-stats?year=2026&start_method=auto&distance_group=2140', { headers: { cookie } }), env);
  assert.equal(response.status, 200);
  const stats = await response.json();
  assert.equal(stats.totals.starts, 4);

  response = await worker.fetch(new Request('https://example.test/app/api/tracks/track-a/analysis?start_method=all&distance_group=all', { headers: { cookie } }), env);
  assert.equal(response.status, 200);
  const analysis = await response.json();
  assert.equal(analysis.contract_version, 'kentaurai-track-analysis-v1');
  assert.equal(analysis.selection.start_method, 'all');
  assert.equal(analysis.selection.distance_group, 'all');
});


test('track statistics exclude unverified results while retaining factual start counts', async () => {
  const {env,db}=createTestEnv();
  seedTrackData(db);
  db.prepare("UPDATE race_results SET result_status='provisional' WHERE race_entry_id='entry-1'").run();
  const base=await getTrackLaneStats(env,'track-a',{year:'2026',startMethod:'auto',distanceGroup:'2140'});
  const modern=await getTrackLaneStatsV064(env,'track-a',{year:'2026',startMethod:'all',distanceGroup:'2140'});
  for(const stats of [base,modern]){
    assert.equal(stats.totals.starts,4);
    assert.equal(stats.totals.resultStarts,3);
    const lane1=stats.rows.find(row=>row.lane===1);
    assert.equal(lane1.starts,2);
    assert.equal(lane1.resultStarts,1);
    assert.equal(lane1.wins,1);
    assert.equal(lane1.winRate,1);
  }
  const detail=await getTrackDetail(env,'track-a',{includeHomeTrainerCount:false});
  assert.equal(detail.coverage.starts,8);
  assert.equal(detail.coverage.resultStarts,7);
});


test('track shell is immediately available when historical coverage queries would stall',async()=>{
  const {env,db}=createTestEnv();seedTrackData(db);
  let historicalReads=0,allReads=0;
  const normalDB=env.DB;
  const guardedEnv={...env,DB:{
    prepare(sql){
      allReads++;
      if(/COUNT\(DISTINCT r\.id\)|GROUP BY r\.distance_m|COUNT\(rr\.race_entry_id\)|ROW_NUMBER\(\) OVER/i.test(String(sql))){
        historicalReads++;
        throw new Error('simulated expensive history must not block profile shell');
      }
      return normalDB.prepare(sql);
    }
  }};
  const detail=await getTrackDetail(guardedEnv,'track-a',{includeHomeTrainerCount:false,includeCoverage:false,includeProfileFacts:false});
  assert.equal(historicalReads,0);
  assert.equal(allReads,1,'first track paint must execute exactly one indexed track-row query');
  assert.equal(detail.name,'Synthetic Track');
  assert.equal(detail.profile.lapLengthM,1000);
  assert.equal(detail.profileFactsReady,false);
  assert.equal(detail.profile.width1640M,null);
  assert.equal(detail.coverageReady,false);
  assert.equal(detail.coverage.races,null);
  assert.equal(detail.coverage.resultStarts,null);
  assert.deepEqual(detail.distanceGroups,[]);
});

test('deferred coverage matches full track facts with exact official result denominators',async()=>{
  const {env,db}=createTestEnv();seedTrackData(db);
  db.prepare("UPDATE race_results SET result_status='provisional' WHERE race_entry_id='entry-1'").run();
  const deferred=await getTrackCoverage(env,'track-a');
  const full=await getTrackDetail(env,'track-a',{includeHomeTrainerCount:false});
  assert.equal(deferred.coverage.races,6);
  assert.equal(deferred.coverage.starts,8);
  assert.equal(deferred.coverage.resultStarts,7);
  assert.equal(deferred.coverage.racesWithResults,6);
  assert.equal(deferred.coverage.racesWithResults,full.coverage.racesWithResults);
  assert.equal(deferred.coverage.starts,full.coverage.starts);
  assert.equal(deferred.coverage.resultStarts,full.coverage.resultStarts);
  assert.deepEqual(deferred.distanceGroups,full.distanceGroups);
  assert.equal(await getTrackCoverage(env,'missing-track'),null);
});


test('authenticated production track endpoints split instant shell and deferred coverage',async()=>{
  const {env,db}=createTestEnv();seedTrackData(db);
  env.APP_PASSWORD='synthetic-app-password-with-high-entropy';
  db.prepare("INSERT INTO track_profile_fact_observations (id,track_id,fact_type,numeric_value,evidence_type,source_type,source_url,verified_at,status) VALUES ('track-fact-test','track-a','width_1640_m',21.5,'verified','measurement','https://example.test/measurement','2026-09-11T00:00:00Z','active')").run();
  const base='https://example.test/app/api/tracks/track-a';
  const unauth=await releaseWorker.fetch(new Request(base),env);
  assert.equal(unauth.status,401);
  const unauthCoverage=await releaseWorker.fetch(new Request(base+'/coverage'),env);
  assert.equal(unauthCoverage.status,401);
  const unauthFacts=await releaseWorker.fetch(new Request(base+'/profile-facts'),env);
  assert.equal(unauthFacts.status,401);
  const cookie=(await createAppSessionCookie(env)).split(';')[0];
  const shellResponse=await releaseWorker.fetch(new Request(base,{headers:{cookie}}),env);
  assert.equal(shellResponse.status,200);
  const shell=await shellResponse.json();
  assert.equal(shell.name,'Synthetic Track');
  assert.equal(shell.profile.lapLengthM,1000);
  assert.equal(shell.profile.width1640M,null);
  assert.equal(shell.profileFactsReady,false);
  assert.equal(shell.coverageReady,false);
  assert.equal(shell.coverage.races,null);
  const factsResponse=await releaseWorker.fetch(new Request(base+'/profile-facts',{headers:{cookie}}),env);
  assert.equal(factsResponse.status,200);
  const facts=await factsResponse.json();
  assert.equal(facts.profile.width1640M,21.5);
  const coverageResponse=await releaseWorker.fetch(new Request(base+'/coverage',{headers:{cookie}}),env);
  assert.equal(coverageResponse.status,200);
  const stats=await coverageResponse.json();
  assert.equal(stats.coverage.races,6);
  assert.equal(stats.coverage.starts,8);
  assert.equal(stats.coverage.resultStarts,8);
  assert.ok(stats.distanceGroups.some(x=>x.key==='2140'));
});
