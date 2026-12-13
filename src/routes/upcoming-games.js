import { normalizeGameType, getGameLegCount, gameLegCountSql, V75_RELAUNCH_DATE } from '../game-types.js';
import { firstLegStartSql, v75RoundCutoffSql, requireV75RoundCutoff } from '../analysis-round-time.js';
import { parsePaceSeconds } from '../statistics/horse-form-index.js';
import { medianKnownRaceMoneySek, knownRaceMoneyCoverage } from '../statistics/horse-card-money-median.js';
import { swedenDateKey } from '../statistics/core.js';
import { raceScopeCondition } from '../race-scope.js';
import { getCalendarYearDetailForm, getCalendarYearHorseFormsBatch } from '../entity-detail-calendar-statistics.js';
import { officialSourceEventDateSql } from '../import/official-horse-money.js';
import { readCurrentGameHorseFacts } from './upcoming-game-raw-facts.js';
import { normalizeOfficialStockholmTime } from '../official-time.js';


function clampLimit(value, fallback = 30, max = 100) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

function numeric(value) {
  return value == null ? null : Number(value);
}

function canonicalStartMethod(value) {
  const key = String(value || '').trim().toLowerCase();
  if (key === 'auto' || key === 'autostart') return 'auto';
  if (key === 'volt' || key === 'volte' || key === 'voltstart') return 'volt';
  return key || 'unknown';
}

export function distanceGroupForMeters(value) {
  const meters = Number(value);
  if (!Number.isFinite(meters)) return { key:'unknown', label:'Okänd distans', min:null, max:null };
  const standards = [640, 1640, 2140, 2640, 3140, 3640, 4140];
  for (const standard of standards) {
    if (meters >= standard - 100 && meters <= standard + 100) {
      return { key:String(standard), label:`${standard}-gruppen`, min:standard - 100, max:standard + 100 };
    }
  }
  if (meters > 2640) return { key:'other-long', label:'Övrig lång distans', min:2641, max:null };
  return { key:'unknown', label:'Övrig distans', min:null, max:null };
}

function laneContext(startMethod, lane) {
  const method = canonicalStartMethod(startMethod);
  const number = Number(lane);
  if (method === 'auto') {
    if (number >= 1 && number <= 8) {
      return { key:'auto_front', label:'Framspår auto', explanation:'Tidigare autostarter från framspår 1–8.' };
    }
    if (number >= 9 && number <= 12) {
      return { key:'auto_back', label:'Bakspår auto', explanation:'Tidigare autostarter från bakspår 9–12.' };
    }
    return { key:'auto_unknown', label:'Spårtyp auto', explanation:'Historik för relevant spårtyp saknas eftersom dagens spår inte kan klassificeras.' };
  }
  if (method === 'volt') {
    if ([1, 6, 7].includes(number)) {
      return { key:'volt_advantage', label:'Fördelsspår volt', explanation:'Tidigare voltstarter från spår 1, 6 eller 7 inom sin volt.' };
    }
    if (Number.isInteger(number) && number > 0) {
      return { key:'volt_other', label:'Övriga spår volt', explanation:'Tidigare voltstarter från övriga spår inom sin volt.' };
    }
    return { key:'volt_unknown', label:'Spårtyp volt', explanation:'Historik för relevant spårtyp saknas eftersom dagens spår inte kan klassificeras.' };
  }
  return { key:'unknown', label:'Dagens spårtyp', explanation:'Spårtyp kan inte klassificeras utan verifierad startmetod.' };
}

function cutoffDateTime(roundDate, scheduledStartAt) {
  if (scheduledStartAt) return scheduledStartAt;
  return `${roundDate}T23:59:59Z`;
}

export function roundHistoryCutoff(round, leg) {
  if (round.gameType === 'V75') return requireV75RoundCutoff({
    bet_stop_at:round.betStopAt,
    scheduled_start_at:round.scheduledStartAt,
    first_leg_start:round.legs.find(item => item.legNumber === 1)?.scheduledStartAt
  }).at;
  return cutoffDateTime(round.roundDate, leg.scheduledStartAt || round.scheduledStartAt);
}

function priorRaceCondition(alias = 'hr') {
  return `(
    (${alias}.scheduled_start_at IS NOT NULL AND julianday(${alias}.scheduled_start_at) < julianday(?))
    OR (${alias}.scheduled_start_at IS NULL AND ${alias}.race_date < ?)
  )`;
}

function rollingYearStart(dateText) {
  const [year, month, day] = String(dateText).slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  const candidate = new Date(Date.UTC(year - 1, month - 1, Math.min(day,lastDay)));
  return candidate.toISOString().slice(0, 10);
}

// All pre-race market values stop at the earliest known round deadline;
// the historical V86 per-leg racing-history convention is otherwise retained.
export function roundMarketCutoff(round, leg) {
  const values=[round.betStopAt,round.scheduledStartAt,round.legs.find(item=>item.legNumber===1)?.scheduledStartAt]
    .filter(value=>typeof value==='string'&&Number.isFinite(Date.parse(value)));
  return values.sort((a,b)=>Date.parse(a)-Date.parse(b))[0]||null;
}
export function roundFormOptions(round,leg,options={}) {
  const requestedDate=String(options.asOfDate||swedenDateKey());
  const requestedInstant=options.asOfInstant!=null?Date.parse(options.asOfInstant)
    :options.asOfDate?Date.parse(normalizeOfficialStockholmTime(requestedDate+'T23:59:59.999')||'')
    :Date.now();
  const cutoff=Date.parse(roundHistoryCutoff(round,leg));
  const asOfInstant=new Date(Math.min(requestedInstant,cutoff)).toISOString();
  const asOfDate=swedenDateKey(new Date(asOfInstant));
  return {asOfDate,asOfInstant,year:Number(asOfDate.slice(0,4)),
    raceScope:'all',startMethod:'all',distanceGroup:'all',formAcrossYears:true,formTargetDate:round.roundDate};
}

function rate(starts, wins) {
  const s = Number(starts || 0);
  const w = Number(wins || 0);
  return { starts:s, wins:w, winRate:s ? w / s : null };
}

function gallopMetric(starts, gallops) {
  const s = Number(starts || 0);
  const g = Number(gallops || 0);
  return { starts:s, gallops:g, gallopRate:s ? g / s : null };
}

function formatRecordSnapshotTime(minutes, seconds, tenths) {
  if (minutes == null || seconds == null || tenths == null) return null;
  const m = Number(minutes), s = Number(seconds), t = Number(tenths);
  if (!Number.isInteger(m) || !Number.isInteger(s) || !Number.isInteger(t)) return null;
  if (m < 0 || s < 0 || s > 59 || t < 0 || t > 9) return null;
  return `${m}.${String(s).padStart(2, '0')},${t}`;
}

function recordSnapshotMatchesDistanceGroup(recordGroup, legGroupKey) {
  if (!legGroupKey || legGroupKey === 'unknown') return false;
  const key = String(recordGroup || '').trim().toLowerCase();
  if (!key) return false;
  if (key === legGroupKey) return true;
  if (key === 'short') return legGroupKey === '1640';
  if (key === 'medium') return legGroupKey === '2140';
  if (key === 'long') return legGroupKey === '2640' || legGroupKey === '3140';
  return false;
}

function formatBest(rows, field, predicate = () => true) {
  let best = null;
  let count = 0;
  for (const row of rows) {
    if (!predicate(row)) continue;
    const seconds = parsePaceSeconds(row[field]);
    if (seconds == null) continue;
    count += 1;
    if (!best || seconds < best.seconds) best = { seconds, value:row[field] };
  }
  return { value:best?.value || null, observationCount:count };
}

