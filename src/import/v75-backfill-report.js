import { stableId } from '../ids.js';
import { parseFinalGameResultPayload } from '../game-final-result-v1.js';
import { isSupportedGameDate } from '../game-types.js';
import { validateOfficialGamePayload } from './official-live.js';
import { XLABS_TELEMETRY_VERSION } from './xlabs-telemetry.js';
import { verifiedOfficialRaceResultSql } from '../official-result-provenance.js';

export const V75_BACKFILL_REPORT_VERSION = 'v75-backfill-report-v1';
export const V75_BACKFILL_REPORT_METRICS = Object.freeze([
  'rounds','races','legLinks','entries','activeResults','closingMarket','payouts'
]);
const FIELDS = [...V75_BACKFILL_REPORT_METRICS,'xlabsEntries','xlabsRaces'];
const MAX_ROUNDS = 500;
const MAX_ENTRIES = 50_000;
const MAX_ENTRIES_PER_ROUND = 1000;
const MAX_GROUP_ENTRIES = 1000;
const MAX_GROUP_ROUNDS = 10;
const unavailable = () => new Error('V75 recovery report is unavailable');

function parse(value) {
  try { return JSON.parse(value); } catch { throw unavailable(); }
}
function bags() { return Object.fromEntries(FIELDS.map(key => [key,new Set()])); }
function serializable(sets) { return Object.fromEntries(FIELDS.map(key => [key,[...sets[key]].sort()])); }
function participantId(value) {
  const text = value == null ? '' : String(value).trim();
  return !text || (Number.isFinite(Number(text)) && Number(text)<=0) ? null : text;
}
function key(...parts) { return JSON.stringify(parts); }
function expected(manifest) {
  const out = bags();
  out.rounds.add(manifest.gameId);
  for (const race of manifest.races) {
    out.races.add(race.id);
    out.legLinks.add(race.linkKey);
  }
  for (const entry of manifest.entries) {
    out.entries.add(entry.id);
    if (!entry.active) continue;
    out.activeResults.add(entry.id);
    out.closingMarket.add(entry.marketKey);
    out.xlabsEntries.add(entry.id);
    out.xlabsRaces.add(entry.raceId);
  }
  for (const payout of manifest.payouts) out.payouts.add(payout.key);
  return out;
}

// Reproduce the live mapper's canonical identity choices with two bounded
// reads. Never assume that the provider's final start ID replaced an older ID.
async function manifestFor(env, payload) {
  const verified = validateOfficialGamePayload(payload);
  const final = parseFinalGameResultPayload(payload);
  if (verified.gameType!=='V75' || verified.status!=='results' || !final.ready) throw unavailable();
  const starts = verified.races.flatMap(race => race.starts);
  if (!starts.length || starts.length>MAX_ENTRIES_PER_ROUND) throw unavailable();
  const externalIds = [...new Set(starts.map(start => participantId(start.horse?.id)).filter(Boolean))];
  const { results: mappings=[] } = await env.DB.prepare(`
    SELECT x.external_id,x.horse_id FROM json_each(?) wanted
    JOIN horse_external_ids x ON x.source_type='official' AND x.external_id=wanted.value
  `).bind(JSON.stringify(externalIds)).all();
  const horseIds = new Map(mappings.map(row => [String(row.external_id),row.horse_id]));
  const { results: stored=[] } = await env.DB.prepare(`
    SELECT re.id,re.race_id,re.horse_id,re.source_start_id,re.start_number,
      COALESCE(re.declared_horse_name,h.canonical_name) AS horse_name
    FROM json_each(?) wanted JOIN race_entries re INDEXED BY idx_entries_race ON re.race_id=wanted.value
    LEFT JOIN horses h ON h.id=re.horse_id
  `).bind(JSON.stringify(verified.races.map(race => race.id))).all();
  const manifest = { version:V75_BACKFILL_REPORT_VERSION,gameId:verified.gameId,roundDate:verified.roundDate,races:[],entries:[],payouts:[] };
  for (const [index,race] of verified.races.entries()) {
    const legNumber = index+1;
    const rows = stored.filter(row => row.race_id===race.id);
    manifest.races.push({ id:race.id,roundId:verified.gameId,date:verified.roundDate,legNumber,linkKey:key(verified.gameId,legNumber,race.id) });
    for (const start of race.starts) {
      const external = participantId(start.horse?.id);
      const horseId = external ? horseIds.get(external) || stableId('horse','official',external) : null;
      let candidates = horseId ? rows.filter(row => row.horse_id===horseId) : [];
      if (!candidates.length) candidates=rows.filter(row => row.source_start_id===String(start.id).trim());
      if (!candidates.length) candidates=rows.filter(row => Number(row.start_number)===Number(start.number)
        && row.source_start_id==null && row.horse_name===String(start.horse?.name || '').trim());
      if (candidates.length>1 || (candidates[0]?.horse_id && horseId && candidates[0].horse_id!==horseId)) throw unavailable();
      const id = candidates[0]?.id || stableId('entry','official',race.id,String(start.id).trim());
      manifest.entries.push({ id,raceId:race.id,roundId:verified.gameId,legNumber,horseId,
        active:start.scratched!==true,marketKey:key(verified.gameId,legNumber,id) });
    }
  }
  if (new Set(manifest.entries.map(entry => entry.id)).size!==manifest.entries.length) throw unavailable();
  manifest.payouts=[7,6,5].map(level => ({ roundId:verified.gameId,level,key:key(verified.gameId,level) }));
  return manifest;
}

