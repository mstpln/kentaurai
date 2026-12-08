import { getGameLegCount } from './game-types.js';
import { stableId } from './ids.js';
import { getCalendarYearHorseFormsBatch } from './entity-detail-calendar-statistics.js';
import { HORSE_FORM_INDEX_VERSION } from './statistics/horse-form-index.js';

export const ANALYSIS_FORM_SNAPSHOT_VERSION = 'analysis-form-snapshot-v1';

function parsePayload(file) {
  if (file?.payload && typeof file.payload === 'object') return file.payload;
  try { return JSON.parse(file?.content || '{}'); } catch { return {}; }
}

function finiteScore(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 && number <= 100 ? Math.round(number) : null;
}

function formRank(rows, score) {
  if (score == null) return null;
  return 1 + rows.filter((row) => row.score != null && row.score > score).length;
}

function eligibleLegEntries(payload) {
  return (payload?.entries || []).filter((entry) =>
    entry?.current_facts?.analysis_eligible === true && entry?.race_entry_id && entry?.horse_id
  );
}

function formBatchOptions(asOf) {
  return {
    asOfDate:asOf.slice(0, 10),
    asOfInstant:asOf,
    year:Number(asOf.slice(0, 4)),
    raceScope:'all',
    startMethod:'all',
    distanceGroup:'all'
  };
}

async function scoreLegEntries(env, entries, asOf) {
  const forms = await getCalendarYearHorseFormsBatch(
    env,
    entries.map((entry) => String(entry.horse_id ?? entry.horseId)),
    formBatchOptions(asOf)
  );
  return entries.map((entry) => {
    const horseId = String(entry.horse_id ?? entry.horseId);
    const form = forms.get(horseId) || null;
    return {
      raceEntryId:String(entry.race_entry_id ?? entry.raceEntryId),
      score:finiteScore(form?.score),
      usedStarts:Number(form?.usedStarts || 0)
    };
  });
}

async function snapshotLeg(env, roundId, packId, asOf, payload) {
  const legNumber = Number(payload?.leg_number);
  if (!Number.isInteger(legNumber) || legNumber < 1 || legNumber > 8) return [];
  const entries = eligibleLegEntries(payload);
  const scored = await scoreLegEntries(env, entries, asOf);
  return scored.map((row) => ({
    ...row,
    roundId,
    packId,
    legNumber,
    asOf,
    version:HORSE_FORM_INDEX_VERSION,
    rank:formRank(scored, row.score)
  }));
}