export async function listUpcomingGames(env, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const gameType = normalizeGameType(options.gameType);
  if (String(options.gameType || '').trim() && String(options.gameType).trim().toLowerCase() !== 'all' && !gameType) throw new Error('unsupported game type');
  const asOfDate = String(options.asOfDate || swedenDateKey());
  const asOfNow = String(options.asOfNow || new Date().toISOString());
  const limit = clampLimit(options.limit);
  const bindings = [asOfDate, asOfDate, asOfNow];
  const typeFilter = gameType ? 'AND gr.game_type = ?' : '';
  if (gameType) bindings.push(gameType);
  bindings.push(limit);

  const { results } = await env.DB.prepare(`
    SELECT
      gr.id,
      gr.game_type,
      gr.round_date,
      COALESCE(gr.scheduled_start_at,${firstLegStartSql()}) AS scheduled_start_at,
      gr.bet_stop_at,
      gr.status,
      (SELECT COUNT(*) FROM systems sx WHERE sx.game_round_id = gr.id) AS system_count,
      (
        SELECT GROUP_CONCAT(name, ' · ')
        FROM (
          SELECT DISTINCT t.canonical_name AS name
          FROM game_legs glt
          JOIN races rt ON rt.id = glt.race_id
          LEFT JOIN tracks t ON t.id = rt.track_id
          WHERE glt.game_round_id = gr.id AND t.canonical_name IS NOT NULL
          ORDER BY t.canonical_name COLLATE NOCASE ASC
        )
      ) AS track_names,
      (
        SELECT COUNT(*)
        FROM game_legs glc
        WHERE glc.game_round_id = gr.id
      ) AS leg_count,
      (
        SELECT COUNT(DISTINCT glr.leg_number)
        FROM game_legs glr
        JOIN race_entries rew ON rew.race_id = glr.race_id
        JOIN race_results rrw ON rrw.race_entry_id = rew.id AND rrw.placing = 1
        WHERE glr.game_round_id = gr.id
      ) AS settled_legs,
      (
        SELECT COUNT(*)
        FROM game_legs gla
        JOIN race_entries rea ON rea.race_id = gla.race_id
        WHERE gla.game_round_id = gr.id AND COALESCE(rea.scratched,0) = 0
      ) AS active_entries,
      (
        SELECT COUNT(*)
        FROM game_legs glx
        JOIN race_entries rex ON rex.race_id = glx.race_id
        WHERE glx.game_round_id = gr.id
          AND COALESCE(rex.scratched,0) = 0
          AND EXISTS (
            SELECT 1
            FROM race_entries hist_re
            JOIN races hist_r ON hist_r.id = hist_re.race_id
            JOIN xlabs_data xd ON xd.race_entry_id = hist_re.id
            JOIN source_records xsr ON xsr.id = xd.source_record_id
            WHERE hist_re.horse_id = rex.horse_id
              AND COALESCE(hist_re.scratched,0) = 0
              AND hist_r.race_date < gr.round_date
              AND xd.quality_status = 'xlabs-telemetry-v1'
              AND xsr.source_type = 'xlabs_race_json'
          )
      ) AS xlabs_entries,
      (
        SELECT MAX(fetched_at)
        FROM (
          SELECT sr1.fetched_at AS fetched_at
          FROM game_legs gl1
          JOIN normalized_observations no1 ON no1.entity_type = 'race' AND no1.entity_id = gl1.race_id
          JOIN source_records sr1 ON sr1.id = no1.source_record_id
          WHERE gl1.game_round_id = gr.id
          UNION ALL
          SELECT COALESCE(sr2.fetched_at, bs2.captured_at) AS fetched_at
          FROM betting_snapshots bs2
          LEFT JOIN source_records sr2 ON sr2.id = bs2.source_record_id
          WHERE bs2.game_round_id = gr.id
        )
      ) AS latest_fetched_at
    FROM game_rounds gr
    WHERE gr.game_type IN ('V75','V86','GS75')
      AND (gr.game_type<>'V75' OR gr.round_date>='${V75_RELAUNCH_DATE}')
      AND (
        gr.round_date > ?
        OR (
          gr.round_date = ?
          AND datetime(CASE WHEN gr.game_type='V75' THEN ${v75RoundCutoffSql()} ELSE COALESCE(
            gr.bet_stop_at,
            gr.scheduled_start_at,
            (SELECT MIN(rnow.scheduled_start_at) FROM game_legs glnow JOIN races rnow ON rnow.id=glnow.race_id WHERE glnow.game_round_id=gr.id),
            gr.round_date || 'T23:59:59Z'
          ) END) > datetime(?)
        )
      )
      ${typeFilter}
      AND (SELECT COUNT(*) FROM game_legs gl8 WHERE gl8.game_round_id = gr.id) = ${gameLegCountSql()}
      AND (
        SELECT COUNT(DISTINCT gls.leg_number)
        FROM game_legs gls
        JOIN race_entries res ON res.race_id = gls.race_id
        JOIN race_results rrs ON rrs.race_entry_id = res.id AND rrs.placing = 1
        WHERE gls.game_round_id = gr.id
      ) < ${gameLegCountSql()}
    ORDER BY gr.round_date ASC, COALESCE(gr.scheduled_start_at, gr.bet_stop_at, '') ASC, gr.id ASC
    LIMIT ?
  `).bind(...bindings).all();

  return {
    gameType,
    asOfDate,
    asOfNow,
    items:(results || []).map((row) => ({
      id:row.id,
      gameType:row.game_type,
      roundDate:row.round_date,
      scheduledStartAt:row.scheduled_start_at,
      betStopAt:row.bet_stop_at,
      roundStatus:row.status,
      trackNames:row.track_names || null,
      legCount:Number(row.leg_count || 0),
      settledLegs:Number(row.settled_legs || 0),
      systemCount:Number(row.system_count || 0),
      systemRegistered:Number(row.system_count || 0) > 0,
      xlabsCoverage:{
        covered:Number(row.xlabs_entries || 0),
        activeEntries:Number(row.active_entries || 0)
      },
      latestFetchedAt:row.latest_fetched_at || null
    }))
  };
}

export async function getUpcomingGameRound(env, roundId) {
  if (!env.DB) throw new Error('DB is not configured');
  const id = String(roundId || '').trim();
  if (!id) return null;
  const round = await env.DB.prepare(`
    SELECT gr.id, gr.game_type, gr.round_date, gr.scheduled_start_at, gr.bet_stop_at, gr.status,
      (SELECT COUNT(*) FROM systems sx WHERE sx.game_round_id=gr.id) system_count
    FROM game_rounds gr
    WHERE gr.id=? AND gr.game_type IN ('V75','V85','V86','GS75')
    LIMIT 1
  `).bind(id).first();
  if (!round) return null;
  const { results:legs } = await env.DB.prepare(`
    SELECT gl.leg_number, r.id race_id, r.race_number, r.race_name, r.distance_m, r.start_method,
      r.scheduled_start_at, t.id track_id, t.canonical_name track_name,
      SUM(CASE WHEN COALESCE(re.scratched,0)=0 THEN 1 ELSE 0 END) active_entries,
      SUM(CASE WHEN re.scratched=1 THEN 1 ELSE 0 END) scratched_entries
    FROM game_legs gl
    JOIN races r ON r.id=gl.race_id
    LEFT JOIN tracks t ON t.id=r.track_id
    LEFT JOIN race_entries re ON re.race_id=r.id
    WHERE gl.game_round_id=?
    GROUP BY gl.leg_number,r.id,r.race_number,r.race_name,r.distance_m,r.start_method,r.scheduled_start_at,t.id,t.canonical_name
    ORDER BY gl.leg_number
  `).bind(id).all();
  const legCount = getGameLegCount(round.game_type);
  if ((legs || []).length !== legCount || legs.some((leg, index) => Number(leg.leg_number) !== index + 1)) return null;
  return {
    id:round.id,
    gameType:round.game_type,
    legCount,
    roundDate:round.round_date,
    scheduledStartAt:round.scheduled_start_at,
    betStopAt:round.bet_stop_at,
    roundStatus:round.status,
    systemCount:Number(round.system_count || 0),
    systemRegistered:Number(round.system_count || 0) > 0,
    legs:(legs || []).map((row) => ({
      legNumber:Number(row.leg_number),
      raceId:row.race_id,
      raceNumber:row.race_number == null ? null : Number(row.race_number),
      raceName:row.race_name || null,
      trackId:row.track_id || null,
      trackName:row.track_name || null,
      distanceM:row.distance_m == null ? null : Number(row.distance_m),
      startMethod:canonicalStartMethod(row.start_method),
      scheduledStartAt:row.scheduled_start_at || null,
      activeEntries:Number(row.active_entries || 0),
      scratchedEntries:Number(row.scratched_entries || 0)
    }))
  };
}

