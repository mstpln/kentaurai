// Private checkpoint metadata, never provider payloads. A failed calendar
// needs the whole date; a failed game needs fresh calendar discipline proof
// and only that game. The original horizon still bounds a recovery attempt.
export function captureRetryPlan(failures) {
  const grouped = new Map();
  for (const { date, gameId } of failures) {
    if (!gameId) grouped.set(date, null);
    else if (grouped.get(date) !== null) {
      if (!grouped.has(date)) grouped.set(date, new Set());
      grouped.get(date).add(gameId);
    }
  }
  return [...grouped].map(([date, ids]) => ({ date, gameIds: ids === null ? null : [...ids] }));
}

export function captureRetryScope(dates, plan) {
  if (plan === undefined) return new Map(dates.map(date => [date, null]));
  // Missing (older or interrupted) checkpoint: callers pass undefined and
  // retain the original behavior. A present but corrupt plan must fail closed.
  if (!Array.isArray(plan) || !plan.length || plan.length > dates.length) {
    throw new Error('invalid morning capture retry plan');
  }
  const scope = new Map();
  for (const item of plan) {
    if (!item || !dates.includes(item.date) || scope.has(item.date)) {
      throw new Error('invalid morning capture retry date');
    }
    const ids = item.gameIds;
    if (ids !== null && (!Array.isArray(ids) || !ids.length
        || ids.some(id => typeof id !== 'string'
          || !['V75', 'V86', 'GS75'].some(type => id.startsWith(`${type}_${item.date}_`)))
        || new Set(ids).size !== ids.length)) {
      throw new Error('invalid morning capture retry games');
    }
    scope.set(item.date, ids === null ? null : new Set(ids));
  }
  return scope;
}

export function retryVerifiedGames(games, requested) {
  if (requested === null) return { games, unresolved: [] };
  const selected = games.filter(game => requested.has(game.id));
  const available = new Set(selected.map(game => game.id));
  return { games: selected, unresolved: [...requested].filter(id => !available.has(id)) };
}

export function morningFailureReason(error) {
  const message = error?.message;
  if (message === 'official source gap status was not persisted') return 'source_gap_status_not_persisted';
  // A contradictory declared discipline is a source conflict, not an
  // unverified identity or a transient technical failure. Still reject it.
  if (error?.code === 'OFFICIAL_NON_TROT_DECLARATION' || message === 'official sport check requires trotting races') return 'sport_declaration_conflict';
  if (message === 'official game sport is unverified'
      || message === 'official game sport race identity is unverified'
      || message === 'official game races differ from verified calendar'
      || message === 'official game races are unverified'
      || message === 'GS75 game sport is unverified') return 'sport_validation';
  if (error?.code === 'SOURCE_RATE_LIMITED') return 'provider_rate_limited';
  if (error?.code === 'SOURCE_ACCESS_DENIED') return 'provider_access_denied';
  if (error?.code === 'SOURCE_TIMEOUT') return 'provider_timeout';
  if (error?.code === 'SOURCE_NETWORK_ERROR') return 'provider_network';
  if (error?.code === 'SOURCE_UPSTREAM_ERROR') return 'provider_upstream';
  if (error?.code === 'SOURCE_HTTP_ERROR') return 'provider_http_error';
  if (error?.code === 'SOURCE_INVALID_RESPONSE') return 'provider_invalid_response';
  return 'unclassified';
}

export function morningFailureCounts(reasons) {
  const counts = {};
  for (const reason of reasons) counts[reason] = (counts[reason] || 0) + 1;
  return counts;
}

// Keep structured checkpoint details out of generic Error/console rendering.
export function morningStageError(message, details) {
  const error = new Error(message);
  Object.defineProperty(error, 'morningDetails', { value: details });
  return error;
}

export function morningPartWithPreviousAttempt(part, previous) {
  if (!previous) return part;
  // At most one recovery slot. Retain its predecessor's outcome and metering,
  // without repeating a capture result or retaining its retry identifiers.
  const { ok, skipped, reason, error, cost, safetyStop, failureCounts } = previous;
  return { ...part, previousAttempt: { ok, skipped, reason, error, cost, safetyStop, failureCounts } };
}
