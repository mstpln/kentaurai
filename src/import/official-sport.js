// ATG sport identifies racing discipline; result.galloped is a separate
// trotting race result fact, not a galopp-discipline indicator.
// A trotting track can carry a ridden trotting race (ATG race.sport='monté').
function sportText(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;
}

function declaredSports(race) {
  // Map the race discipline only. Keep independent track evidence strict
  // and preserve the original payload for statistics and provenance.
  const sport = sportText(race?.sport)?.normalize('NFC') === 'monté' ? 'trot' : race?.sport;
  return [sport, race?.track?.sport].filter(value => value != null);
}

export function declaredRaceSport(race) {
  const values = declaredSports(race);
  if (!values.length) return 'unknown';
  const kinds = values.map(sportText);
  return kinds.every(kind => kind === kinds[0]) ? kinds[0] || 'unknown' : 'unknown';
}

export function rejectNonTrotOfficialRace(race) {
  if (declaredSports(race).some(value => sportText(value) !== 'trot')) {
    const error = new Error('official sport check requires trotting races');
    error.code = 'OFFICIAL_NON_TROT_DECLARATION';
    throw error;
  }
}

// Match all the game's race IDs to precisely one ATG calendar track race
// with verified trot sport. Unlisted, duplicate, inconsistent and unknown
// discipline races fail closed. No per-race API lookup is required.
export function classifyCalendarGameSport(calendar, game) {
  if (!Array.isArray(calendar?.tracks) || !Array.isArray(game?.races) || game.races.length === 0) {
    return { status: 'unverified', verifiedRaceIds: [] };
  }
  const occurrences = new Map();
  for (const track of calendar.tracks) {
    if (!Array.isArray(track?.races)) continue;
    for (const entry of track.races) {
      const id = typeof entry === 'string' ? entry : entry?.id;
      if (typeof id !== 'string' || !id) continue;
      // The ATG calendar track discipline is mandatory. A race-level
      // declaration can strengthen it, never replace an unknown track sport.
      const sport = sportText(track.sport) !== 'trot'
        ? (sportText(track.sport) === 'gallop' ? 'gallop' : 'unknown')
        : declaredRaceSport({
            sport: entry && typeof entry === 'object' ? entry.sport : null,
            track: { sport: track.sport }
          });
      const kinds = occurrences.get(id) || [];
      kinds.push(sport);
      occurrences.set(id, kinds);
    }
  }
  let gallop = false;
  let unknown = false;
  const seen = new Set();
  for (const raceId of game.races) {
    if (typeof raceId !== 'string' || !raceId || seen.has(raceId)) {
      unknown = true;
      continue;
    }
    seen.add(raceId);
    const matches = occurrences.get(raceId);
    if (!matches || matches.length !== 1) unknown = true;
    else if (matches[0] === 'gallop') gallop = true;
    else if (matches[0] !== 'trot') unknown = true;
  }
  return {
    status: gallop ? 'gallop' : unknown ? 'unverified' : 'trot',
    verifiedRaceIds: gallop || unknown ? [] : [...game.races]
  };
}

// A verified calendar provides sport evidence when ATG omits sport from
// nested game races. Any explicit gallop or contradiction always wins.
export function assertCapturedGameSport(payload, verifiedCalendarRaceIds = null) {
  if (!Array.isArray(payload?.races) || payload.races.length === 0) {
    throw new Error('official game sport is unverified');
  }
  const actual = payload.races.map(race => race?.id);
  if (actual.some(id => typeof id !== 'string' || !id) || new Set(actual).size !== actual.length) {
    throw new Error('official game sport race identity is unverified');
  }
  if (verifiedCalendarRaceIds !== null && (
    !Array.isArray(verifiedCalendarRaceIds) ||
    verifiedCalendarRaceIds.length !== actual.length ||
    actual.some((id, index) => id !== verifiedCalendarRaceIds[index])
  )) {
    throw new Error('official game races differ from verified calendar');
  }
  let missing = false;
  for (const race of payload.races) {
    rejectNonTrotOfficialRace(race);
    if (declaredRaceSport(race) !== 'trot') missing = true;
  }
  if (missing && verifiedCalendarRaceIds === null) {
    throw new Error('official game sport is unverified');
  }
}

// Validate archived captures again before any normalized entity writes.
// V75/V85/V86 legacy raw sources can omit sport (older verified imports).
// GS75 snapshots with missing nested sport require prior capture evidence.
export function assertNormalizationGameSport(payload, metadataJson) {
  if (!Array.isArray(payload?.races)) throw new Error('official game races are unverified');
  for (const race of payload.races) rejectNonTrotOfficialRace(race);
  if (!String(payload?.id || '').startsWith('GS75_')) return;
  if (payload.races.every(race => declaredRaceSport(race) === 'trot')) return;
  let metadata = null;
  try { metadata = JSON.parse(metadataJson || 'null'); } catch { /* unknown */ }
  const proof = metadata?.verifiedCalendarRaceIds;
  if (metadata?.sportCheck !== 'trot' || !Array.isArray(proof) ||
      proof.length !== payload.races.length ||
      payload.races.some((race,index) => race?.id !== proof[index])) {
    throw new Error('GS75 game sport is unverified');
  }
}

export function assertCapturedRaceSport(race, verifiedCalendarRaceId = null) {
  rejectNonTrotOfficialRace(race);
  if (declaredRaceSport(race) !== 'trot' && verifiedCalendarRaceId !== race?.id) {
    throw new Error('official race sport is unverified');
  }
}
