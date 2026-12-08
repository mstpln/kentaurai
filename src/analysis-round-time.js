import { normalizeOfficialStockholmTime } from './official-time.js';

function roundAlias(value) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) throw new Error('round SQL alias must be an identifier');
  return value;
}

// V75 cannot substitute a later leg when its first-leg timestamp is unknown.
// The historical MIN recipe remains unchanged for frozen V85/V86 artifacts.
export function firstLegStartSql(alias = 'gr') {
  const table = roundAlias(alias);
  return `(SELECT MIN(r_cutoff.scheduled_start_at)
    FROM game_legs gl_cutoff JOIN races r_cutoff ON r_cutoff.id=gl_cutoff.race_id
    WHERE gl_cutoff.game_round_id=${table}.id
      AND (${table}.game_type<>'V75' OR gl_cutoff.leg_number=1))`;
}

export function v75RoundCutoffSql(alias = 'gr') {
  const table = roundAlias(alias);
  return `(SELECT value FROM (
    SELECT ${table}.bet_stop_at AS value
    UNION ALL SELECT ${table}.scheduled_start_at
    UNION ALL SELECT ${firstLegStartSql(table)}
  ) WHERE (substr(value,-1)='Z' OR substr(value,-6,1) IN ('+','-'))
    AND julianday(value) IS NOT NULL
  ORDER BY julianday(value) ASC LIMIT 1)`;
}

export function resolveV75RoundCutoff(row) {
  const candidates = ['bet_stop_at', 'scheduled_start_at', 'first_leg_start'].map(field => {
    const raw = row?.[field];
    // These are normalized database facts, not offsetless provider observations.
    if (typeof raw !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(raw.trim())) return null;
    const at = normalizeOfficialStockholmTime(raw);
    return at ? { field, at } : null;
  }).filter(Boolean).sort((a,b) => Date.parse(a.at)-Date.parse(b.at));
  return candidates[0] || null;
}

export function requireV75RoundCutoff(row) {
  const cutoff = resolveV75RoundCutoff(row);
  if (!cutoff) throw new Error('V75 round has no verified first-leg cutoff');
  return cutoff;
}