async function persistSnapshotRows(env, rows) {
  let inserted = 0;
  for (let offset = 0; offset < rows.length; offset += 50) {
    const group = rows.slice(offset, offset + 50);
    const results = await env.DB.batch(group.map((row) => env.DB.prepare(`
      INSERT OR IGNORE INTO analysis_entry_form_snapshots
        (id,game_round_id,step1_pack_id,leg_number,race_entry_id,as_of,form_version,form_score,used_starts,form_rank)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).bind(
      stableId('analysis-form', row.packId, row.raceEntryId),
      row.roundId, row.packId, row.legNumber, row.raceEntryId, row.asOf, row.version,
      row.score, row.usedStarts, row.rank
    )));
    inserted += results.reduce((sum, result) => sum + Number(result.meta?.changes ?? 0), 0);
  }
  return inserted;
}

async function scoreExplicitLeg(env, roundId, snapshotRef, legNumber, asOf, entries) {
  const normalizedEntries = entries.map((entry) => ({
    raceEntryId:entry.raceEntryId,
    horseId:entry.horseId
  }));
  const scored = await scoreLegEntries(env, normalizedEntries, asOf);
  return scored.map((row) => ({
    ...row,
    roundId,
    packId:snapshotRef,
    legNumber,
    asOf,
    version:HORSE_FORM_INDEX_VERSION,
    rank:formRank(scored,row.score)
  }));
}


export async function persistHistoricalFormSnapshots(env, { roundId, snapshotRef, asOfByLeg } = {}) {
  if (!env?.DB || typeof env.DB.batch !== 'function') throw new Error('D1 batch support is required');
  const id=String(roundId || '').trim();
  const ref=String(snapshotRef || '').trim();
  if (!id || !ref) throw new Error('roundId and snapshotRef are required');
  if (!(asOfByLeg instanceof Map)) throw new Error('asOfByLeg must be a Map');

  const {results}=await env.DB.prepare(`
    SELECT gl.leg_number,re.id AS race_entry_id,re.horse_id
    FROM game_legs gl
    JOIN race_entries re ON re.race_id=gl.race_id
    WHERE gl.game_round_id=? AND re.scratched=0 AND re.horse_id IS NOT NULL
    ORDER BY gl.leg_number,re.start_number,re.id
  `).bind(id).all();

  const round = await env.DB.prepare('SELECT game_type FROM game_rounds WHERE id=? LIMIT 1').bind(id).first();
  const legCount = getGameLegCount(round?.game_type);
  if (!legCount || asOfByLeg.size !== legCount) throw new Error('verified Form lineage must cover every game leg');
  const rows=[];
  for(let legNumber=1;legNumber<=legCount;legNumber+=1){
    const asOf=String(asOfByLeg.get(legNumber) || '').trim();
    if(!asOf || !Number.isFinite(Date.parse(asOf))) throw new Error(`verified Form as-of is missing for leg ${legNumber}`);
    const entries=(results || [])
      .filter((row)=>Number(row.leg_number)===legNumber)
      .map((row)=>({raceEntryId:row.race_entry_id,horseId:row.horse_id}));
    if(!entries.length) throw new Error(`round leg ${legNumber} has no active horse entries`);
    rows.push(...await scoreExplicitLeg(env,id,ref,legNumber,new Date(Date.parse(asOf)).toISOString(),entries));
  }
  const inserted=await persistSnapshotRows(env,rows);
  return {
    version:ANALYSIS_FORM_SNAPSHOT_VERSION,
    roundId:id,
    packId:ref,
    entryCount:rows.length,
    inserted
  };
}

export async function persistAnalysisFormSnapshots(env, pack) {
  if (!env?.DB || typeof env.DB.batch !== 'function') throw new Error('D1 batch support is required');
  const roundId = String(pack?.manifest?.round_id || '').trim();
  const packId = String(pack?.manifest?.pack_id || '').trim();
  const asOf = String(pack?.manifest?.as_of || '').trim();
  if (!roundId || !packId || !Number.isFinite(Date.parse(asOf))) throw new Error('analysis pack identity is incomplete');

  const round = await env.DB.prepare('SELECT game_type FROM game_rounds WHERE id=? LIMIT 1').bind(roundId).first();
  const legCount = getGameLegCount(round?.game_type);
  if (!legCount) throw new Error('analysis pack has an unsupported round');
  const byLeg = new Map();
  for (const file of pack.files || []) {
    const payload = parsePayload(file);
    const legNumber = Number(payload?.leg_number);
    if (!Number.isInteger(legNumber) || legNumber < 1 || legNumber > legCount) continue;
    if (!byLeg.has(legNumber)) byLeg.set(legNumber, payload);
    else {
      const current = byLeg.get(legNumber);
      current.entries = [...(current.entries || []), ...(payload.entries || [])];
    }
  }

  const activeByLeg = new Map();
  const allEntries = [];
  for (let leg = 1; leg <= legCount; leg += 1) {
    const payload = byLeg.get(leg);
    if (!payload) continue;
    const entries = eligibleLegEntries(payload);
    activeByLeg.set(leg, entries);
    allEntries.push(...entries);
  }

  const forms = await getCalendarYearHorseFormsBatch(
    env,
    allEntries.map((entry) => String(entry.horse_id)),
    formBatchOptions(asOf)
  );

  const rows = [];
  for (let leg = 1; leg <= legCount; leg += 1) {
    const entries = activeByLeg.get(leg) || [];
    const scored = entries.map((entry) => {
      const form = forms.get(String(entry.horse_id)) || null;
      return {
        raceEntryId:String(entry.race_entry_id),
        score:finiteScore(form?.score),
        usedStarts:Number(form?.usedStarts || 0)
      };
    });
    for (const row of scored) rows.push({
      ...row,
      roundId,
      packId,
      legNumber:leg,
      asOf,
      version:HORSE_FORM_INDEX_VERSION,
      rank:formRank(scored,row.score)
    });
  }

  const inserted = await persistSnapshotRows(env, rows);

  return {
    version:ANALYSIS_FORM_SNAPSHOT_VERSION,
    roundId,
    packId,
    asOf,
    entryCount:rows.length,
    inserted
  };
}
