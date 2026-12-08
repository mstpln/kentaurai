import { assertStandardSystemMode, getGameTypeConfig, isSupportedGameDate } from '../game-types.js';

export function referenceGameConfig(round) {
  const gameType = typeof round.game_type === 'string' ? round.game_type.trim().toUpperCase() : null;
  const config = getGameTypeConfig(gameType);
  if (!config) throw new Error('round.game_type must be V75, V85 or V86');
  if (gameType === 'V75') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(round.date || '') || !isSupportedGameDate(gameType, round.date)) {
      throw new Error(`V75 reference rounds are supported from ${config.minRoundDate}`);
    }
    assertStandardSystemMode(round);
  }
  return { ...config, gameType, legLabel: config.legCount === 7 ? 'seven' : 'eight' };
}

export function validateReferenceV75Price(system, label, config) {
  if (config.gameType !== 'V75') return;
  assertStandardSystemMode(system);
  if (system.legs.filter(leg => leg.selected_horses.length === 1).length !== 3) {
    throw new Error(`${label} must contain exactly three singleton spike legs for V75`);
  }
  const cost = Number(system.cost_sek ?? system.budget_sek);
  const expectedCost = Number(system.rows) * config.linePriceSek;
  if (!Number.isFinite(cost) || cost <= 0 || Math.abs(cost - expectedCost) > 0.000001) {
    throw new Error(`${label} cost must equal rows × ${config.linePriceSek.toFixed(2)} SEK for full-stake V75`);
  }
  for (const field of ['line_price_sek', 'linePriceSek']) {
    if (system[field] != null && Number(system[field]) !== config.linePriceSek) {
      throw new Error(`${label}.${field} must be ${config.linePriceSek.toFixed(2)} for V75`);
    }
  }
}
