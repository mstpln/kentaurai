// Offsetless timestamps in current V75 game/race responses are Stockholm wall
// time. Keep this conversion separate from the immutable provider observations.
const STOCKHOLM_CLOCK = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

const DATE_FIELDS = ['year', 'month', 'day', 'hour', 'minute', 'second'];

function utcFromParts(parts, millisecond = 0) {
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, millisecond);
  return date.getTime();
}

function stockholmParts(value) {
  return Object.fromEntries(STOCKHOLM_CLOCK.formatToParts(new Date(value))
    .filter(part => DATE_FIELDS.includes(part.type)).map(part => [part.type, Number(part.value)]));
}

export function normalizeOfficialStockholmTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value.trim());
  if (!match) return null;
  const parts = Object.fromEntries(DATE_FIELDS.map((field, index) => [field, Number(match[index + 1] || 0)]));
  const millisecond = Number((match[7] || '').padEnd(3, '0'));
  if (parts.year < 1 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31
    || parts.hour > 23 || parts.minute > 59 || parts.second > 59) return null;
  const wallMs = utcFromParts(parts, millisecond);
  const wall = new Date(wallMs);
  if (wall.getUTCFullYear() !== parts.year || wall.getUTCMonth() + 1 !== parts.month || wall.getUTCDate() !== parts.day) return null;

  const zone = match[8];
  if (zone) {
    if (zone.toUpperCase() === 'Z') return wall.toISOString();
    const numericZone = zone.replace(':', '');
    const hours = Number(numericZone.slice(1, 3));
    const minutes = Number(numericZone.slice(3, 5));
    if (hours > 23 || minutes > 59) return null;
    const offset = (zone[0] === '+' ? 1 : -1) * (hours * 60 + minutes) * 60_000;
    return new Date(wallMs - offset).toISOString();
  }

  // Sample both sides of any Stockholm DST transition, then verify every
  // possible instant by round-trip. No match is a clock gap; two are ambiguous.
  const offsets = new Set([-86_400_000, 86_400_000].map(delta => {
    const sample = wallMs + delta;
    return utcFromParts(stockholmParts(sample)) - Math.floor(sample / 1000) * 1000;
  }));
  const candidates = [...offsets].map(offset => wallMs - offset).filter(candidate => {
    const actual = stockholmParts(candidate);
    return DATE_FIELDS.every(field => actual[field] === parts[field]);
  });
  return candidates.length === 1 ? new Date(candidates[0]).toISOString() : null;
}

export function officialScheduledStartAt(value, gameType) {
  if (gameType === 'V75') return normalizeOfficialStockholmTime(value);
  // Historical V85/V86 facts and their frozen analysis fingerprints retain
  // their existing timestamp representation.
  return typeof value === 'string' ? value.trim() || null : null;
}