export async function getUpcomingGameLeg(env, roundId, legNumber) {
  if (!env.DB) throw new Error('DB is not configured');
  const round = await getUpcomingGameRound(env, roundId);
  if (!round) return null;
  const leg = round.legs.find((item) => item.legNumber === Number(legNumber));
  if (!leg) return null;
  const targetStart = roundHistoryCutoff(round, leg);
  const gameSourceId = 'game:' + round.id;
  const marketCutoff=roundMarketCutoff(round,leg);
  // Historical race replays can be fetched after a more relevant startlist.
  // Keep the factual event date separate from its actual capture timestamp.
  const sourceDate = (alias, observation) =>
    'COALESCE(' + officialSourceEventDateSql(alias) + ',date(' + observation + '))';

  const { results:entries } = await env.DB.prepare(`
    SELECT re.id race_entry_id,re.horse_id,re.driver_id,re.trainer_id,re.start_number,re.actual_lane,re.start_tier,
      re.actual_start_distance_m,re.handicap_m,re.scratched,re.source_start_id,re.declared_horse_name,
      COALESCE(h.canonical_name,re.declared_horse_name) horse_name,h.sex,h.birth_year,
      COALESCE(d.canonical_name,re.declared_driver_name) driver_name,
      COALESCE(tr.canonical_name,re.declared_trainer_name) trainer_name,
      (
        SELECT hp.age_years
        FROM horse_profile_snapshots hp INDEXED BY idx_horse_profile_snapshots_asof
        CROSS JOIN official_snapshot_source_sync hp_sync ON hp_sync.source_record_id=hp.source_record_id AND hp_sync.status='complete'
        CROSS JOIN source_records hp_source ON hp_source.id=hp.source_record_id AND hp_source.source_type='official_provider'
        WHERE hp.horse_id=re.horse_id
          AND hp.quality_status='verified_official_snapshot'
          AND hp.age_years BETWEEN 1 AND 30
          AND hp_source.quality_status='normalized_verified_subset'
          AND substr(hp.observed_at,1,4)=?
          AND substr(${sourceDate('hp_source','hp.observed_at')},1,4)=substr(hp.observed_at,1,4)
          AND julianday(hp.observed_at)<=julianday(?)
          AND julianday(hp_source.fetched_at)<=julianday(?)
        ORDER BY (hp_source.external_id=?) DESC,${sourceDate('hp_source','hp.observed_at')} DESC,
          julianday(hp.observed_at) DESC,hp.id DESC LIMIT 1
      ) verified_profile_age,
      (
        SELECT CAST(json_extract(no.fields_json,'$.ageYears') AS INTEGER)
        FROM normalized_observations no INDEXED BY idx_normalized_observations_entity
        CROSS JOIN source_records sr ON sr.id=no.source_record_id
        WHERE no.entity_type='horse' AND no.entity_id=re.horse_id
          AND no.quality_status='normalized_verified_subset'
          AND sr.source_type='official_provider'
          AND sr.quality_status='normalized_verified_subset'
          AND substr(no.observed_at,1,4)=?
          AND substr(${sourceDate('sr','no.observed_at')},1,4)=substr(no.observed_at,1,4)
          AND julianday(no.observed_at)<=julianday(?)
          AND julianday(sr.fetched_at)<=julianday(?)
          AND json_type(no.fields_json,'$.ageYears')='integer'
          AND CAST(json_extract(no.fields_json,'$.ageYears') AS INTEGER) BETWEEN 1 AND 30
        ORDER BY (sr.external_id=?) DESC,${sourceDate('sr','no.observed_at')} DESC,
          julianday(no.observed_at) DESC,no.id DESC LIMIT 1
      ) verified_live_age,
      (
        SELECT bs.bet_percent
        FROM betting_snapshots bs
        JOIN source_records market_source ON market_source.id=bs.source_record_id
        WHERE bs.game_round_id=? AND bs.leg_number=? AND bs.race_entry_id=re.id
          AND bs.bet_percent BETWEEN 0 AND 100
          AND julianday(bs.captured_at)<=julianday(?)
          AND julianday(market_source.fetched_at)<=julianday(?)
          AND market_source.source_type='official_provider'
          AND market_source.quality_status='normalized_verified_subset'
        ORDER BY julianday(bs.captured_at) DESC,bs.id DESC LIMIT 1
      ) bet_percent
    FROM race_entries re INDEXED BY idx_entries_race
    LEFT JOIN horses h ON h.id=re.horse_id
    LEFT JOIN drivers d ON d.id=re.driver_id
    LEFT JOIN trainers tr ON tr.id=re.trainer_id
    WHERE re.race_id=?
    ORDER BY re.start_number ASC,re.id ASC
  `).bind(round.roundDate.slice(0,4), targetStart, targetStart, gameSourceId,
    round.roundDate.slice(0,4), targetStart, targetStart, gameSourceId,
    round.id, leg.legNumber, marketCutoff,marketCutoff,leg.raceId).all();

  // One batched equipment read for the leg, never one query per horse. Only verified
  // equipment observations can appear on the card; absent data stays unknown.
  const { results:equipmentRows } = await env.DB.prepare(`
    WITH latest_game AS MATERIALIZED (
      SELECT id FROM source_records
      WHERE source_type='official_provider' AND external_id=?
        AND quality_status='normalized_verified_subset' AND julianday(fetched_at)<=julianday(?)
      ORDER BY julianday(fetched_at) DESC,id DESC LIMIT 1
    )
    SELECT eq.race_entry_id,eq.shoes_front,eq.shoes_rear,eq.barefoot_front,eq.barefoot_rear,
      eq.sulky_type,eq.change_from_previous_json,eq.verification_status
    FROM race_entries current_entry INDEXED BY idx_entries_race
    CROSS JOIN equipment eq INDEXED BY idx_equipment_entry ON current_entry.id=eq.race_entry_id
    CROSS JOIN source_records eq_source ON eq_source.id=eq.source_record_id
    WHERE current_entry.race_id=?
      AND julianday(eq_source.fetched_at)<=julianday(?)
      AND (NOT EXISTS(SELECT 1 FROM latest_game) OR eq.source_record_id=(SELECT id FROM latest_game))
    ORDER BY eq.race_entry_id,julianday(eq_source.fetched_at) DESC,eq.id DESC
  `).bind(gameSourceId,targetStart,leg.raceId,targetStart).all();
  const equipmentByEntry = new Map();
  for (const item of equipmentRows || []) {
    if (equipmentByEntry.has(item.race_entry_id)) continue;
    const known = [item.shoes_front,item.shoes_rear,item.barefoot_front,item.barefoot_rear,item.sulky_type]
      .some((value) => value != null && value !== '');
    // A newer incomplete or unreported observation invalidates stale
    // display values. Record the null so an older row cannot replace it.
    if (!known || !['reported','verified'].includes(String(item.verification_status||'').toLowerCase())) {
      equipmentByEntry.set(item.race_entry_id,null);
      continue;
    }
    let change = null;
    try { const parsed = JSON.parse(item.change_from_previous_json || 'null');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) change = parsed;
    } catch { /* Invalid optional change metadata must not hide verified equipment state. */ }
    equipmentByEntry.set(item.race_entry_id, {
      shoesFront:item.shoes_front || null, shoesRear:item.shoes_rear || null,
      barefootFront:item.barefoot_front == null ? null : Number(item.barefoot_front) === 1,
      barefootRear:item.barefoot_rear == null ? null : Number(item.barefoot_rear) === 1,
      sulkyType:item.sulky_type || null, change
    });
  }

  const { results:history } = await env.DB.prepare(`
    SELECT cur.id current_entry_id,hre.id prior_entry_id,hr.start_method,xd.first_200_time,xd.last_400_time,
      xsr.fetched_at
    FROM race_entries cur INDEXED BY idx_entries_race
    CROSS JOIN race_entries hre INDEXED BY idx_entries_horse_race ON hre.horse_id=cur.horse_id AND hre.id<>cur.id AND COALESCE(hre.scratched,0)=0
    CROSS JOIN races hr ON hr.id=hre.race_id
    CROSS JOIN xlabs_data xd INDEXED BY idx_xlabs_entry ON xd.race_entry_id=hre.id
    CROSS JOIN source_records xsr ON xsr.id=xd.source_record_id
    WHERE cur.race_id=?
      AND xd.quality_status='xlabs-telemetry-v1'
      AND xsr.source_type='xlabs_race_json'
      AND ${priorRaceCondition('hr')}
      AND julianday(xsr.fetched_at)<=julianday(?)
    ORDER BY cur.id,hr.race_date DESC,hr.race_number DESC,julianday(xsr.fetched_at) DESC,xd.id DESC
  `).bind(leg.raceId, targetStart, round.roundDate, targetStart).all();

  const byEntry = new Map();
  const telemetrySeen = new Map();
  for (const row of history || []) {
    if (!telemetrySeen.has(row.current_entry_id)) telemetrySeen.set(row.current_entry_id,new Set());
    const seen = telemetrySeen.get(row.current_entry_id);
    if (seen.has(row.prior_entry_id)) continue;
    seen.add(row.prior_entry_id);
    if (!byEntry.has(row.current_entry_id)) byEntry.set(row.current_entry_id, []);
    byEntry.get(row.current_entry_id).push(row);
  }

  const currentYear = Number(round.roundDate.slice(0, 4));
  const prevYear = currentYear - 1;
  const currentYearScope = `year:${currentYear}`;
  const prevYearScope = `year:${prevYear}`;

  // Batched official stat snapshots, including completed observations of unchanged facts.
  // Include current/previous years and lifetime records.
  const [{ results:statSnapshots }, { results:recordSnapshots }, { results:priorResults }, { results:moneyObservations }] = await Promise.all([
    env.DB.prepare(`
      WITH current_horses AS MATERIALIZED (
        SELECT DISTINCT horse_id FROM race_entries INDEXED BY idx_entries_race WHERE race_id=?
      ), scoped_stats AS MATERIALIZED (
        SELECT hss.*
        FROM current_horses ch
        CROSS JOIN horse_stat_snapshots hss INDEXED BY idx_horse_stat_snapshots_asof ON hss.horse_id=ch.horse_id
        WHERE hss.snapshot_scope IN ('life', ?, ?)
      ), stat_events AS (
        SELECT scoped_stats.*,
          scoped_stats.observed_at AS effective_observed_at,
          scoped_stats.source_record_id AS effective_source_record_id
        FROM scoped_stats
        UNION ALL
        SELECT scoped_stats.*, oso.observed_at, oso.source_record_id
        FROM scoped_stats
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='horse_stat' AND oso.snapshot_id=scoped_stats.id
          AND oso.entity_key=scoped_stats.horse_id AND oso.scope_key=scoped_stats.snapshot_scope
          AND julianday(scoped_stats.observed_at)<=julianday(oso.observed_at)
        WHERE NOT (oso.source_record_id=scoped_stats.source_record_id
          AND oso.observed_at=scoped_stats.observed_at)
      )
      SELECT hss.horse_id,hss.snapshot_scope,hss.starts,hss.wins,hss.seconds,hss.thirds,
        hss.effective_source_record_id,hss_source.external_id AS source_external_id,
        ${sourceDate('hss_source','hss.effective_observed_at')} AS event_date,
        (
          SELECT CAST(json_extract(no.fields_json,'$.careerEarningsSek') AS INTEGER)
          FROM normalized_observations no
          WHERE no.entity_type='horse' AND no.entity_id=hss.horse_id
            AND no.source_record_id=hss.effective_source_record_id
            AND no.quality_status='normalized_verified_subset'
            AND julianday(no.observed_at)<=julianday(?)
            AND json_type(no.fields_json,'$.careerEarningsSek')='integer'
            AND json_extract(no.fields_json,'$.careerEarningsSek') BETWEEN 0 AND 9007199254740991
          LIMIT 1
        ) verified_career_earnings_sek
      FROM stat_events hss
      CROSS JOIN official_snapshot_source_sync hss_sync ON hss_sync.source_record_id=hss.effective_source_record_id AND hss_sync.status='complete'
      CROSS JOIN source_records hss_source ON hss_source.id=hss.effective_source_record_id
        AND hss_source.source_type='official_provider'
        AND hss_source.quality_status='normalized_verified_subset'
      WHERE hss.quality_status='verified_official_snapshot'
        AND julianday(hss.effective_observed_at)<=julianday(?)
        AND julianday(hss_source.fetched_at)<=julianday(?)
        AND ${sourceDate('hss_source','hss.effective_observed_at')}<=date(?)
      ORDER BY hss.horse_id,hss.snapshot_scope,(hss_source.external_id=?) DESC,
        event_date DESC,(substr(hss_source.external_id,1,5)='game:') DESC,
        julianday(hss.effective_observed_at) DESC,hss.effective_source_record_id DESC,hss.id DESC
    `).bind(leg.raceId, prevYearScope, currentYearScope, targetStart,
      targetStart,targetStart,round.roundDate,gameSourceId).all(),
    env.DB.prepare(`
      WITH current_horses AS MATERIALIZED (SELECT DISTINCT horse_id FROM race_entries INDEXED BY idx_entries_race WHERE race_id=?),
      scoped_records AS MATERIALIZED (
        SELECT hrs.* FROM current_horses ch CROSS JOIN horse_record_snapshots hrs INDEXED BY idx_horse_record_snapshots_asof ON hrs.horse_id=ch.horse_id
        WHERE hrs.record_scope IN ('life','current') AND hrs.quality_status='verified_official_snapshot'
      ), record_events AS (
        SELECT scoped_records.*,observed_at effective_observed_at,source_record_id effective_source_record_id FROM scoped_records
        UNION ALL
        SELECT scoped_records.*,oso.observed_at,oso.source_record_id FROM scoped_records
        CROSS JOIN official_snapshot_observations oso INDEXED BY idx_official_snapshot_observations_snapshot_lookup
          ON oso.snapshot_family='horse_record' AND oso.snapshot_id=scoped_records.id
          AND oso.entity_key=scoped_records.horse_id
          AND oso.scope_key=scoped_records.record_scope||':'||scoped_records.record_ordinal
          AND julianday(scoped_records.observed_at)<=julianday(oso.observed_at)
        WHERE NOT (oso.source_record_id=scoped_records.source_record_id AND oso.observed_at=scoped_records.observed_at)
      )
      SELECT DISTINCT hrs.horse_id,hrs.start_method,hrs.distance_group,hrs.time_minutes,hrs.time_seconds,hrs.time_tenths
      FROM record_events hrs
      CROSS JOIN official_snapshot_source_sync os ON os.source_record_id=hrs.effective_source_record_id AND os.status='complete'
      CROSS JOIN source_records sr ON sr.id=hrs.effective_source_record_id AND sr.source_type='official_provider'
        AND sr.quality_status='normalized_verified_subset'
      WHERE julianday(hrs.effective_observed_at)<=julianday(?)
        AND julianday(sr.fetched_at)<=julianday(?)
        AND ${sourceDate('sr','hrs.effective_observed_at')}<=date(?)
    `).bind(leg.raceId,targetStart,targetStart,round.roundDate).all(),
    env.DB.prepare(`
      SELECT cur.id current_entry_id,cur.horse_id,hr.id prior_race_id,hre.id prior_entry_id,
        hr.race_date,hr.race_number,hr.distance_m,hr.start_method,hr.scheduled_start_at,
        ht.canonical_name track_name,hd.canonical_name driver_name,hre.actual_lane,
        hr.first_prize_sek,hre.handicap_m,hre.actual_start_distance_m,rr.placing,rr.placing_text,rr.prize_sek,rr.km_time,rr.disqualified,rr.gallop,rr.result_status
      FROM race_entries cur INDEXED BY idx_entries_race
      CROSS JOIN race_entries hre INDEXED BY idx_entries_horse_race ON hre.horse_id=cur.horse_id AND hre.id<>cur.id AND COALESCE(hre.scratched,0)=0
      CROSS JOIN races hr ON hr.id=hre.race_id
      CROSS JOIN race_results rr ON rr.race_entry_id=hre.id
      LEFT JOIN source_records result_source ON result_source.id=rr.source_record_id
      LEFT JOIN tracks ht ON ht.id=hr.track_id
      LEFT JOIN drivers hd ON hd.id=hre.driver_id
      WHERE cur.race_id=? AND rr.result_status IN ('official','final')
        AND ${priorRaceCondition('hr')}
        AND (rr.source_record_id IS NULL OR julianday(result_source.fetched_at)<=julianday(?))
      ORDER BY cur.id,hr.race_date DESC,julianday(hr.scheduled_start_at) DESC,hr.race_number DESC,hre.id DESC
    `).bind(leg.raceId, targetStart, round.roundDate, targetStart).all(),
    // Resolve immutable horse.money observations by the relevant sporting
    // event, then capture time. Never use a global historical maximum or
    // the mutable horses table as an as-of amount.
    env.DB.prepare(`
      SELECT cur.horse_id,CAST(json_extract(no.fields_json,'$.careerEarningsSek') AS INTEGER) AS money_sek,
        sr.fetched_at AS source_fetched_at,sr.external_id,
        ${sourceDate('sr','no.observed_at')} AS event_date
      FROM race_entries cur INDEXED BY idx_entries_race
      CROSS JOIN normalized_observations no INDEXED BY idx_normalized_observations_entity ON no.entity_type='horse' AND no.entity_id=cur.horse_id
      CROSS JOIN source_records sr ON sr.id=no.source_record_id
      WHERE cur.race_id=?
        AND no.quality_status='normalized_verified_subset'
        AND sr.source_type='official_provider'
        AND sr.quality_status='normalized_verified_subset'
        AND julianday(no.observed_at)<=julianday(?)
        AND julianday(sr.fetched_at)<=julianday(?)
        AND json_type(no.fields_json,'$.careerEarningsSek')='integer'
        AND json_extract(no.fields_json,'$.careerEarningsSek') BETWEEN 0 AND 9007199254740991
        AND ${sourceDate('sr','no.observed_at')}<=date(?)
      ORDER BY cur.horse_id,(sr.external_id=?) DESC,event_date DESC,
        (substr(sr.external_id,1,5)='game:') DESC,julianday(sr.fetched_at) DESC,no.id DESC
    `).bind(leg.raceId,targetStart,targetStart,round.roundDate,gameSourceId).all()
  ]);

  const rawFacts=await readCurrentGameHorseFacts(env,round,leg,targetStart,entries||[],statSnapshots||[]);
  const moneyByHorse = new Map();
  for (const observed of [...(rawFacts?.money||[]),...(moneyObservations||[])]) {
    const moneySek = Number(observed.money_sek);
    if (!Number.isSafeInteger(moneySek) || moneySek < 0) continue;
    if (!moneyByHorse.has(observed.horse_id)) {
      moneyByHorse.set(observed.horse_id,{moneySek,eventDate:observed.event_date,
        source:observed.external_id,conflict:false});
      continue;
    }
    const selected = moneyByHorse.get(observed.horse_id);
    // A decrease or different amounts for the same sporting event can
    // be a correction. Flag it, but never silently substitute the maximum.
    if (moneySek>selected.moneySek ||
        (selected.eventDate===observed.event_date && moneySek!==selected.moneySek)) selected.conflict=true;
  }

  const emptyCounts = () => ({starts:0,wins:0,seconds:0,thirds:0,classified:0});
  const priorByEntry = new Map(), seenPriorByEntry = new Map();
  const knownFinalByHorse = new Map(), knownFinalByHorseYear = new Map(), countedByHorse = new Map();
  const isFinal = item => item.result_status==='official'||item.result_status==='final';
  function countStart(counts,prior) {
    counts.starts++;
    const placing=prior.placing==null?null:Number(prior.placing);
    if (placing===1) counts.wins++;
    if (placing===2) counts.seconds++;
    if (placing===3) counts.thirds++;
    if ((Number.isSafeInteger(placing)&&placing>=0)||Number(prior.disqualified)===1) counts.classified++;
  }
  for (const prior of priorResults || []) {
    if (!priorByEntry.has(prior.current_entry_id)) priorByEntry.set(prior.current_entry_id,[]);
    if (!seenPriorByEntry.has(prior.current_entry_id)) seenPriorByEntry.set(prior.current_entry_id,new Set());
    const entrySeen=seenPriorByEntry.get(prior.current_entry_id);
    if (!entrySeen.has(prior.prior_race_id)) {
      entrySeen.add(prior.prior_race_id);
      priorByEntry.get(prior.current_entry_id).push(prior);
    }
    if (!isFinal(prior)) continue;
    if (!countedByHorse.has(prior.horse_id)) countedByHorse.set(prior.horse_id,new Set());
    const seen=countedByHorse.get(prior.horse_id);
    if (seen.has(prior.prior_race_id)) continue;
    seen.add(prior.prior_race_id);
    if (!knownFinalByHorse.has(prior.horse_id)) knownFinalByHorse.set(prior.horse_id,emptyCounts());
    countStart(knownFinalByHorse.get(prior.horse_id),prior);
    const year=Number(String(prior.race_date||'').slice(0,4));
    if (!Number.isSafeInteger(year)||year<1800) continue;
    if (!knownFinalByHorseYear.has(prior.horse_id)) knownFinalByHorseYear.set(prior.horse_id,new Map());
    const years=knownFinalByHorseYear.get(prior.horse_id);
    if (!years.has(year)) years.set(year,emptyCounts());
    countStart(years.get(year),prior);
  }

  // Check every known podium count, not just the number of starts.
  // Missing values are never interpreted as zero. Equal denominators may
  // use a compatible older complete row; differing denominators cannot.
  const placingKeys=['wins','seconds','thirds'];
  function validAggregate(snap,known) {
    const starts=snap.starts==null?null:Number(snap.starts);
    if (!Number.isSafeInteger(starts)||starts<known.starts) return false;
    let minimum=known.classified-known.wins-known.seconds-known.thirds;
    for (const key of placingKeys) {
      const value=snap[key]==null?null:Number(snap[key]);
      if (value!=null&&(!Number.isSafeInteger(value)||value<known[key]||value>starts)) return false;
      minimum+=value??known[key];
    }
    return minimum<=starts;
  }
  const statsByHorse=new Map(),annualConflictsByHorse=new Map(),currentAnnualSeen=new Set();
  for (const snap of [...(rawFacts?.stats||[]),...(statSnapshots||[])]) {
    const known=snap.snapshot_scope==='life'?(knownFinalByHorse.get(snap.horse_id)||emptyCounts())
      :(knownFinalByHorseYear.get(snap.horse_id)?.get(Number(snap.snapshot_scope.slice(5)))||emptyCounts());
    const valid=validAggregate(snap,known);
    // An internally plausible aggregate from the exact current game can
    // disagree with the stored distinct finalized results. Preserve both
    // facts and explicitly label the lower-bound display. Never silently
    // replace this contradiction with an older apparently exact total.
    if (snap.snapshot_scope!=='life'&&snap.source_external_id===gameSourceId) {
      const key=snap.horse_id+'|'+snap.snapshot_scope;
      if (!currentAnnualSeen.has(key)) {
        currentAnnualSeen.add(key);
        if (!valid&&validAggregate(snap,emptyCounts())) {
          const year=Number(snap.snapshot_scope.slice(5));
          const official={year,starts:Number(snap.starts),wins:snap.wins==null?null:Number(snap.wins),
            seconds:snap.seconds==null?null:Number(snap.seconds),thirds:snap.thirds==null?null:Number(snap.thirds)};
          const knownMinimum={year,starts:known.starts,wins:known.wins,seconds:known.seconds,thirds:known.thirds};
          const reason=official.starts<known.starts?'starts_below_known':
            placingKeys.some(name=>official[name]!=null&&official[name]<known[name])?'podium_below_known':'capacity_below_known';
          if (!annualConflictsByHorse.has(snap.horse_id)) annualConflictsByHorse.set(snap.horse_id,new Map());
          annualConflictsByHorse.get(snap.horse_id).set(year,{official,knownMinimum,reason});
        }
      }
    }
    if (!valid) continue;
    if (!statsByHorse.has(snap.horse_id)) statsByHorse.set(snap.horse_id,new Map());
    const scopes=statsByHorse.get(snap.horse_id);
    if (!scopes.has(snap.snapshot_scope)) scopes.set(snap.snapshot_scope,[]);
    scopes.get(snap.snapshot_scope).push(snap);
  }
  function selectAggregate(candidates,known) {
    if (!candidates?.length) return null;
    const selected={...candidates[0]};
    for (const candidate of candidates.slice(1)) {
      if (Number(candidate.starts)!==Number(selected.starts)) continue;
      if (placingKeys.some(key=>selected[key]!=null&&candidate[key]!=null&&Number(selected[key])!==Number(candidate[key]))) continue;
      const merged={...selected};
      for (const key of placingKeys) if (merged[key]==null&&candidate[key]!=null) merged[key]=candidate[key];
      if (validAggregate(merged,known)) Object.assign(selected,merged);
    }
    if (known.starts===Number(selected.starts)&&known.classified===known.starts) {
      for (const key of placingKeys) if (selected[key]==null) selected[key]=known[key];
    }
    return selected;
  }

  const recordsByHorse = new Map();
  for (const rec of [...(rawFacts?.records||[]),...(recordSnapshots||[])]) {
    if (!recordsByHorse.has(rec.horse_id)) recordsByHorse.set(rec.horse_id, []);
    recordsByHorse.get(rec.horse_id).push(rec);
  }

  return {
    round:{ id:round.id, gameType:round.gameType, roundDate:round.roundDate, betStopAt:round.betStopAt },
    leg,
    entries:(entries || []).map((row) => {
      const rows = byEntry.get(row.race_entry_id) || [];
      const legDistanceGroup=distanceGroupForMeters(row.actual_start_distance_m??
        (leg.distanceM==null?null:Number(leg.distanceM)+Number(row.handicap_m||0)));
      const declaration = rawFacts?.declarations.get(row.race_entry_id);
      const scopes = declaration?.scopes ?? statsByHorse.get(row.horse_id) ?? new Map();
      if (declaration) {
        for (const [scope, [candidate]] of scopes) {
          if (!validAggregate(candidate,emptyCounts())) scopes.delete(scope);
        }
      }
      const lifeCandidates=scopes.get('life')||[];
      const lifeSnap=selectAggregate(lifeCandidates,knownFinalByHorse.get(row.horse_id)||emptyCounts());
      const prevSnap=selectAggregate(scopes.get(prevYearScope),knownFinalByHorseYear.get(row.horse_id)?.get(prevYear)||emptyCounts());
      const currSnap=selectAggregate(scopes.get(currentYearScope),knownFinalByHorseYear.get(row.horse_id)?.get(currentYear)||emptyCounts());
      const prior = priorByEntry.get(row.race_entry_id) || [];

      // Stored previous races are only a *subset* of the horse's career unless
      // their count matches the verified official lifetime start total.
      let storedResultStarts = 0;
      const firstPrizes = [], earnedPrizes = [];
      const verifiedYearStarts = new Map();
      let bestRecord = null;
      for (const item of prior) {
        // A placeholder result is not proof of a completed career start.
        if (item.result_status === 'official' || item.result_status === 'final') {
          storedResultStarts += 1;
          const resultYear = Number(String(item.race_date || '').slice(0,4));
          if (Number.isSafeInteger(resultYear)) verifiedYearStarts.set(resultYear, (verifiedYearStarts.get(resultYear) || 0) + 1);
          // Separate the race's first prize from this horse's actual payout.
          // Only a known, verified per-race amount belongs in either median.
          if (item.first_prize_sek != null) firstPrizes.push(item.first_prize_sek);
          if (item.prize_sek != null) earnedPrizes.push(item.prize_sek);
        }
        if (isFinal(item) && Number(item.disqualified) !== 1 && item.km_time) {
          const itemMethod = canonicalStartMethod(item.start_method);
          const effectiveDist = item.actual_start_distance_m??
            (item.distance_m==null?null:Number(item.distance_m)+Number(item.handicap_m||0));
          if (leg.startMethod!=='unknown' && itemMethod === leg.startMethod && distanceGroupForMeters(effectiveDist).key === legDistanceGroup.key && legDistanceGroup.key !== 'unknown') {
            const sec = parsePaceSeconds(item.km_time);
            if (sec != null && (!bestRecord || sec < bestRecord.seconds)) {
              // A verified, as-of final race provides placement and track.
              // Historical snapshot-only records cannot supply that context.
              bestRecord = {
                seconds:sec,value:item.km_time,raceEntryId:item.prior_entry_id,
                // A source-backed 0 is an official unplaced finish, not missing data.
                placing:Number.isSafeInteger(item.placing)&&item.placing>=0?item.placing:null,
                trackName:typeof item.track_name==='string'&&item.track_name.trim()?item.track_name.trim():null,
                year:typeof item.race_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(item.race_date)
                  ?Number(item.race_date.slice(0,4)):null
              };
            }
          }
        }
      }

      for (const rec of declaration?.records ?? recordsByHorse.get(row.horse_id) ?? []) {
        if (leg.startMethod==='unknown'||canonicalStartMethod(rec.start_method) !== leg.startMethod) continue;
        if (!recordSnapshotMatchesDistanceGroup(rec.distance_group, legDistanceGroup.key)) continue;
        const formatted = formatRecordSnapshotTime(rec.time_minutes, rec.time_seconds, rec.time_tenths);
        const sec = formatted ? parsePaceSeconds(formatted) : null;
        if (sec != null && (!bestRecord || sec < bestRecord.seconds)) {
          bestRecord = { seconds:sec, value:formatted };
        }
      }

      // The provider exposes multiple raw aggregates with UNVERIFIED money units.
      // None of earnings_raw / earnings_per_start_raw is a proven SEK field.
      // Never use them for a kronor display; career winnings in the verified
      // horse observation are explicitly normalized as SEK.
      const candidateLifeStarts = lifeSnap?.starts == null ? null : Number(lifeSnap.starts);
      const candidateLifeWins = lifeSnap?.wins == null ? null : Number(lifeSnap.wins);
      const validLifeStarts = Number.isSafeInteger(candidateLifeStarts) && candidateLifeStarts > 0
        && candidateLifeStarts >= storedResultStarts
        && (candidateLifeWins == null || (Number.isSafeInteger(candidateLifeWins)
          && candidateLifeWins >= 0 && candidateLifeWins <= candidateLifeStarts));
      const lifeStarts = validLifeStarts ? candidateLifeStarts : null;
      const careerWinRate = lifeStarts != null && candidateLifeWins != null
        ? candidateLifeWins / lifeStarts : null;
      // Only a same-source numerator and denominator may be divided.
      // An older complete observation can supply the ratio if both its
      // career amount and its starts agree with the selected current facts.
      const moneyRecord=declaration ?? moneyByHorse.get(row.horse_id) ?? null;
      const careerEarningsSek=moneyRecord?.moneySek??null;
      const careerMoneySourceConflict=moneyRecord?.conflict??false;
      // Lifetime money / lifetime starts is a MEAN, not a median. Use only
      // individually recorded final-race SEK amounts; preserve partial sample
      // coverage instead of substituting an unverifiable career-wide value.
      const firstPrizeSample=medianKnownRaceMoneySek(firstPrizes);
      const earningsSample=medianKnownRaceMoneySek(earnedPrizes);
      const medianFirstPrizeSek=firstPrizeSample.medianSek;
      const medianEarningsPerStartSek=earningsSample.medianSek;
      const firstPrizeCoverage=knownRaceMoneyCoverage(firstPrizeSample.knownStarts,storedResultStarts,lifeStarts);
      const earningsCoverage=knownRaceMoneyCoverage(earningsSample.knownStarts,storedResultStarts,lifeStarts);

      const yearConflicts=annualConflictsByHorse.get(row.horse_id)||new Map();
      const buildYearSummary = (year, snap) => {
        const conflict=yearConflicts.get(year);
        if (conflict) return {...conflict.knownMinimum,partial:true};
        if (snap && snap.starts != null && Number.isSafeInteger(Number(snap.starts))
          && Number(snap.starts) >= (verifiedYearStarts.get(year) || 0)) {
          const knownPlacings = [snap.wins,snap.seconds,snap.thirds].filter(value => value != null).map(Number);
          if (knownPlacings.some(value => !Number.isSafeInteger(value) || value < 0)
            || knownPlacings.reduce((sum,value) => sum + value,0) > Number(snap.starts)) return null;
          return {
            year,
            starts:Number(snap.starts),
            wins:snap.wins == null ? null : Number(snap.wins),
            seconds:snap.seconds == null ? null : Number(snap.seconds),
            thirds:snap.thirds == null ? null : Number(snap.thirds)
          };
        }
        // Own finalized races are a trustworthy *lower bound*, not a
        // complete official year total. Mark this explicitly as partial.
        const known = knownFinalByHorseYear.get(row.horse_id)?.get(year);
        if (known?.starts > 0) return {year,starts:known.starts,wins:known.wins,seconds:known.seconds,thirds:known.thirds,partial:true};
        return null;
      };

      return {
        raceEntryId:row.race_entry_id,
        horseId:row.horse_id,
        horseName:row.horse_name,
        sex:row.sex || null,
        // Latest verified official age outranks a stale or conflicting birth-year inference.
        age:declaration?.age ?? rawFacts?.ages.get(row.horse_id) ?? (row.verified_live_age != null ? Number(row.verified_live_age)
          : (row.verified_profile_age != null ? Number(row.verified_profile_age)
            : (row.birth_year == null ? null : Number(round.roundDate.slice(0, 4)) - Number(row.birth_year)))),
        equipment:equipmentByEntry.get(row.race_entry_id) || null,
        driverId:row.driver_id || null,
        driverName:row.driver_name || null,
        trainerId:row.trainer_id || null,
        trainerName:row.trainer_name || null,
        startNumber:row.start_number == null ? null : Number(row.start_number),
        lane:row.actual_lane == null ? null : Number(row.actual_lane),
        startTier:row.start_tier == null ? null : Number(row.start_tier),
        handicapM:row.handicap_m == null ? 0 : Number(row.handicap_m),
        actualStartDistanceM:row.actual_start_distance_m == null ? null : Number(row.actual_start_distance_m),
        scratched:Number(row.scratched) === 1,
        betPercent:numeric(row.bet_percent),
        recentStarts:prior.filter(isFinal).slice(0,5).map(item=>{
          const x=rows.find(value=>value.prior_entry_id===item.prior_entry_id);
          return {raceEntryId:item.prior_entry_id,race_date:item.race_date,race_number:item.race_number,
            track_name:item.track_name,driver_name:item.driver_name,start_method:item.start_method,
            distance_m:item.actual_start_distance_m??(item.distance_m==null?null:Number(item.distance_m)+Number(item.handicap_m||0)),
            actual_lane:item.actual_lane,placing:item.placing,placing_text:item.placing_text,
            gallop:item.gallop,disqualified:item.disqualified,result_status:item.result_status,
            km_time:parsePaceSeconds(item.km_time)!=null?item.km_time:null,
            xlabs:x?{first200Time:parsePaceSeconds(x.first_200_time)!=null?x.first_200_time:null,
              last400Time:parsePaceSeconds(x.last_400_time)!=null?x.last_400_time:null}:null};
        }),
        careerWinRate,
        careerEarningsSek,
        careerMoneySourceConflict,
        medianFirstPrizeSek,
        firstPrizeCoverage,
        medianEarningsPerStartSek,
        earningsCoverage,
        yearStats:{
          prevYear:buildYearSummary(prevYear, prevSnap),
          currentYear:buildYearSummary(currentYear, currSnap)
        },
        annualSourceConflicts:{
          prevYear:yearConflicts.get(prevYear)||null,
          currentYear:yearConflicts.get(currentYear)||null
        },
        matchingRecord:{
          value:bestRecord?.value || null,
          distanceGroup:legDistanceGroup.key,
          startMethod:leg.startMethod,
          // Attribute only a winning record time matched to an actual,
          // verified historical race; equal snapshot times keep that proof.
          raceEntryId:bestRecord?.raceEntryId||null,
          placing:bestRecord?.placing??null,
          trackName:bestRecord?.trackName||null,
          year:bestRecord?.year??null
        },
        fastestFirst200:formatBest(rows, 'first_200_time', (item) => leg.startMethod!=='unknown'&&canonicalStartMethod(item.start_method) === leg.startMethod),
        fastestLast400:formatBest(rows, 'last_400_time')
      };
    })
  };
}

