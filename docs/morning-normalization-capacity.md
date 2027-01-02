# Bounded morning normalization and freshness

The existing 05:15 and 05:45 **UTC** provider collection/recovery schedules remain. The local-only continuation runs every five minutes during UTC hours 06–10 (winter Stockholm 07:00–11:55, summer 08:00–12:55). It never calls ATG or X-Labs. It continues the existing source cursor and later promotes start-point and official horse/person snapshots from the exact morning captures using the existing replay-safe page functions. It does not rerun results, settlement, X-Labs or capture stages. Work stops when no eligible source remains; idle ticks perform only small indexed reads. Current-day games precede future and expired games; a started snapshot is completed before refreshing that game. The existing provider stages remain separately bounded and the primary/recovery schedules and six essential stages remain intact.

## Limits and failure behavior

- Four batches (at most 12 steps each) per Worker invocation. The two original morning slots can use up to eight batches even if usage analytics are unavailable; additional slots require the same morning's verified, normal account pressure. A delayed/unknown early reading is retried once, not every five minutes. Existing monthly pressure thresholds remain; a database at 9 GB also suppresses discretionary work.
- Routine daily cap 64 batches; up to 96 only if the day's capture receipts show unfinished normalization beyond known terminal source gaps. Each attempt is atomically counted before work starts. A unique chronological slot and a single DB lease prevent repeated scheduled work and concurrent operator live normalization. The 25-minute lease outlasts the scheduled invocation limit. V75 historical backfill and final settlement use their own separately owned sources.
- Normalization and extra promotion pages share a 5 million read / 250,000 write daily local budget. Each chunk reserves 250,000 reads / 10,000 writes before it starts (one chunk in-flight); measured D1 metadata replaces the reservation on success. A failed/interrupted chunk retains the reservation. An abnormal measured chunk pauses expansion; counts are not a Cloudflare invoice nor an absolute cap on a single SQL query before it returns. Small orchestration/receipt/lease overhead is separate. Promotion has its own cap of 384 pages/day, up to 8 per invocation, recorded cursors and at most three failed attempts per source/family. The local morning snapshot pages explicitly process up to 24 immutable facts each (rather than 8), while the shared default stays 8 and historical backfill retains its existing page size. Start-point pages, the measured D1 resource reservations, time checks, lease and provider limits remain unchanged. The local caps and time window deliberately take precedence over throughput targets.
- Provider boundaries used by the existing scheduled workflows share independent counters and leases for ATG (100 requests/day) and X-Labs (80/day). These are local safety ceilings, not contractual provider allowances. Redirects count. `429` pauses the relevant provider using `Retry-After` or a conservative default; `403` pauses it for 24 hours. An exhausted or unavailable guard fails closed. Authorized manual historical workflows keep their existing separate limits; these are not an account-wide provider quota. No extra collection requests are introduced.
- Freshness: the receipt ties a morning game to the actual captured source and UTC timestamp. The same source's normalized market, odds and equipment row counts must match the fields actually supplied before marking the source normalized. Source-missing fields stay unknown; the Spel market read does not revive an older percentage when the newest verified game lacks it (legacy sources without a game capture keep their existing fallback). The Settings health panel shows capture/progression counts, source gaps, absent market fields and today's older source pool timestamps. Completion of a promotion indicates the supplied source was processed, not that every statistic exists at the provider. No source fact or timestamp is invented.

## Snapshot continuation across UTC days

The primary snapshot stage processes at most one page of 24 facts from the
current capture under its existing time threshold. Its checkpoint and the
continuation share the same source ID, counts, cursor, lease and page budget.
A successful page alone does not establish source completion.

After normalization is idle and current normalized receipts have both
promotions, pressure-approved continuation slots use spare pages for the
previous three UTC capture days, oldest first. Match each receipt by game,
source and fetch time. A separate rolling 72-hour fallback covers normalized
game sources without a receipt. Active or failed V75 recovery jobs retain
ownership. No provider fetch, quota change or migration is required.
Charge work to the execution day and keep freshness on the capture day.
Outside those windows, a missing completion requires separate review and
explicit authorization for historical repair.

## Recovery and failure reporting

The recovery slot retains the preceding attempt's outcome, measured cost and
sanitized failure category counts in the private orchestrator checkpoint.
If the primary live capture records a failed calendar or game, the recovery
slot retries only those calendar dates or games within the original horizon.
Declared non-trot payloads contradicting verified calendar evidence are reported separately as sport_declaration_conflict. This is an unresolved source conflict, not successful capture; neither attempt imports the game. Every game retry requires fresh verified calendar discipline evidence; a
missing or contradictory target remains unresolved and is not fetched or
accepted as a successful retry. When an older or interrupted checkpoint has
no retry plan, the existing bounded recovery behavior is retained. The source
gap writer verifies exact persisted quality and metadata for nonstandard D1
change counts, including counts that include revision-fence trigger writes;
the trigger, source provenance and failure thresholds remain intact.

## Release verification

Do not deploy without explicit production approval. Apply migration 0078 through the standard reviewed production release. Monitor the next morning's actual captured and normalized rounds, source gaps, completed start-point/statistic promotions, cumulative costs, and provider error/rate-limit counts. A successful synthetic test or deployment does not guarantee real upstream data or that 96 batches fit the available time window. If the cloud usage check is unknown or a resource/time limit is reached, the status remains inspectable and pending work can resume safely on eligible later slots. No paid-plan upgrade or increased Cloudflare billing quota is required by this change.