function validateManifest(manifest) {
  if (manifest?.version!==V75_BACKFILL_REPORT_VERSION || typeof manifest.gameId!=='string'
    || !isSupportedGameDate('V75',manifest.roundDate) || !manifest.gameId.startsWith(`V75_${manifest.roundDate}_`)
    || !Array.isArray(manifest.races) || manifest.races.length!==7
    || !Array.isArray(manifest.entries) || !manifest.entries.length || manifest.entries.length>MAX_ENTRIES_PER_ROUND
    || !Array.isArray(manifest.payouts) || manifest.payouts.length!==3) throw unavailable();
  const raceIds=new Set(),entryIds=new Set();
  for (const [index,race] of manifest.races.entries()) {
    if (typeof race.id!=='string' || !race.id || raceIds.has(race.id) || race.roundId!==manifest.gameId
      || race.date!==manifest.roundDate || race.legNumber!==index+1
      || race.linkKey!==key(manifest.gameId,index+1,race.id)) throw unavailable();
    raceIds.add(race.id);
  }
  for (const entry of manifest.entries) {
    if (typeof entry.id!=='string' || !entry.id || entryIds.has(entry.id) || !raceIds.has(entry.raceId)
      || manifest.races[entry.legNumber-1]?.id!==entry.raceId || entry.roundId!==manifest.gameId
      || typeof entry.active!=='boolean' || (entry.horseId!==null && (typeof entry.horseId!=='string' || !entry.horseId))
      || entry.marketKey!==key(manifest.gameId,entry.legNumber,entry.id)) throw unavailable();
    entryIds.add(entry.id);
  }
  if (manifest.races.some(race => !manifest.entries.some(entry => entry.raceId===race.id))) throw unavailable();
  for (const [index,payout] of manifest.payouts.entries()) {
    const level=[7,6,5][index];
    if (payout.roundId!==manifest.gameId || payout.level!==level || payout.key!==key(manifest.gameId,level)) throw unavailable();
  }
  return manifest;
}