export async function getUpcomingLegHorseForms(env, roundId, legNumber, options = {}) {
  const round = await getUpcomingGameRound(env, roundId);
  if (!round) return null;
  const leg = round.legs.find((item) => item.legNumber === Number(legNumber));
  if (!leg) return null;
  const { results } = await env.DB.prepare(`
    SELECT id race_entry_id, horse_id
    FROM race_entries
    WHERE race_id=? AND horse_id IS NOT NULL AND COALESCE(scratched,0)=0
    ORDER BY start_number ASC,id ASC
  `).bind(leg.raceId).all();
  const formOptions=roundFormOptions(round,leg,options);
  // The existing calendar-year calculator already has a verified bulk path.
  // Use it for all starters in this leg instead of N per-horse form queries.
  // Scoring weights remain unchanged; only finalized as-of results enter.
  const horses = [...new Set((results || []).map((entry) => String(entry.horse_id)).filter(Boolean))];
  const formByHorse = await getCalendarYearHorseFormsBatch(env, horses, formOptions);
  const forms = (results || []).map((entry) => {
    const form = formByHorse.get(String(entry.horse_id)) || null;
    return {
      raceEntryId:entry.race_entry_id,
      horseId:entry.horse_id,
      score:form?.score ?? null,
      usedStarts:form?.usedStarts ?? 0,
      ...(options.includeEvidence?{evidence:form?.starts||[]}: {})
    };
  });
  return { roundId:round.id, legNumber:leg.legNumber, forms };
}

