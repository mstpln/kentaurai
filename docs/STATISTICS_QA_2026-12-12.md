# Statistics QA audit — 2026-12-12

Baseline: production main `b1a6e605821a413b94e0bfe338e6655df6ec9035`, release 49028246310.

## Scope and evidence
Read and compared shared metric code, horse/driver/trainer/trend ranking SQL, game winner statistics, track analytics, calendar-year statistics, entity-detail breakdowns, statistics UIs, responsive CSS, and relevant synthetic tests. The baseline CI passed 1,721/1,721 tests. The release verified health, auth gates and schema. Its six-width Chromium job exercises *horse cards*, not every live statistics view.

This is a repository and synthetic-test audit. The authenticated live browser context and private production D1 were unavailable for direct independent measurement. Do not equate the green release with a real-device statistical UI or live query-latency audit.

## Confirmed defects (fixed in this branch)
1. **Pace formatting**: the detail statistics formatter rounded the seconds component *after* fixing minutes. A measurement of 59.95 seconds rendered `0.60,0 min/km` rather than `1.00,0 min/km`. Invalid/nonpositive pace inputs also lacked an explicit guard. Corrected by rounding total tenths first, then carrying into minutes. A VM-executed regression test covers 59.94, 59.95, 59.96, 60, 60.05, 119.96 and invalid inputs.
2. **Absent handicap measurements**: `verifiedHandicapBucket` converted null numeric facts through `Number(null) === 0`; an all-null triple could be accepted as verified zero handicap. Corrected with null/undefined/empty guards, and regression tests preserving valid zero handicap.

3. **All-period horse as-of leakage**: horse rankings did not cap `period='all'` at the requested `asOfDate`, unlike driver and trainer rankings. A historic snapshot could therefore count races after the selected date. Added the missing upper bound and a synthetic two-race integration test verifying the winning percentage before and after the date.

## Significant unresolved data-consistency concern
**Result status consistency across statistics modules (high priority):** many core horse, driver, trainer, trend and entity-breakdown queries perform an unrestricted inner join on `race_results` and calculate percentages/earnings from whichever result rows are present. In contrast, the calendar statistics module sometimes explicitly uses `rr.result_status IN ('official','final')`, while Bananalys requires `official` and track lane statistics use `official`. No test in the standard horse/driver/trainer/trend suites deliberately inserts provisional results. Thus the current source permits different results for the same apparent filter depending on surface when non-official result rows exist. This is a demonstrated contract inconsistency, not proof that such rows currently exist in production. Fix all related statistic families in a dedicated, measured change using one explicit eligible-result contract and source provenance; test provisional, missing and post-cutoff facts. Avoid mass string replacement of unrelated SQL.

## Other validation gaps
- **Live browser freeze:** track requests have abortable 15-second limits and stale-response guards; this does not prove that the private D1 query plans are bounded on historical production volume. Add safe read-only elapsed-time/rows-read sampling for all four track tabs.
- **Visual QA:** this branch adds synthetic Chromium checks for Bananalys/Spårstatistik tables, entity-detail statistics and horse/driver/trainer ranking layouts at 320, 360, 375, 390, 768 and 1280 px. This exercises the actual app CSS, but is not an authenticated end-to-end screenshot comparison. Empty/error-state visual assertions and a read-only authenticated live browser check remain necessary.
- **Operational correctness:** synthetic fixtures verify many formulas, but no production-safe aggregate comparison was made for a representative official round, its starters/winners, sample coverage, filters and display values.
- **User-facing errors:** failures in some entity detail flows embed error messages in notices; confirm sanitization and clear retry behavior rather than raw server text.

## Verified controls in reviewed code
- Track analysis maintains null/unknown for unsupported measurements, source-aware positions and scenario-coverage denominators; filters separate autostart and voltstart.
- Core metrics distinguish total starter counts, results, verified gallop observations and prize observations.
- Form and market modules have targeted as-of and pre-stop tests.
- Statistics UIs progressively request expensive extended ranking parts; existing tests assert request consolidation and cancellation.
- No production data was modified by this QA branch, and no secret/private payloads are added.

## Release gate
The two confirmed bounded fixes may be reviewed as a separate PR. They are **not deployed**. The official-status inconsistency and live visual/performance verification remain open; do not claim 100% accuracy or live freeze resolution until those gates pass.