// One query per bounded group. Every large-table probe starts from exact
// canonical IDs or the existing entry index; no global source/telemetry scan.
async function coverageGroup(env, manifests) {
  const rounds=manifests.map(manifest => ({ id:manifest.gameId,date:manifest.roundDate }));
  const races=manifests.flatMap(manifest => manifest.races);
  const entries=manifests.flatMap(manifest => manifest.entries);
  const payouts=manifests.flatMap(manifest => manifest.payouts);
  const row=await env.DB.prepare(`
    WITH wanted_rounds AS (SELECT value AS item FROM json_each(?)),
      wanted_races AS (SELECT value AS item FROM json_each(?)),
      wanted_entries AS (SELECT value AS item,json_extract(value,'$.raceId') AS race_id,
        json_extract(value,'$.roundId') AS round_id FROM json_each(?)),
      wanted_payouts AS (SELECT value AS item FROM json_each(?)),
      entry_state AS (
        SELECT e.item,re.id AS present,
          CASE WHEN ${verifiedOfficialRaceResultSql({ resultAlias:'rr',raceIdSql:'e.race_id',roundIdSql:'e.round_id' })}
            THEN 1 ELSE 0 END AS result_known,
          EXISTS (SELECT 1 FROM betting_snapshots bs INDEXED BY idx_betting_snapshots_entry_time
            JOIN game_round_final_results f ON f.game_round_id=bs.game_round_id AND f.source_record_id=bs.source_record_id
            JOIN source_records sr ON sr.id=bs.source_record_id
            WHERE bs.race_entry_id=re.id AND bs.game_round_id=json_extract(e.item,'$.roundId')
              AND bs.leg_number=json_extract(e.item,'$.legNumber')
              AND typeof(bs.bet_percent) IN ('integer','real') AND bs.bet_percent BETWEEN 0 AND 100
              AND f.game_type='V75' AND f.status='results'
              AND sr.source_type='official_provider' AND sr.quality_status='normalized_verified_subset'
              AND sr.external_id='game:'||bs.game_round_id) AS market_known,
          EXISTS (SELECT 1 FROM xlabs_data xd INDEXED BY idx_xlabs_entry
            JOIN source_records xs ON xs.id=xd.source_record_id
            WHERE xd.race_entry_id=re.id AND xd.quality_status=?
              AND typeof(xd.actual_distance_m) IN ('integer','real') AND xd.actual_distance_m>=0
              AND xs.source_type='xlabs_race_json' AND xs.quality_status='normalized_verified_subset') AS measured
        FROM wanted_entries e LEFT JOIN race_entries re ON re.id=json_extract(e.item,'$.id')
          AND re.race_id=json_extract(e.item,'$.raceId')
          AND (json_extract(e.item,'$.horseId') IS NULL OR re.horse_id IS NULL OR re.horse_id=json_extract(e.item,'$.horseId'))
        LEFT JOIN race_results rr ON rr.race_entry_id=re.id
      )
    SELECT
      (SELECT json_group_array(json_extract(w.item,'$.id')) FROM wanted_rounds w JOIN game_rounds gr
        ON gr.id=json_extract(w.item,'$.id') AND gr.game_type='V75' AND gr.round_date=json_extract(w.item,'$.date')) AS rounds,
      (SELECT json_group_array(json_extract(w.item,'$.id')) FROM wanted_races w JOIN races r
        ON r.id=json_extract(w.item,'$.id') AND r.race_date=json_extract(w.item,'$.date')) AS races,
      (SELECT json_group_array(json_extract(w.item,'$.linkKey')) FROM wanted_races w JOIN game_legs gl
        ON gl.game_round_id=json_extract(w.item,'$.roundId') AND gl.leg_number=json_extract(w.item,'$.legNumber')
        AND gl.race_id=json_extract(w.item,'$.id')) AS legLinks,
      (SELECT json_group_array(json_extract(item,'$.id')) FROM entry_state WHERE present IS NOT NULL) AS entries,
      (SELECT json_group_array(json_extract(item,'$.id')) FROM entry_state WHERE present IS NOT NULL
        AND json_extract(item,'$.active')=1 AND result_known=1) AS activeResults,
      (SELECT json_group_array(json_extract(item,'$.marketKey')) FROM entry_state WHERE present IS NOT NULL
        AND json_extract(item,'$.active')=1 AND market_known=1) AS closingMarket,
      (SELECT json_group_array(json_extract(w.item,'$.key')) FROM wanted_payouts w
        JOIN game_round_final_results f ON f.game_round_id=json_extract(w.item,'$.roundId') AND f.game_type='V75' AND f.status='results'
        JOIN source_records sr ON sr.id=f.source_record_id AND sr.source_type='official_provider'
          AND sr.external_id='game:'||f.game_round_id AND sr.quality_status='normalized_verified_subset'
        WHERE json_type(f.payouts_json,'$.'||json_extract(w.item,'$.level')||'.jackpot')='true'
          OR (json_type(f.payouts_json,'$.'||json_extract(w.item,'$.level')||'.payoutSek') IN ('integer','real')
            AND json_extract(f.payouts_json,'$.'||json_extract(w.item,'$.level')||'.payoutSek')>=0)) AS payouts,
      (SELECT json_group_array(json_extract(item,'$.id')) FROM entry_state WHERE present IS NOT NULL
        AND json_extract(item,'$.active')=1 AND measured=1) AS xlabsEntries,
      (SELECT json_group_array(json_extract(item,'$.raceId')) FROM entry_state WHERE present IS NOT NULL
        AND json_extract(item,'$.active')=1 AND measured=1) AS xlabsRaces
  `).bind(JSON.stringify(rounds),JSON.stringify(races),JSON.stringify(entries),JSON.stringify(payouts),XLABS_TELEMETRY_VERSION).first();
  const out=bags();
  for (const field of FIELDS) {
    const values=parse(row?.[field] || '[]');
    if (!Array.isArray(values) || values.some(value => typeof value!=='string')) throw unavailable();
    values.forEach(value => out[field].add(value));
  }
  return out;
}

