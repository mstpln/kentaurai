// Product rules are separate from system-selection policies and stored history.
// V75 round imports in this release cover the relaunched product only.
export const V75_RELAUNCH_DATE = '2026-11-28';

export const GAME_TYPE_CONFIG = Object.freeze({
  V75: Object.freeze({ legCount: 7, linePriceSek: 0.60, payoutTiers: Object.freeze([7, 6, 5]), active: true, minRoundDate: V75_RELAUNCH_DATE }),
  V85: Object.freeze({ legCount: 8, linePriceSek: 0.50, payoutTiers: Object.freeze([8, 7, 6, 5]), active: false, minRoundDate: null }),
  V86: Object.freeze({ legCount: 8, linePriceSek: 0.25, payoutTiers: Object.freeze([8, 7, 6]), active: true, minRoundDate: null }),
  GS75: Object.freeze({ legCount: 7, linePriceSek: 1.00, payoutTiers: Object.freeze([7, 6, 5]), active: true, minRoundDate: null })
});

export const SUPPORTED_GAME_TYPES = Object.freeze(Object.keys(GAME_TYPE_CONFIG));
export const ACTIVE_GAME_TYPES = Object.freeze(SUPPORTED_GAME_TYPES.filter(type => GAME_TYPE_CONFIG[type].active));

export function normalizeGameType(value) {
  const type = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return Object.hasOwn(GAME_TYPE_CONFIG, type) ? type : null;
}

export function getGameTypeConfig(type) {
  return GAME_TYPE_CONFIG[normalizeGameType(type)] || null;
}

export function getGameLegCount(type) {
  return getGameTypeConfig(type)?.legCount ?? null;
}

// Callers supply a fixed column name from source code, never request text.
export function gameLegCountSql(typeExpression = 'gr.game_type') {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)?$/.test(typeExpression)) {
    throw new Error('game type SQL expression must be a column identifier');
  }
  return `CASE ${typeExpression} ${SUPPORTED_GAME_TYPES.map(type => `WHEN '${type}' THEN ${GAME_TYPE_CONFIG[type].legCount}`).join(' ')} END`;
}

export function isSupportedGameType(type) {
  return normalizeGameType(type) !== null;
}

export function isActiveGameType(type) {
  return getGameTypeConfig(type)?.active === true;
}

export function isSupportedGameDate(type, date) {
  const config = getGameTypeConfig(type);
  if (!config) return false;
  if (!config.minRoundDate) return true;
  const value = typeof date === 'string' ? date.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < config.minRoundDate) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Unsupported ticket options must not be silently priced or settled as full stake.
export function assertStandardSystemMode(value) {
  for (const key of ['betMode', 'bet_mode']) {
    if (value[key] != null && value[key] !== 'standard') throw new Error('unsupported_system_bet_mode');
  }
  for (const key of ['stakeFraction', 'stake_fraction', 'stakeFactor', 'stake_factor', 'stakeMultiplier', 'stake_multiplier']) {
    if (value[key] != null && Number(value[key]) !== 1) throw new Error('unsupported_system_stake_fraction');
  }
  for (const key of ['boost', 'boostSelected', 'v7', 'onlySeven', 'reducedStake', 'reduced_stake']) {
    if (value[key] != null && value[key] !== false) throw new Error('unsupported_system_addon');
  }
}
