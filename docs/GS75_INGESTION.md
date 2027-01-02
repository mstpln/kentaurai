# GS75: official trotting-only ingestion and usage safety

## Objective and product contract

GS75 has 7 legs, SEK 1.00 per ordinary row and payout tiers 7/6/5.
V75 has 7 legs (SEK 0.60); V86 has 8 legs (SEK 0.25); historical V85
has 8 legs (SEK 0.50). Exact three spike legs is still compulsory for
registered systems.

Require ATG calendar track sport `trot` for scheduled games. A race can
declare `trot` or `monté` (ridden trotting). Only the race-level value
is mapped for validation. Raw facts retain the original value. Never infer
discipline from a name, country or start method. Reject gallop, mixed
disciplines and unverified games, including conflicting track evidence.

Do not persist any gallop game, race, horse, jockey, trainer, start or
result in normalized D1. The existing once-per-day raw calendar R2
snapshot retains ATG's *unaltered calendar metadata* (including gallop
track listings) as provenance. No detailed gallop game/race snapshots.

## Current schedule and API request budget

1. Preserve the existing 05:15 UTC morning cron plus 05:45 recovery,
   without adding cron triggers, per-race sport calls or a Sunday poll.
   The calendar discovery horizon remains today + six days.
2. The same calendar response discovers V75, V86 and GS75. Resolve
   **every** listed game race ID against exactly one ATG calendar track.
   Require `track.sport='trot'` with no contradictory race sport. One
   gallop, missing, duplicate or unverified leg skips the entire game.
3. Only for approved games, make the existing single `/games/{id}`
   request. A gallop GS75 creates **zero detailed game requests**.
   The only additional HTTP traffic versus the previous version comes
   from genuinely approved GS75 game snapshots.
4. Before archiving game details in R2, reject any explicit non-trot
   race sport and verify exact race-ID equality with the calendar.
   Direct game/race capture cannot bypass the sport check. Preserve
   immutable source timestamps and raw ATG JSON for accepted snapshots.
5. Bounded automatic normalization remains at most 12 starters per
   chunk and four chunks per scheduled pass, with durable replayable
   cursors, idempotent records, staged D1 cost guards and retries.
   The GS75 identifier is one character longer than V75/V86, so
   the source-date selector and partial index use the correct offsets.
6. Existing post-race settlement obtains final official race results,
   the closing market and game payouts. It uses stored validated race
   IDs as cached sport evidence; no new calendar lookup. Existing
   provider retry/backoff, leases and safety stops remain in force.
7. Historical V75 recovery reuses its archived calendar to validate each game\'s complete list of seven race IDs and supply missing nested sport evidence. Missing or contradictory sport stops the recovery without falsely declaring coverage complete. No additional HTTP requests are needed.\n8. The historical Swedish-trot-only backfill stays filtered by
   `countryCode=SE` and `sport=trot`, and its membership metadata
   can mention GS75. No automatic multi-year GS75 backfill is added.

## D1, UI, and other correctness boundaries

- Migration 0077 extends leaf-table CHECK constraints for GS75 saved
  manual systems, game final payouts and external-stat contexts while
  copying historic rows unchanged; recreates the pending-game index
  using the GS75 date offset.
- Normalize seven official legs, entrants, horse/driver/trainer identities,
  market snapshots, odds, equipment, history and official results through
  the existing game pipeline. Missing source facts remain null.
- App `/app/api/games/upcoming` and per-round detail already include
  GS75 in the green UI from PR #392. No synthetic fixtures are shipped
  as production racing facts.
- Daily X-Labs eligibility/horse matching and bounded continuation include verified GS75 alongside V75/V86 while unknown calendar sport waits instead of marking a day empty; no gallop telemetry is requested.
- The automatic pending-game selector explicitly uses the three-product date-aware D1 partial index. GS75 final race results require the same verified official result provenance as new V75, not an unverified reference result. Historical X-Labs scheduling remains unchanged.
- External-analysis and evidence workflows receive GS75 with strict
  seven-leg and three-singleton-spike arithmetic. Registered systems,
  final payouts, and history use the existing persistence semantics.
- Do **not** automatically reclassify GS75 as V75/STL higher-prize
  race-scope evidence; that would distort performance/class statistics.

## Verification and release

- Synthetic proofs: domestic and international trot, monté, all-gallop,
  one-gallop mixed game, missing/duplicate/conflicting IDs, wrong
  nested sport, early rejection before detailed raw capture.
- Accepted GS75: one calendar + one game request, 7 mapped legs,
  canonical starter identities, market facts, API/UI round visibility,
  saved manual system, GS75 external stat context and 7/6/5 payouts.
- Migration regression: existing V75/V85/V86 history and foreign keys
  remain unchanged while new GS75 writes succeed.
- Production release requires an independently reviewed PR and one
  successful complete CI QA run at the final commit, plus schema
  migration/Worker checks. No production mutation is authorized by PR.
- First live activation must inspect ATG's real private calendar+game
  structure without committing any paid/private payloads. Validate
  the mapped sport and all race identities before treating live
  GS75 coverage as complete.
- Monitor scheduled skips, normalized-source progress, Cloudflare D1
  reads/writes and ATG errors. The exact provider/API account usage
  ceiling is unknown until observed with existing cost controls,
  so this change does not claim zero cost or infinite throughput.
