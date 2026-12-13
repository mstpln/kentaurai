# Eligible racing results for historical statistics — 2026-12-13

Issue #379, phase 1: harmonize horse, driver and trainer rankings, Trend, filtered entity breakdowns and trainer home-track statistics.

* Only a stored result whose `race_results.result_status = 'official'` may contribute to retrospective result-backed statistical wins, top-three finishes, prize totals, and start denominators in these views. `final` is an unverified status label, not a synonym for `official`. Exclude `provisional`, `reference`, `pending`, `scratched`, null and unknown statuses from these outcome aggregations.
* Exclude entries with `race_entries.scratched = 1` from starts even when an incorrectly populated result exists. Preserve integer placing=1 for dead heats. A prize of 0 is known zero; null prize is unknown.
* Preserve date-window and historical as-of race-date rules. Do not mix post-race facts into pre-race as-of-instant analysis; that requires separate source-availability checks.
* This join-level rule does **not** prove legacy source-record authenticity; the official importer retains source/provenance checks. Do not infer verification solely from a legacy status string.
* X-Labs segment measurement rankings are separate independently verified observations and are deliberately not gated by official race results.
* Track, calendar and game/system statistics remain for a second contract-specific pass. In particular, some track views count declared starts separately from confirmed results and some game settlement views have additional provenance requirements. Do not bulk-replace their joins.
* Tests and production checks must distinguish synthetic contract consistency from read-only production data provenance. SQL indexed result lookups stay in place; no database migration or production write is involved.

## 2026-12-13 calendar-year follow-up

Calendar-year horse/driver/trainer summaries and form targets now use `race_results.result_status = 'official'` consistently with the historical leaderboard contract. This includes specialty result aggregates (market, rest, tactical trip results) while keeping independent X-Labs evidence separately sourced. Historical pre-race `asOfInstant` form calculations continue to require result-source availability by the requested instant; they do not accept `final` as a substitute for `official`. No provider writes, schema changes or private examples are involved.

Game settlement and historical payout statistics are outside this change because they require a separate final-round result provenance review. Production source authenticity remains a separate verification step.

## 2026-12-13 game statistics and post-race reviews

Retrospective game statistics now apply the same `race_results.result_status = 'official'` requirement to round-complete eligibility, winner groups, selected spike hits, payout-performance hit counts, and per-round winner contexts. Nonofficial `final`, `reference` and `pending` rows cannot imply a statistically settled leg. F2 and deterministic post-race reviews likewise require official winners before recording review outcomes or candidate learning. Existing review rows and archived results are not changed.

**Deliberate compatibility boundary:** the post-race settlement capture/recovery pipeline has separate final-game source checks and an established legacy V85/V86 behavior for historical records. This changes neither that separate pipeline nor existing published payouts; source-level settlement reconciliation must be reviewed independently before modifying its semantics. The upcoming horse-card legacy history path also has its own time-availability rule and should not be bulk-rewritten. This status rule cannot by itself prove a legacy source record's authenticity.