function laneSql(context) {
  if (context.key === 'auto_front') return "(LOWER(COALESCE(hr.start_method,'')) IN ('auto','autostart') AND hre.actual_lane BETWEEN 1 AND 8)";
  if (context.key === 'auto_back') return "(LOWER(COALESCE(hr.start_method,'')) IN ('auto','autostart') AND hre.actual_lane BETWEEN 9 AND 12)";
  if (context.key === 'volt_advantage') return "(LOWER(COALESCE(hr.start_method,'')) IN ('volt','volte','voltstart') AND hre.actual_lane IN (1,6,7))";
  if (context.key === 'volt_other') return "(LOWER(COALESCE(hr.start_method,'')) IN ('volt','volte','voltstart') AND hre.actual_lane > 0 AND hre.actual_lane NOT IN (1,6,7))";
  return '0=1';
}

function distanceSql(group) {
  const distance='COALESCE(hre.actual_start_distance_m,hr.distance_m+COALESCE(hre.handicap_m,0))';
  if (group.min != null && group.max != null) return `${distance} BETWEEN ${Number(group.min)} AND ${Number(group.max)}`;
  if (group.key === 'other-long') {
    return `${distance} > 2640
      AND NOT (${distance} BETWEEN 2540 AND 2740)
      AND NOT (${distance} BETWEEN 3040 AND 3240)
      AND NOT (${distance} BETWEEN 3540 AND 3740)
      AND NOT (${distance} BETWEEN 4040 AND 4240)`;
  }
  return '0=1';
}