async function loadJob(env, jobId) {
  const id=typeof jobId==='string' ? jobId.trim() : '';
  if (!env?.DB || !id) throw unavailable();
  const job=await env.DB.prepare('SELECT * FROM v75_backfill_jobs WHERE id=?').bind(id).first();
  if (!job) throw unavailable();
  return job;
}

export async function captureV75BackfillBaseline(env, { jobId, sourceRecordId, payload, now=new Date().toISOString() }) {
  const job=await loadJob(env,jobId);
  const existing=await env.DB.prepare('SELECT * FROM v75_backfill_report_rounds WHERE job_id=? AND game_round_id=?')
    .bind(job.id,String(payload?.id || '')).first();
  if (existing?.source_record_id===sourceRecordId) return;
  const source=await env.DB.prepare('SELECT source_type,external_id FROM source_records WHERE id=?').bind(sourceRecordId).first();
  if (source?.source_type!=='official_provider' || source.external_id!==`game:${payload?.id}`) throw unavailable();
  const manifest=await manifestFor(env,payload);
  if (manifest.roundDate<job.start_date || manifest.roundDate>job.end_date) throw unavailable();
  if (existing) {
    if (JSON.stringify(validateManifest(parse(existing.manifest_json)))!==JSON.stringify(manifest)) throw unavailable();
    return;
  }
  const capacity=await env.DB.prepare(`SELECT COUNT(*) AS rounds,COALESCE(SUM(json_array_length(manifest_json,'$.entries')),0) AS entries
    FROM v75_backfill_report_rounds WHERE job_id=?`).bind(job.id).first();
  if (Number(capacity.rounds)>=MAX_ROUNDS || Number(capacity.entries)+manifest.entries.length>MAX_ENTRIES) throw unavailable();
  const before=await coverageGroup(env,[manifest]);
  const baselineAt=new Date(now);
  if (!Number.isFinite(baselineAt.getTime())) throw unavailable();
  await env.DB.prepare(`INSERT INTO v75_backfill_report_rounds
    (job_id,game_round_id,source_record_id,baseline_at,baseline_known,manifest_json,before_json)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(job_id,game_round_id) DO NOTHING`)
    .bind(job.id,manifest.gameId,sourceRecordId,baselineAt.toISOString(),
      Number(job.reporting_version===V75_BACKFILL_REPORT_VERSION),JSON.stringify(manifest),JSON.stringify(serializable(before))).run();
}

export async function acceptV75BackfillBaseline(env, jobId, gameId, now) {
  await env.DB.prepare(`UPDATE v75_backfill_report_rounds SET accepted_at=COALESCE(accepted_at,?)
    WHERE job_id=? AND game_round_id=?`).bind(now,jobId,gameId).run();
}

export async function getV75BackfillReport(env, jobId) {
  const job=await loadJob(env,jobId);
  const { results: rows=[] }=await env.DB.prepare(`SELECT game_round_id,baseline_at,baseline_known,manifest_json,before_json,accepted_at
    FROM v75_backfill_report_rounds WHERE job_id=? ORDER BY baseline_at,game_round_id LIMIT ?`)
    .bind(job.id,MAX_ROUNDS+1).all();
  if (rows.length>MAX_ROUNDS) throw unavailable();
  const manifests=rows.map(row => {
    const manifest=validateManifest(parse(row.manifest_json));
    if (manifest.gameId!==row.game_round_id || manifest.roundDate<job.start_date || manifest.roundDate>job.end_date
      || !Number.isFinite(Date.parse(row.baseline_at))) throw unavailable();
    row.baseline_at=new Date(row.baseline_at).toISOString();
    return manifest;
  });
  if (manifests.reduce((sum,manifest) => sum+manifest.entries.length,0)>MAX_ENTRIES) throw unavailable();
  const allExpected=bags(), before=bags(), current=bags();
  for (const [index,manifest] of manifests.entries()) {
    const exp=expected(manifest), prior=parse(rows[index].before_json);
    for (const field of FIELDS) {
      if (!Array.isArray(prior?.[field]) || prior[field].some(value => typeof value!=='string' || !exp[field].has(value))) throw unavailable();
      const observed=new Set(prior[field]);
      for (const value of exp[field]) {
        // Shared races/entries use their earliest recorded baseline, once.
        if (!allExpected[field].has(value) && observed.has(value)) before[field].add(value);
        allExpected[field].add(value);
      }
    }
  }
  let group=[],entryCount=0;
  async function flush() {
    if (!group.length) return;
    const covered=await coverageGroup(env,group);
    for (const field of FIELDS) covered[field].forEach(value => current[field].add(value));
    group=[];entryCount=0;
  }
  for (const manifest of manifests) {
    if (group.length>=MAX_GROUP_ROUNDS || entryCount+manifest.entries.length>MAX_GROUP_ENTRIES) await flush();
    group.push(manifest);entryCount+=manifest.entries.length;
  }
  await flush();
  const processedCount=Number(job.processed_rounds || 0);
  const processedWithoutBaseline=Math.max(0,processedCount-rows.filter(row => row.accepted_at!=null && Number(row.baseline_known)===1).length);
  const known=job.reporting_version===V75_BACKFILL_REPORT_VERSION && processedWithoutBaseline===0
    && rows.every(row => Number(row.baseline_known)===1);
  const counts=selector => Object.fromEntries(V75_BACKFILL_REPORT_METRICS.map(field => [field,known?selector(field):null]));
  const timeRange=rows.length ? { first:rows[0].baseline_at,last:rows.at(-1).baseline_at } : { first:null,last:null };
  return {
    version:V75_BACKFILL_REPORT_VERSION,rawFactsReturned:false,sourceIdsReturned:false,
    discoveryComplete:job.status==='completed',baselineCoverageKnown:known,
    baselineCount:rows.length,processedCount,processedWithoutBaseline,
    expected:counts(field => allExpected[field].size),before:counts(field => before[field].size),
    current:counts(field => current[field].size),addedDuringRecovery:counts(field => current[field].size-before[field].size),
    remaining:counts(field => allExpected[field].size-current[field].size),
    xlabs:{
      expectedEntries:known?allExpected.xlabsEntries.size:null,expectedRaces:known?allExpected.xlabsRaces.size:null,
      beforeEntriesWithMeasurements:known?before.xlabsEntries.size:null,beforeRacesWithMeasurements:known?before.xlabsRaces.size:null,
      entriesWithMeasurements:known?current.xlabsEntries.size:null,racesWithMeasurements:known?current.xlabsRaces.size:null,
      addedEntriesWithMeasurements:known?current.xlabsEntries.size-before.xlabsEntries.size:null,
      addedRacesWithMeasurements:known?current.xlabsRaces.size-before.xlabsRaces.size:null,
      entriesWithoutMeasurementsInDb:known?allExpected.xlabsEntries.size-current.xlabsEntries.size:null,
      racesWithoutMeasurementsInDb:known?allExpected.xlabsRaces.size-current.xlabsRaces.size:null,
      verifiedUnavailableEntries:null,verifiedUnavailableRaces:null
    },
    baselineTimeRange:timeRange,additionsExclusiveToJob:false
  };
}