export async function getUpcomingEntryFacts(env, roundId, legNumber, raceEntryId, options = {}) {
  if (!env.DB) throw new Error('DB is not configured');
  const round = await getUpcomingGameRound(env, roundId);
  if (!round) return null;
  const leg = round.legs.find((item) => item.legNumber === Number(legNumber));
  if (!leg) return null;
  const entry = await env.DB.prepare(`
    SELECT re.id,re.horse_id,re.driver_id,re.trainer_id,re.actual_lane,re.start_number,
      re.actual_start_distance_m,re.handicap_m,
      h.canonical_name horse_name,d.canonical_name driver_name,tr.canonical_name trainer_name
    FROM race_entries re
    JOIN horses h ON h.id=re.horse_id
    LEFT JOIN drivers d ON d.id=re.driver_id
    LEFT JOIN trainers tr ON tr.id=re.trainer_id
    WHERE re.id=? AND re.race_id=? LIMIT 1
  `).bind(String(raceEntryId), leg.raceId).first();
  if (!entry) return null;

  const formOptions=roundFormOptions(round,leg,options);
  const targetStart=formOptions.asOfInstant;
  const priorDate=round.roundDate;
  const twelveMonthStart=rollingYearStart(round.roundDate);
  const method = canonicalStartMethod(leg.startMethod);
  const methodCondition = method === 'auto'
    ? "LOWER(COALESCE(hr.start_method,'')) IN ('auto','autostart')"
    : method === 'volt'
      ? "LOWER(COALESCE(hr.start_method,'')) IN ('volt','volte','voltstart')"
      : '0=1';
  const group = distanceGroupForMeters(entry.actual_start_distance_m??
    (leg.distanceM==null?null:Number(leg.distanceM)+Number(entry.handicap_m||0)));
  const lane = laneContext(method, entry.actual_lane);
  const highPrize = raceScopeCondition('high_prize', 'hr');
  const weekday = raceScopeCondition('weekday', 'hr');

  const metrics = await env.DB.prepare(`
    SELECT
      SUM(CASE WHEN hr.race_date>=? THEN 1 ELSE 0 END) win12_starts,
      SUM(CASE WHEN hr.race_date>=? AND rr.placing=1 THEN 1 ELSE 0 END) win12_wins,
      SUM(CASE WHEN rr.gallop IS NOT NULL THEN 1 ELSE 0 END) gallop_starts,
      SUM(CASE WHEN rr.gallop=1 THEN 1 ELSE 0 END) gallops,
      SUM(CASE WHEN hre.driver_id=? THEN 1 ELSE 0 END) driver_starts,
      SUM(CASE WHEN hre.driver_id=? AND rr.placing=1 THEN 1 ELSE 0 END) driver_wins,
      SUM(CASE WHEN hr.track_id=? THEN 1 ELSE 0 END) track_starts,
      SUM(CASE WHEN hr.track_id=? AND rr.placing=1 THEN 1 ELSE 0 END) track_wins,
      SUM(CASE WHEN ${methodCondition} THEN 1 ELSE 0 END) method_starts,
      SUM(CASE WHEN ${methodCondition} AND rr.placing=1 THEN 1 ELSE 0 END) method_wins,
      SUM(CASE WHEN ${distanceSql(group)} THEN 1 ELSE 0 END) distance_starts,
      SUM(CASE WHEN ${distanceSql(group)} AND rr.placing=1 THEN 1 ELSE 0 END) distance_wins,
      SUM(CASE WHEN ${laneSql(lane)} THEN 1 ELSE 0 END) lane_starts,
      SUM(CASE WHEN ${laneSql(lane)} AND rr.placing=1 THEN 1 ELSE 0 END) lane_wins,
      SUM(CASE WHEN ${highPrize} THEN 1 ELSE 0 END) high_starts,
      SUM(CASE WHEN ${highPrize} AND rr.placing=1 THEN 1 ELSE 0 END) high_wins,
      SUM(CASE WHEN ${weekday} THEN 1 ELSE 0 END) weekday_starts,
      SUM(CASE WHEN ${weekday} AND rr.placing=1 THEN 1 ELSE 0 END) weekday_wins
    FROM race_entries hre INDEXED BY idx_entries_horse_race
    JOIN races hr ON hr.id=hre.race_id
    JOIN race_results rr ON rr.race_entry_id=hre.id
    LEFT JOIN source_records result_source ON result_source.id=rr.source_record_id
    WHERE hre.horse_id=?
      AND COALESCE(hre.scratched,0)=0
      AND rr.result_status IN ('official','final')
      AND hr.race_date<=?
      AND ${priorRaceCondition('hr')}
      AND (rr.source_record_id IS NULL OR julianday(result_source.fetched_at)<=julianday(?))
      AND hre.id=(
        SELECT duplicate.id FROM race_entries duplicate INDEXED BY idx_entries_horse_race
        JOIN race_results dr ON dr.race_entry_id=duplicate.id
        LEFT JOIN source_records ds ON ds.id=dr.source_record_id
        WHERE duplicate.horse_id=hre.horse_id AND duplicate.race_id=hre.race_id
          AND COALESCE(duplicate.scratched,0)=0 AND dr.result_status IN ('official','final')
          AND (dr.source_record_id IS NULL OR julianday(ds.fetched_at)<=julianday(?))
        ORDER BY duplicate.id DESC LIMIT 1
      )
  `).bind(
    twelveMonthStart,twelveMonthStart,
    entry.driver_id,entry.driver_id,
    leg.trackId,leg.trackId,
    entry.horse_id,formOptions.asOfDate,targetStart,priorDate,targetStart,targetStart
  ).first();

  const [driverForm, trainerForm] = await Promise.all([
    entry.driver_id ? getCalendarYearDetailForm(env, 'drivers', entry.driver_id, formOptions) : Promise.resolve(null),
    entry.trainer_id ? getCalendarYearDetailForm(env, 'trainers', entry.trainer_id, formOptions) : Promise.resolve(null)
  ]);

  return {
    roundId:round.id,
    legNumber:leg.legNumber,
    raceEntryId:entry.id,
    horse:{ id:entry.horse_id, name:entry.horse_name },
    driver:{ id:entry.driver_id || null, name:entry.driver_name || null, form:driverForm?.formLast?.score ?? null },
    trainer:{ id:entry.trainer_id || null, name:entry.trainer_name || null, form:trainerForm?.formLast?.score ?? null },
    metrics:{
      rolling12Months:rate(metrics?.win12_starts, metrics?.win12_wins),
      gallop:gallopMetric(metrics?.gallop_starts, metrics?.gallops),
      currentDriver:rate(metrics?.driver_starts, metrics?.driver_wins),
      currentTrack:rate(metrics?.track_starts, metrics?.track_wins),
      sameStartMethod:rate(metrics?.method_starts, metrics?.method_wins),
      sameDistanceGroup:{ ...rate(metrics?.distance_starts, metrics?.distance_wins), key:group.key, label:group.label, minM:group.min, maxM:group.max },
      laneType:{ ...rate(metrics?.lane_starts, metrics?.lane_wins), ...lane },
      highPrize:rate(metrics?.high_starts, metrics?.high_wins),
      weekday:rate(metrics?.weekday_starts, metrics?.weekday_wins)
    }
  };
}
