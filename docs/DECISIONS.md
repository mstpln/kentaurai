## GS75 discipline guard and bounded live import (2026-12-13)

1. V75, V86 and GS75 may contain trotting or monté, never gallop.
   Classify every calendar game leg by its unique race ID and ATG
   `tracks[].sport === 'trot'`; unknown, conflicting or any gallop skips the
   entire game, with no attempt to fetch its detail game or create entities.
2. Direct race/game captures reject declared non-trot before archiving R2
   details; when nested game/race sport is absent they require exact prior
   calendar or normalized-round evidence. Historic already captured V75/V85/V86
   sources remain compatible but still reject any declared non-trot sport.
3. Reuse existing morning collection and normalization budget guards and
   post-race settlement. No new cron, extra sport-check HTTP request, or
   unbounded backfill. Calendar raw snapshot is preserved exactly for provenance;
   its lightweight gallop metadata is not normalized into racing entities.
4. Extend GS75 storage contexts but do not infer GS75 is a higher-prize
   V75/V86 race for class-scoped statistics without separate evidence.
5. Release only after reviewed CI, migration continuity and live real-payload
   verification; no automatic production backfill in a PR.

## Horse-card median prizes, record provenance and fact-row divider (2026-12-13)

1. Display **Förstapris median** and **Intjänat median**, not means.
   Both use the median of individually recorded nonnegative official/final
   pre-cutoff race amounts: the race's first prize and the horse's own actual
   `race_results.prize_sek`, respectively. Keep the two separate
   verified-observation coverage counts (known of verified lifetime starts,
   or known races if the lifetime denominator is unavailable). Never
   re-label lifetime career money / starts as a median.
2. Missing per-race prize amounts are unknown, not zero; verified zero
   payouts are included. Empty samples remain null. Never fabricate results
   from cumulative snapshots, raw unverified units or future data.
3. Attach record placings, tracks and the race's year only when the record time is tied to
   the actual finalized, as-of, compatible historical race entry. Standalone
   official record snapshots can establish a time but cannot establish
   that race's placement or track. Only a source-backed official unplaced
   result (place = 0) appears as 0, including in the record attribution;
   null/missing, scratched and disqualified must not turn into zero.
   1 = green, 2/3 = neutral, 0 and 4+ = red; color the placing only.
   Already-normalized historical nulls require separate source-backed
   verification before any private repair; do not infer zero from null.
4. Reuse the exact existing `p1-horse-separator` after the horse identity
   header (start number, name, age, trainer) while retaining the same
   separator before Formpoäng and the pace/record row, including on mobile.
5. The read-only independent QA verifies both distributions from official
   historical rows; identity, provenance, nulls and no-production-mutation
   rules remain intact. This is a presentation/calculation change, not a
   historical data rewrite.

## V75 snapshot write verification and checkpoints (2026-12-08)

1. D1 write metadata can include revision-trigger writes. Preserve the
   one-change fast path; every other outcome must verify the exact stored
   snapshot or observation, including its scope, facts and provenance.
   A larger reported count alone is neither a failure nor proof of success.
   Do not weaken the revision triggers or SQL `changes()` lease fences.
2. Recovery snapshot pages follow the complete immutable payload order and
   contain at most eight facts. Resolve entity mappings only for that page.
   Save cursor, counts and phase in one lease-protected checkpoint after
   all page facts are verified. An interrupted page must be safe to replay.
3. A source becomes complete only after the final representation-count
   proof. Incomplete pages do not receive a fabricated failure marker.
   Existing complete-source readers keep their journal gate; scheduled
   promotion excludes sources referenced by running or failed V75 jobs.
4. Migration 0075 preserves old recovery phases, source references,
   normalization progress and raw facts. A paused snapshot phase begins
   its new cursor at zero and verifies any prior partial writes.
5. Print the same closed aggregate coverage report in the Actions log and
   summary. Report an unfinished pause as a failed recovery step, preserving
   cleanup on every exit. Successful continuation is progress, and only
   complete verified official coverage permits a completion claim.

## V75 recovery pause diagnostics (2026-12-08)

1. A waiting checkpoint is unfinished work, even when GitHub reports a
   successful workflow. Inspect its saved evidence before retrying an
   unexplained snapshot error; preserve the existing integrity checks.
2. Read-only diagnosis is bound to the exact recovery date range and its
   current snapshot source. Use fixed, parameterized SELECT statements and
   bounded requests, response sizes and D1 read costs. Do not scan unrelated
   history or accept caller-supplied SQL.
3. Classify private errors inside D1. Only a closed set of error categories,
   known status values and counters may leave the database. Raw error text,
   private identifiers, racing facts and credentials must never reach the
   public log or summary. An unrecognized error remains unknown.
4. Diagnosis uses existing Cloudflare Actions access without creating or
   changing Worker credentials. Require the healthy latest successful
   release, not equality between the diagnostic commit and deployed code.
   An inactive upload is not promoted or deployed for a read-only check.
5. Diagnostic success does not resume a job or prove complete recovered
   coverage. A parser reproduction or estimated request count is evidence
   for investigation, not proof of the production failure's cause.

## V75 manual recovery operations (2026-12-08)

1. Provide the established manually dispatched GitHub workflow. Reuse
   configured Cloudflare Actions access; never retrieve or replace the
   permanent admin credential to make recovery run.
2. Temporary recovery authorization is limited to five V75 route/method
   pairs, exact dates, deployed SHA and a short fixed expiry. Existing
   admin authorization and usage controls remain unchanged.
3. Secret mutation can activate a Worker version. Check live release identity,
   single-version 100% deployment and active/latest equality before each
   guarded ordinary secret PUT. No version promotion, rollback or Worker
   creation is an acceptable fallback. Revoke with an inert empty capability
   and verify the old token is rejected; enforce expiry independently.
4. Persist original coverage before the first normalization of each round.
   Count actual canonical races separately from V75 links, and deduplicate
   shared identities. Processed rounds and reused sources are not new-row
   counts. Net gains may include concurrent normal collection.
5. Output aggregate counts only. Uninventoried dates, old jobs lacking a
   baseline, absent telemetry and unrecorded pre-race evidence remain
   explicitly incomplete or unknown.
6. V75 completion requires normalized official provenance for every active
   result and non-scratched winner, matched to the exact race or round.
   Reopen stale settlement work when reference/unverified results remain.
   Preserve historical V85/V86 settlement contracts.

## V75 relaunch and active tracking (2026-12-08)

1. Centralize product rules: active V75 is seven legs at 0.60 SEK from
   2026-11-28; active V86 is eight at 0.25 SEK; historical V85 remains eight
   at 0.50 SEK. Do not reprice saved systems or rewrite old artifacts.
2. Discover active games from calendars, including non-Saturday and foreign
   rounds. Validate leg counts by product, not by race number or a global
   eight-leg assumption. Older V75 round contracts are outside this build.
3. Keep normal full-stake mathematical systems explicit. V7, reduced stake
   and Boost need separately verified contracts and cannot be silently
   treated as standard systems. External-AI registrations keep three spikes;
   this migration preserves the separate manual builder's existing policy.
4. Recover missed rounds through explicit admin operations with stable IDs,
   exclusive leases, entry checkpoints, raw provenance and per-round receipts.
   Final settlement needs all active entry results, one winner per leg,
   closing distributions and all payout tiers. Reuse verified sources;
   refresh incomplete calendar/final-game responses when they become ready.
5. A final tier explicitly marked jackpot contributes zero calculated
   current-round payment when its amount is absent; the raw absent amount
   remains null. An absent amount alone is never evidence of zero payout.
6. Interpret V75 offsetless provider times in Europe/Stockholm and persist
   canonical UTC. Unknown/ambiguous first-leg times must fail closed for
   pre-race use, and later legs cannot supply that missing deadline. Retain
   exact raw observations and legacy V85/V86 fingerprint semantics.
7. Retain actual capture timestamps for recovered data. Later-known facts
   must not enter blind historical analysis, and unrecorded pre-race market
   history cannot be manufactured. Report X-Labs absence separately.
8. Complete recent active-round settlement even without a saved system and
   allow started daily X-Labs work to finish within the same bounded daily
   budget. This does not enable unrestricted historical expansion.
9. A tested feature branch is not production activation. Require reviewed
   CI, exact-head review and approval to merge/deploy, followed by separately
   authorized recovery and inspection of actual private coverage.

## Stale historical inventory rollover (2026-10-12)

The private inventory is pinned to the deployed SHA and official-source
revision epoch. A new **inventory** may atomically archive an older
incompatible active run as `paused`, preserving its receipts and counters,
then start a fresh run only when the old deployment SHA or epoch is stale.
A still-current active run remains an exclusive lock. The GitHub runner may request replacement for an obsolete inventory whose
old status returns 409; a paused run requires a fresh manual inventory start.
Neither backup nor restoration retries a 409. An automatic continuation carries its old run ID into the new start request; the Worker must prove that exact run was active and stale, so a paused run or unrelated 409 can never silently create another inventory. The continuation window may extend to 11 minutes/360 steps;
the existing source proof, database and R2 cumulative cost ceilings,
separate approval, and no-cleanup-delete boundary remain unchanged.

## Temporary recovery credential propagation — 2026-10-11

1. A successful `/v1/storage-cleanup/auth-check` call cannot alone establish
   that a newly installed Cloudflare Worker secret has reached the private
   historical `/restoration/run/status` route. Explicitly check the latter
   twice before starting an inventory.
2. Distinguish transient HTTP 401 authorization rejection from ambiguous
   transport, timeout, 409 or other failures. Only a strict pre-dispatch
   401 may be retried with the same credential and identical request, for a
   bounded number of attempts. Never fall back to persistent ADMIN_TOKEN,
   bypass the Worker authorization guard or emit request/response contents.
3. The observed 401 in Actions run `38166317380` was safely blocked before
   recovery operations. Do not assert a proven Cloudflare propagation cause
   without evidence from a subsequent successful route-level preflight.
4. Inventory, private backup and historical fact restoration remain
   independently approved, fail-closed operations. A release or auth fix
   alone never starts an operation or authorizes data changes.

## Single-build historical provenance recovery — 2026-10-11

1. The confirmed September 27 cleanup bug destroyed some historical
   *source representations*, not necessarily unique factual values.
   Restoration must be append-only, source-owned and supported by both
   independently SHA-256-verified private R2 originals and their corresponding
   older direct D1 snapshot, not by today's mapping alone.
2. Use a durable, source-scoped private D1 recovery journal rather than
   repeatedly reusing the failed old integrity audit's revision proof.
   The recovery epoch fences snapshots, source records, observations and
   identity mappings; concurrent changes pause the run. Every insert and
   journal checkpoint must be transactional and idempotent.
3. Inventory is completely separate from execution. Inventory may store
   private run progress but must never modify racing facts.
4. Before any restore, stream the entire Cloudflare D1 export **within
   Cloudflare** to private R2 and verify its bookmark/object receipt.
   Never send the SQL payload to GitHub Actions, logs, or user-visible output.
   Never use D1 point-in-time restore against the live database.
5. Actual writes require manual execute mode with explicit typed confirmation
   plus short-lived Cloudflare capability secrets installed only after
   backup. Cleanup execution remains disabled.
6. If exact source/provenance proof is insufficient, quarantine. Completion
   requires a new independent four-family count audit; report remaining
   count anomalies separately, never declare them repaired.
7. PR merges and production deployment remain explicitly user-gated.

## Historical source-provenance recovery: source-owned insert only — 2026-10-11

- The 2026-09-27 destructive cleanup executor could delete a source's
  redundant direct snapshot without creating its own
  \`official_snapshot_observations\` link. Two completed production runs
  removed 18,717 snapshots. The historical logic has since been fixed,
  and destructive cleanup routes stay disabled.
- Preserve every original source's factual \`as_of\` evidence, not just the
  latest equal-value snapshot. Never infer historical identity/time
  correctness solely from today's external-ID mapping.
- Where both current and older original R2 payloads are hash-verified,
  match the source-native identity, exact family/scope/ordinal and factual
  columns, and verify the older D1 source snapshot. For independently
  authorized recovery, reconstruct a **source-owned direct snapshot**,
  not an assumed unchanged-observation link: it is correct even if an
  intervening historical change-point is not yet fully reconstructed.
- A repair is append-only to missing D1 snapshot facts, idempotent and
  source-bounded. Never run legacy DELETE/UPDATE cleanup or Cloudflare D1
  point-in-time restoration against live production: either can lose
  later legitimate data.
- The build exposes aggregate-only preview and a **separately gated
  private restoration/apply-step route**. Its use requires a completed
  inventory, fully private verified Cloudflare backup, ephemeral capability,
  manual user approval, revision-aware journal, quarantine and a new
  independent post-repair audit. Merge/deploy alone never executes it.
- Four verified sampled source/family comparisons total 25 missing
  representations with 25 older matching hash-verified originals. This
  evidence does not prove the complete 43,613 logical shortfall has the
  same cause or is all automatically recoverable.

## Disable destructive cleanup HTTP routes — 2026-10-11

The public GitHub cleanup workflow being dry-run-only does not prevent direct
authenticated calls to the Worker. Until a separately protected, reviewed
execution mechanism and explicit approval exist, authenticated HTTP requests
must receive 403 on storage-cleanup session start/audit/checkpoint and
snapshot/raw execute. This applies to both permanent admin and temporary
cleanup-only credentials. Only read-only audit, status and planning remain
available. Do not silently re-enable execution with a mode flag or text phrase.

## Safe one-click audit continuation — 2026-10-10
1. Manual `dry-run` is the only start of a new automatic audit chain. Every continuation is a separately cost-bounded, serialized GitHub Actions `workflow_dispatch` run using the repository-scoped `GITHUB_TOKEN` with `actions:write`. No cron or permanent cleanup scheduler is introduced.
2. The continuation dispatcher sends only `mode=dry-run`, a fixed read-only marker, an existing source-bound audit identifier and a bounded dry-run batch size. An execute session is always empty. The worker rechecks source SHA and dataset revision at every start.
3. Automatic dispatch is denied when there was no accepted progress, a per-operation/cumulative safety stop, invalid metadata, a missing proof ID, expired evidence or the existing 48-run limit. Once failed, require a human decision; do not automatically start a new proof on a changed source or dataset.
4. D1 budgets stay at 250,000 reads / 25,000 writes / 45 seconds per operation, and 1,000,000 reads / 100,000 writes per workflow continuation. The last accepted cursor/receipt is persisted before a new run. Temporary auth deletion and production health verification precede dispatch.
5. "Auto-continuation queued" is not audit completion. Full integrity proof and first-stage cleanup planning must complete before any separate destructive authorization. Physical R2 deletion remains disabled.

# Product and architecture decisions

## Architecture
- GitHub: public code, migrations, tests and version history.
- Cloudflare Worker: private API, import orchestration, interface delivery and scheduled jobs.
- Cloudflare D1: normalized/queryable data.
- Cloudflare R2: raw snapshots and larger source objects.
- A private read-only KentaurAI interface sits on top of the Worker/D1 data layer.
- AI provider is replaceable; OpenAI and Claude are both valid analysis layers.
- Raw verified facts, deterministic calculated features and AI judgments remain separate layers.
- Unknown factual data is null/unknown; it is never invented for presentation convenience.

## External AI analysis exchange
1. KentaurAI is the factual database, deterministic calculation and persistence layer. The normal product does not run a separate autonomous AI model inside the Worker.
2. Step 1 exports a deterministic market-blind pack for one selected round. Editorial/interview material is excluded from that pack.
3. Step 2 exports verified current market data for the same round. It is market analysis only: market data may expose disagreements or information gaps but never rewrites Step 1 probabilities/ranking/ABCD and no system is built yet.
4. Step 3 exports relevant previously stored external horse statistics and horse/trainer interview context. The user can manually add current private PDFs/screenshots in the same AI conversation. New sports facts/statistical evidence may justify an explicitly explained day adjustment; market disagreement alone may not.
5. Step 4 is system construction through user/AI dialogue. Exactly three singleton spike legs remain mandatory and KentaurAI owns row/cost arithmetic.
6. External statistics/interviews are registered separately in Step 5 through a round-scoped import-context -> AI structured JSON -> private import flow. Registration can happen after betting or after the round without changing when the analysis information originally became available.
7. External horse statistics are append-only timestamped observations, not mutable profile values. Current track/balance/wagon contexts are bound to canonical/current KentaurAI identities where available. Unknown context remains unknown rather than guessed.
8. External statistics from this workflow attach only to horses. Interview records attach to the horse and trainer/stable context with the actual speaker and role. Drivers are outside this workflow.
9. Private PDFs/images are not direct database imports. Full paid article bodies are not persisted; structured evidence/signals and sufficiently complete summaries are retained privately with provenance.
10. Step 6 is system registration. The registration file carries the latest sports assessment used by the final system; if Step 3 made no sports adjustment, this equals Step 1. Step 2 market data alone may not change those probabilities.
11. System registration remains bound to reproducible Step 1 pack/facts and Step 2 market fingerprints. External blindness is recorded as `declared_unsealed`, not server-proven.
12. KentaurAI validates canonical round/race/entry identities and recomputes spike count, row count and cost. AI-supplied arithmetic is not authoritative.
13. Registrations at or after the authoritative deadline are preserved as post-race recovery/manual-review evidence and cannot become automatic learning evidence.
14. Missing market percentages remain null. Exact retries are idempotent; changed content requires a new submission identity.
15. Historical v1/v2 and sealed-v3 artifacts remain readable for compatibility, but their mutation routes stay disabled in the default workflow.
16. F1 replay/calibration and F2 post-race diagnostics remain evidence layers; no model/rule change follows one race or round.


## Interface direction
1. Horse, trainer and driver remain primary detail entities, with V85/V86 system/performance history available in a dedicated Spel area.
2. Bottom navigation is fixed as **Trend -> Statistik -> Analys -> Spel**. Statistik owns the four-way top selector **Tränare -> Hästar -> Kuskar -> Bana**, shown above the workspace page heading and only on those four list/workspace views.
3. Trend is the start workspace and uses category switching for Tränare / Hästar / Kuskar plus rolling periods 2 weeks / 4 weeks / 3 months / 6 months / 1 year.
4. Trend uses the verified actual starts currently present in D1; an incomplete historical backfill does not create guessed values or a special UI warning. Ranking is deterministic by win rate -> wins -> starts -> stable entity ID and is capped at ten rows.
5. Trend and individual entity statistics share the same core definitions and denominator rules. Scratched entries are not starts; win rate uses actual starts, top-three rate uses result starts, gallop rate uses only starts with verified gallop status, and missing prize data stays distinguishable from zero.
6. Trend race level reuses the canonical **All data / Högre prissumma / Vardagstrav** logic. Track, race type, breed type and start method are secondary AND-combined filters behind the horizontal-sliders control.
7. Trend rows use the approved Version 3 hierarchy: win percentage at left, name plus starts/wins/losses in the main area, and equal Top 3%, Gallop% and Prispengar pills beneath. The whole row navigates to the canonical entity detail page.
8. A global search bar searches all three primary entity types.
9. Spel contains exactly three primary tabs: **Kommande / Historik / Översikt**. V85/V86 are filters inside Kommande and Historik; saved rounds can open detailed round pages.
10. Entity and round pages should use tabs, collapsible start cards and natural data groups instead of long unstructured field lists.
11. Entity detail views expose all relevant data families already stored/measured by the current schema, while internal IDs/provenance remain backend concerns rather than normal UI content.
12. Factual race/start/result/market/equipment/X-Labs/position/condition data is presented separately from calculated features, AI analyses and editorial signals.
13. Multiple timestamped observations remain available as histories rather than silently collapsing all data to one current value; a latest value may be highlighted for convenience.
14. Entity start history is paginated and must support the complete stored history rather than being permanently capped to a latest-N window. Enrichment of betting, odds, equipment, X-Labs, positions, features, AI and editorial data is done only for the current history page to keep D1 reads bounded.
15. Trainer/driver linked-horse lists are paginated independently from start history so older horse relationships remain discoverable after multi-year backfill.
16. The interface is private. Racing facts, analyses and historical records remain read-only through normal UI surfaces; narrowly scoped operational settings may mutate explicit runtime controls such as pausing/resuming scheduled automation.
17. Browser access uses a separate `APP_PASSWORD` secret and secure HttpOnly session cookie. `ADMIN_TOKEN` remains reserved for operational APIs and is never exposed to the interface.
18. There is no visible logout control; the private session expires normally.
19. Visual direction is minimal and strongly structured, using black/grey/brown/beige as the base with restrained warm accent color and clear card/divider/tab separation.
20. The approved Sagittarius KentaurAI brand stays separate from entity navigation symbolism.
21. Bottom-navigation symbols are Trend = the existing approved Trend chart-line, Statistik = Phosphor Table, Analys = Phosphor Asterisk (Regular), and Spel = Phosphor Currency Circle Dollar. Entity profile tiles use initials rather than category symbols.
22. Trend keeps the approved chart-line symbol and its current workspace content. Analys owns the external-AI workflow and does not move back into Settings. Settings is reserved for operational/data administration and uses the Drift / Data structure.
23. Settings uses two top-level tabs: **Drift** and **Data**. Drift is the operational control surface for automatic-workflow pause/resume, verified Cloudflare usage, job/source status and recent activity. Data owns stored-data counts and coverage reporting. The automation switch is persisted server-side and must gate the entire scheduled chain before work, re-check between morning parts and gate scheduled wrapper side-jobs; a missing control fails closed. Cloudflare, not an app-local counter, is source of truth for billing-period usage. Usage credentials are dedicated read-only runtime secrets and never exposed client-side.
24. KentaurAI is packaged as an installable PWA scoped to `/app/` with standalone launch and dedicated Sagittarius icons. Its service worker may cache public PWA metadata/icon assets only; authenticated app HTML and API data remain outside the offline cache.
25. Bana uses **Banprofil -> Bananalys -> Spårstatistik -> Hemmatränare**. User-facing country codes are localized (for example `SE` -> `Sverige`) while storage/API identities remain unchanged.
26. Spårstatistik owns Period, Startmetod, Distans, STL-klass and Lopptyp in the canonical lane-statistics flow. Optional filters combine with AND semantics; the literal all-period label is `All data`.
27. Verified track address/website facts remain nullable. Real enrichment values live only in private D1 with fact-level source URL/type and verification timestamps; conflicts are preserved rather than silently overwriting a previously verified fact.
28. User-facing statistics and factual pattern labels use short, natural Swedish. Internal field names, source-family names, status enums and provenance terms are technical contracts and must not leak into normal UI copy when an understandable Swedish label exists.
29. Banprofil uses the approved grouped physical-profile layout. Bananalys is a separate derived tab: Alla/Auto/Volt plus distance, individual start lanes 1-8 measured at 200 m, C4 trip-scenario/winner profile around 500 m remaining, same-country baseline excluding the current track, and compact analysis evidence. Exact data remains visible; <10 races may broaden interpretation support without crossing start method: track+method+distance -> track+method across distances. If Startmetod = Alla, a distance-specific sample may broaden to track overall. 10-24 is marked limited, and 25+ is normally interpretable. No start-gallop or last-500-gallop metric is inferred.
30. Detailed track geometry is stored as provenance-backed observations rather than overwriting generic legacy columns. Lap length, home-stretch length, open-stretch lanes, angled mobile wing, width at 1640/2140, large/first/second curve radius and first/second curve banking may be null. Distance-to-first-turn observations are keyed by actual race distance and start method.
31. Track geometry evidence distinguishes `verified` measurements from deterministic `calculated` values. Calculated values require an explanation; source conflicts are preserved; layout-effective dates prevent obsolete geometry from silently replacing current layouts. Unknown facts remain null.
32. Surface is not shown in the normal Bana profile until reliable source coverage and semantics are verified. The legacy storage field remains for compatibility.
33. The Bana detail back control uses the same canonical corner-back icon as other app detail pages. Real researched production track values remain private and are imported only through the admin enrichment path; public fixtures stay synthetic.

## Historical data and X-Labs
1. Historical starter/result data is imported once, stored permanently and updated incrementally. The planned backfill remains approximately 2-3 years of Swedish racing, with older starts fetched selectively when useful for active horse profiles.
2. Race entry/start remains the central relational point linking horse, race, driver, trainer, result, equipment, market and X-Labs measurements.
3. X-Labs is complementary direct measurement data and is never mandatory. Missing X-Labs is neutral.
4. The exact X-Labs acquisition method is an implementation question that must be verified against real observed network/page behavior before a normalizer is trusted.
5. The first X-Labs implementation was deliberately raw-capture only: HTTPS host locked, redirects blocked, size checked, exact response archived to private R2/source records and marked `captured_unmapped`.
6. No X-Labs measurement field could be written to normalized D1 until a real small-sample verification established the source semantics and stable extraction method; that gate is now enforced by the verified telemetry mapper and raw-vs-normalized verifier.
7. Historical backfill must not begin at full scale until the X-Labs vertical slice and official historical mapping are validated on representative samples.
8. Browser verification established the X-Labs race-object recipe as `1MMDDTTRR.json`; official numeric track identity is accepted only with an every-frame payload identity guard.
9. The verified X-Labs subset consists of reproducible section pace, travelled/extra distance and converted kilometre time. Slipstream remains null because the observed telemetry has no lane field.
10. The mandatory V1 multi-year foundation is the official Swedish-trotting starter/result history. Historical X-Labs acquisition is a separate optional layer: it is not implied by completion of the official backfill and must not delay or invalidate official facts when unavailable.
11. The official historical job is date/race checkpointed, idempotent and lease-protected. Long multi-day history is explicit/manual-only. The single morning automatic path addresses only recent one-day jobs by explicit job id, with a fixed batch budget; each batch still processes at most three ordinary-race checkpoints sequentially and commits each independently. Three consecutive actual failures still stop at the same checkpoint so an explicit resume cannot skip facts.
12. X-Labs historical acquisition uses a separate date/race checkpointed and lease-protected job table and remains explicit/manual-only. Automatic X-Labs work is limited to the bounded recent `daily_v85_v86` jobs in the single morning run. Each batch processes at most three checkpoints sequentially, never issues parallel source requests, and keeps 404/unavailable X-Labs coverage neutral instead of treating missing telemetry as a model/data error. Source pushback or temporary technical failure stops the remaining batch and defers retry without advancing the checkpoint.
13. Multi-day X-Labs backfill is not allowed to outrun official history. A historical X-Labs checkpoint waits until the corresponding official backfill date is complete, so a temporarily empty official date cannot be mistaken for permanent missing X-Labs coverage.
14. The `05:15 UTC` morning orchestrator ensures bounded X-Labs catch-up jobs for the previous three UTC dates, newest first. These jobs are invoked by explicit `daily_v85_v86` job id; the long `historical_all` X-Labs job is never selected implicitly.
15. X-Labs date pages and the verified application-script context remain archived for provenance before race-object capture; raw race telemetry is archived before normalization, and only the verified telemetry subset is written to D1.
16. Pending current/live official normalization is attempted before the larger historical batches, and eligible daily V85/V86 X-Labs work continues to outrank `historical_all`. Existing backfill jobs retain their stored cursors and continue in place when batching code is deployed.
17. Recent ordinary-race official history is maintained by stable rolling one-day jobs for the previous three settled UTC dates. They reuse the same raw capture, final-result validation, checkpoint/source-gap rules and get priority over the long historical official job before control returns to the persisted long-history cursor.
18. A daily X-Labs job whose official live prerequisite never existed may close cleanly once its target date becomes older than yesterday. This closes stale orchestration work only; it does not claim that X-Labs telemetry was checked or unavailable.

## Spel and post-race analysis
1. Newly registered V85/V86 systems may be selected by the external AI, but KentaurAI accepts them only after strict validation that they contain exactly three one-horse spikes in three different legs. Historical legacy systems remain readable even if an older policy allowed a different V85-main spike count.
2. System row count equals the product of selections across all eight legs.
3. ABCD represents relative winning strength, not value; value is assessed separately against market percentage.
4. Saved main/alternative systems are preserved. Historik lists every saved system separately, including multiple systems from the same round, and its sorting/result metrics operate per system. Opening a history row enters the shared round detail with that exact system selected. Översikt may still use the deterministic primary system for round-level aggregate metrics.
5. Post-race detail may show winner trip classifications only when stored positional evidence supports them. Unsupported trip labels remain unknown.
6. Round learnings are classified No change / Candidate / Confirmed. A single race or round does not directly change model weights.
7. Automatic deterministic post-race review runs only for saved V85/V86 rounds where all eight legs have exactly one factual winner. Ambiguous/dead-heat legs fail closed until dedicated verified semantics exist.
8. Post-race review is idempotent and resumable per system/race. Covered winners are recorded as No change; missed winners are Candidate learning, with spike misses distinguished from ordinary coverage misses. Review generation never writes model changes automatically.

## Official live normalization
1. Raw official responses are archived before normalization and remain the factual source of truth.
2. The live mapper only maps field semantics verified against an observed current game payload.
3. Missing optional facts remain null; age is not converted into an inferred birth year.
4. Horse `money` is treated as SEK. Nested statistics earnings are not assumed to use the same scale.
5. V85/V86 marking distribution and winner/place odds are converted from observed hundredths by deterministic code.
6. Voltstart handicap is calculated only from observed start distance minus race base distance; unsupported distance differences fail instead of being guessed.
7. Market percentages, odds and equipment are timestamped snapshots tied to exact source records; later captures do not overwrite historical snapshots.
8. Multi-track rounds do not invent a primary track.
9. Conflicting canonical names for the same official external ID preserve the existing canonical value and flag the new observation as `source_conflict`.
10. Live scratch semantics remain unimplemented until a real scratched/withdrawn response is observed. Declared starts are marked with that limitation rather than guessed.
11. Automatic live acquisition uses only the verified V85/V86 calendar/day and game endpoints. The morning run includes same-day and upcoming rounds; the evening run excludes same-day rounds so race-day morning remains the final automatic pre-race refresh. Manual admin refresh remains available for late changes.
12. Automatic live normalization advances only from successful contiguous source-backed entry checkpoints and fails closed on gaps or partial work.
13. The official-provider vertical slice is accepted only after raw-vs-normalized production verification passes without mismatches for the verified subset.

## Build F data inventory and promotion rules
1. The public field-level inventory is versioned in `docs/DATA_DICTIONARY.md`. Its canonical columns are source family, generic raw path/field identifier, semantic name, data type, nullability, normalized target, status, consumer, provenance rule and generic notes.
2. Field status uses the closed set `used`, `stored_unused`, `raw_only`, `derived`, `unclear`, `ignore`, `build_candidate`. New synonyms must not be introduced casually because the dictionary is intended to be machine/test readable as well as human readable.
3. A D1 column existing in the schema does **not** prove that a source currently supplies that fact. Schema-present but unpopulated fields remain unavailable/null until source semantics and provenance are verified.
4. `build_candidate` means “worth a separately scoped future build”; it is not permission to normalize, expose or weight a field automatically. Build F inventories and prioritizes first.
5. `unclear` fields fail closed. Exact semantics, units, identity and time meaning must be verified before mapping or feature use.
6. Future promotion of source data must preserve the same gates used by Start Points: exact source semantics, stable identity, effective/observed time, leakage-safe historical use, null safety, conflict behavior, idempotency and fact/feature/AI separation.
7. Market/odds/trend/public-expectation data remains outside the market-blind Step-1 strength context even when the inventory identifies it as useful. Verified market candidates belong only to Step 2/final/post-race layers.
8. Start Points remains a timestamped external factual rating signal, not a hidden KentaurAI model truth. Current cache may be denormalized for convenience, but historical observations remain immutable/source-backed and as-of selection is required.
9. X-Labs interval/trajectory candidates are not assigned tactical labels such as lead, death seat or wide trip until geometry/coordinate semantics are separately validated. Direct measured pace/distance facts may be promoted earlier when their units and identity are already verified.
10. User-facing presentation of promoted facts must use natural Swedish labels and group related facts clearly. Internal dictionary/source/status vocabulary remains a backend/documentation contract unless technically necessary in the UI.

## Manual editorial flow
1. Editorial content is reviewed outside KentaurAI using an authorized user workflow.
2. That workflow exports only the structured signals needed by KentaurAI.
3. The export is supplied temporarily to the private import flow and is never committed to the public repository.
4. The generic manual editorial import validates it and writes structured signals to private D1 while preserving private provenance.
5. Manual editorial data uses a separate import path from automated provider ingestion.
6. KentaurAI does not browse or collect editorial content itself and does not build an automated logged-in editorial scraper.
7. Public code, tests, docs and examples never identify a private editorial source.
8. The private UI may display stored structured signals and short summaries/evidence, not full paid articles.

## Learning registry
A single race must not directly change model weights. Candidate learnings are recorded as hypotheses and accumulate supporting/contradicting observations. Actual model/rule changes are stored in `model_change_log` and tied to `model_versions`.


## Horse profile Form is a deterministic current-performance index
- The horse profile label is `Form (1–100)`, not average placing.
- Form uses up to the five latest eligible starts in the active calendar/filter context. Each start is scored from result quality, verified race/opposition difficulty, measured extra running distance and measured field-relative speed/closing evidence, then recent starts receive greater weight.
- Missing verified evidence is null and causes weight renormalization; it never becomes a zero-performance assumption.
- Opposition Start Points/earnings may contribute only when an official snapshot existed by the historical race cutoff. Current values are never projected backwards.
- Form is market-blind and deterministic. It is a calculated feature shown in the factual/statistical UI, not an AI judgment or a replacement for the broader KentaurAI strength analysis.


## X-Labs interval rows must follow captured telemetry into production
- A normalized X-Labs race source is not complete for current consumers until both trusted whole-race telemetry and the additive `xlabs-intervals-v2` rows have been attempted from the same immutable raw source.
- Existing normalized sources are repaired from private R2 rather than refetched externally. Repair is bounded, idempotent, recent-first and retries failed sources only up to the configured limit.
- User-facing Toppfart opening sections use only valid v2 local intervals. Missing local evidence remains null; the UI must not substitute unrelated legacy values merely to fill a card.


## Interview histories use collapsed factual race-context rows
- Interview lists default to one collapsed row per stored interview: date · track · race · Auto/Voltstart · post position.
- Speaker and role are deliberately excluded from the collapsed row and shown only after expansion together with the summary and structured signals.
- The canonical interview signal taxonomy remains: form, training, tactics, distance, start, equipment, expectation and other.
- A relevant explicit change versus the previous start/state is stored separately as nullable `change_since_last` plus `change_summary`; it is not introduced as a ninth signal family and is never guessed.


## Driver and trainer Form are role-specific deterministic current-form indices
- Horse Form semantics and weights remain unchanged.
- Driver `Form (1–100)` uses only two relevant components: 60% recent field-size-aware results and 40% historical result versus market-rank expectation. Up to 30 eligible drives are recency-weighted.
- Driver market expectation uses only a source-backed historical betting snapshot captured at or before that round's authoritative bet stop. The market-derived component remains separately identifiable and must not be presented as market-blind evidence. Missing market history stays null and available weights renormalize.
- Trainer `Form (1–100)` uses only two relevant components: 60% recent field-size-aware results and 40% development of the trainer's horses against their own prior verified results. Up to 30 eligible trainer starts are recency-weighted.
- Trainer Form does not use betting/odds, race/opposition difficulty or X-Labs merely to mirror the horse formula.
- Person Form requires at least three verified result starts for a score. Missing secondary evidence remains null; it is never treated as a zero-performance assumption.
- Core entity statistics must not wait for any Form calculation. Horse, trainer and driver Form all load through separate private lazy endpoints after core paint.


## Saved V85/V86 systems settle from exact official race ids before post-race learning
- Pre-race automatic capture still stops at the race-day morning boundary. Post-race settlement is a separate factual pipeline and is allowed to fetch final official race results after racing.
- Settlement is anchored to the eight race ids already stored in `game_legs`; it must not rediscover the round through Swedish-only historical calendar filtering.
- Same-day automatic settlement becomes eligible only after the latest known race start plus 45 minutes. Older unresolved saved rounds are recovery candidates immediately.
- A race is settled only from an archived official ordinary-race payload that passes the existing final-result validator and normalizer. Not-final source data is retried; unknown is never replaced by a guessed result.
- Exactly one factual winner per leg is required for automatic round completion. Multiple winners/dead-heat ambiguity fails closed to `manual_review` until dedicated verified semantics exist.
- Up to three legs may settle sequentially per bounded settlement batch in the single morning invocation. Job state is lease-protected and idempotent.
- Full eight-leg settlement queues/reopens exact-date X-Labs enrichment and only then allows the existing post-race diagnostic/learning flow to consume the completed factual outcomes. One result or round still never changes model weights automatically.

## Upcoming Spel is a factual pre-analysis surface
- Spel navigation is `Kommande / Historik / Översikt`. V85/V86 are filters inside the first two views, not top-level navigation.
- A stored V85/V86 round belongs to Kommande only while it is still pre-bet-stop. A saved system may be marked `System registrerat` without moving the round out of Kommande.
- Upcoming round cards are date-grouped and responsive but deliberately sparse: game type, track, start/bet-stop, saved-system state, X-Labs coverage and latest source-backed fetch timestamp.
- The collapsed horse row is limited to start number/name/post, horse Form, fastest verified first 200 m for the same start method, fastest verified last 400 m and current market percentage.
- Expanded rows are deterministic historical context only. They must show the metric/value at left and a concise explanation at right, including sample sizes for rates.
- First-200 and last-400 values are peak verified X-Labs facts, not median/average scores, and are not duplicated in the expanded section.
- Distance statistics reuse the canonical ±100 m buckets already used by entity statistics.
- Lane context is autostart 1–8 versus 9–12, and voltstart lanes 1/6/7 versus all other lanes within the volt.
- `Hög prissumma` and `Vardagstrav` reuse the canonical `race-scope.js` evidence definition; no second prize-class threshold is introduced.
- Upcoming Spel is explicitly before AI analysis. It must not expose or create strength labels, probabilities, ABCD, race scenarios, value judgments, system recommendations, tips or interview/editorial evidence.
23. Trend keeps **Hästar** as a first-class category. Horse Trend is ranked by the existing canonical **Form 1–100** calculation, not win rate, with **3 months** and **min 3 starts** as defaults; trainer/driver Trend keeps win rate as the primary ranking.
24. Trend and trainer/driver/horse Statistik pages share the compact filter interaction: period remains directly visible, detailed filters open from the sliders icon, and **Loppnivå** is a dropdown. Statistik defaults to **1 year** plus the same race-scope/minimum-start defaults as Trend.
25. X-Labs opening-speed presentation must use verified interval measurements for the first 200 m, respect the requested as-of source cutoff, and derive km pace from elapsed time / measured distance. Legacy first_200_time strings must not be treated directly as km pace.
26. Progressive trainer/driver/horse rankings use disjoint `core` and `extended` server modes. The UI merges the payloads; the extended request must not recompute the core ranking queries.



## X-Labs tactical labels reuse the existing race_positions model

1. C3 remains the geometric evidence layer: longitudinal order, gaps, relative lateral offsets, lead changes and trajectory confidence.
2. C4 interprets only a conservative decision window around 500 m remaining (400-600 m) and requires stable/high-confidence evidence before assigning a named tactical label.
3. Supported labels are leader/spets, pocket/rygg ledaren, death seat/dödens, second over/2:a utvändigt, third over/3:e utvändigt and a coarse back-field label. Ambiguous cases remain unknown.
4. C4 does not create a parallel storage model. Final labels are written to the existing race_positions table with source_record_id plus evidence_type, confidence and classification_version so calculated evidence remains distinguishable from direct verified observations.
5. Historical production promotion is an explicit workflow-dispatch operation over already stored private X-Labs race JSON. It is not a deployment side effect.


## X-Labs race responses use a bounded but evidence-sized capture ceiling

1. X-Labs race telemetry can legitimately exceed the original 8 MiB safety ceiling.
2. The race capture remains streaming and byte-bounded; the default ceiling is 32 MiB and configuration may not exceed 64 MiB.
3. Successful raw captures retain response byte size and active limit in source metadata. Payload contents remain private in R2.
4. Exceeding the active ceiling still fails closed and must not advance a historical cursor.
5. A failed historical backfill resumes from its existing checkpoint after the capture fix is deployed; it is not restarted from scratch.


## Historical X-Labs static pages may close as neutral source gaps

1. A valid archived X-Labs date page that references none of the verified application scripts is not automatically an error.
2. Before marking that historical date unavailable, KentaurAI runs the existing sanitized HTML inspection.
3. Only a page classified as static/unknown with no script tags, tables or iframes may close as neutral unavailable coverage.
4. Any alternate data-channel clue keeps the checkpoint failed/paused for investigation rather than being silently skipped.
5. Daily/current X-Labs jobs retain the stricter behavior; this neutral static-page rule is limited to the historical-all backfill.


## Settings health and notification semantics
1. **Datakällor** is operational health, not a mirror of the recent-run list. It must use durable official/X-Labs job state and relevant scheduled-run evidence so an active source cannot become “unknown” merely because another source filled the latest log window.
2. Source health and historical-job state are separate. User-facing health is **Fungerar / Fel upptäckt / Åtgärd krävs / Ingen körning ännu**. Historical processing is **Pågår / Väntar / Klar / Åtgärd krävs / Ingen körning ännu**.
3. **Pågår**, **Fungerar** and **Klar** use the normal green success treatment. Error/retry and action-required states are red. **Väntar** and **Ingen körning ännu** are neutral.
4. Historical progress equals completed dates divided by the inclusive requested date range. A date deliberately closed as neutral unavailable X-Labs coverage is completed work, not missing progress.
5. The Settings-gear red badge represents an unseen current incident, not merely an active error. Opening a successfully rendered Settings page acknowledges the current incident. Repeated retry failures at the same checkpoint remain acknowledged; escalation to **Åtgärd krävs** creates a new notification. Recovery removes the active incident and resets acknowledgement state for future incidents.
6. Settings health reads are observational only and must not make extra provider requests.

## Statistics ranking reads must remain interruptible
1. Horse, trainer and driver ranking pages paint `core` before any secondary family is requested.
2. Secondary ranking families are requested in bounded sequential parts, with a browser paint boundary between parts. A later part must never be started after the user has navigated away.
3. Category/list navigation must paint its destination shell before awaiting D1 and must cancel/ignore stale list responses.
4. Client fetch cancellation is not treated as proof that already-started D1 work stopped server-side; bounding each server request is therefore part of the responsiveness contract.
5. Canonical `Högre prissumma` semantics remain unchanged. Append-oriented STL/game/official-observation evidence is materialized in `race_scope_evidence`; mutable first-prize and race/class text remain read directly from `races`.
6. The unsplit extended API path remains compatibility-only. The production ranking UI uses bounded parts and merges them progressively.

## Six-year history expansion policy
1. KentaurAI may extend production history by one additional fixed three-year block, 2020-09-08 through 2023-09-07, rather than targeting ten years in one operation.
2. Existing statistics, Form, Trend and analysis time-window semantics remain unchanged. More stored history does not make ten-year reads the default.
3. Historical expansion reuses the existing resumable/idempotent official and X-Labs pipelines. Official facts must finish for the block before X-Labs enrichment starts.
4. Production history blocks remain explicit operations. Deploying code never starts a new historical import automatically.
5. The extension checks actual D1 file size through the Cloudflare API. At 8.00 GiB it warns; at 8.50 GiB it stops the fixed extension and surfaces an actionable job error, preserving margin below the paid D1 10 GB single-database ceiling.
6. Concurrent long official-history or historical-all X-Labs jobs are refused to avoid overlapping backfill load.
7. Settings must show historical blocks separately instead of replacing the previously completed block with only the newest job state.

## Track UI and home-trainer read contract
1. Upcoming Spel detail is a distinct internal-history view even though it shares the `games` primary page; round identity must therefore participate in the history signature.
2. Back buttons and back-swipe must resolve to the same stored internal view.
3. Bana → Spårstatistik follows the same compact filter language as Trend/entity statistics: visible period control, sliders trigger, dropdown detail filters, active-filter count.
4. Hemmatränare remains defined by the latest verified official trainer observation. Performance changes may narrow candidate work and add indexes, but must not change that factual rule.
5. The common first Hemmatränare page should not execute the same expensive latest-observation pipeline twice merely to obtain total count.
6. Bana → Bananalys uses the same sliders-icon/dropdown filter language as the rest of Statistik. The lane table keeps Spets/Topp 3 at 200 m but presents only **Spets vs. snittet** as the comparison column; median position is not shown. The scenario table is winner-focused: **Seger % / Andel vinnare / Vinst vs. snittet / Underlag**; occurrence, Topp 3 and raw baseline columns remain available in the derived data contract but are not shown in this UI.
7. Bananalys short copy summarizes practical lane-to-lead/early-position patterns and where winners come from, using natural Swedish and `snittet` rather than internal `baseline` language. Deterministic sample/backoff safeguards remain unchanged.
8. Bananalys lane calculations use only reliable C3 ranks: full-field checkpoint coverage plus sufficient longitudinal confidence. Voltstart lane statistics are restricted to the ground-distance tier (`start_tier = 1`); handicap/tillägg tiers must never be mixed into a lane effect for the base start line.
9. Short-analysis comparison claims require a normal per-lane/winner sample and conservative uncertainty separation from the same-context Swedish comparison set. Raw table deltas may still be displayed, but the narrative must not promote small-sample noise into a track conclusion. Backoff support must preserve an explicitly selected start method; autostart evidence may never become a voltstart conclusion or vice versa.
10. Winner-scenario coverage uses winner entries, not distinct races, so dead heats and ambiguous multi-winner factual states cannot overstate scenario coverage. Winner-share prose explicitly refers to winners whose scenario could be classified.
11. `Kort analys` is presented as bullet points for scanability; this is presentation only and does not change the deterministic calculation contract.
12. A numerical maximum alone is not a Bananalys track characteristic. Absolute strongest-lane and dominant-winner-scenario prose requires conservative separation from the runner-up under the normal-sample/Wilson safeguards; otherwise the absolute claim is omitted (and winner-scenario prose may explicitly state that no scenario clearly stands out).
13. Bananalys `Alla` start methods means the union of supported factual Auto + Volt rows. Unknown or unsupported start-method values stay outside lane/scenario samples and their coverage denominators rather than being silently mixed into the analysis.


## X-Labs trip reconstruction quarantines only proven deterministic duplicate-target sources
1. A captured X-Labs race source that deterministically fails reconstruction because one telemetry frame contains the same target number more than once is preserved unchanged in private raw storage and recorded as quarantined for that reconstruction job.
2. No position checkpoint, trip label or replacement fact is invented for a quarantined source.
3. The reconstruction cursor may advance past that source because repeating the same immutable payload cannot succeed without changing source semantics.
4. Quarantine is intentionally narrow: timestamp ordering, mapping, storage, database and all other unknown/technical failures retain the existing fail-closed retry behavior and stop after three consecutive errors.
5. Quarantine records keep job/source provenance plus a bounded public-safe failure code; raw payloads remain private.
6. Existing failed reconstruction jobs resume in place after an explicitly authorized production action; deployment alone does not restart a production backfill.


## Bananalys natural language and scenario timing
1. `Kort analys` describes the selected track before comparison. Observed maxima are factual descriptions; `tydligt bättre/sämre` remains reserved for comparisons that pass the existing sample/effect/uncertainty safeguards.
2. The summary includes the three highest and three lowest observed starting-lane win rates, ordered by percentage, when those lanes have result starts in the selected Bananalys context.
3. Technical data-quality wording belongs in `Analysunderlag`, not in the natural-language conclusions.
4. For scenario win rates, `Spets` means leading at the C3 checkpoint 500 m after start. `Rygg ledaren`, `Dödens`, `2:a utvändigt`, `3:e utvändigt` and `Bakifrån` continue to use the existing C4 position around 500 m remaining.
5. Because the scenario rows use different measurement points by design, every row carries an explicit natural Swedish measurement label and the table must not imply a common checkpoint.
6. Spårstatistik remains a separate factual tab; this build does not move it under Bananalys.


## System outcome statistics use frozen decision context and final official market
1. Horse Form used for post-race system statistics is frozen with the actual Step 1 pack, including exact as-of time, Form version, used-start count and relative Form rank. Later race results must not alter that snapshot.
2. KentaurAI rank and ABCD remain the stored pre-race analysis judgment associated with the registered primary system. Current-model reruns must not be presented as historical judgments.
3. Pre-race betting snapshots remain decision context. A separate final official game capture supplies closing betting percentage and closing market rank for post-race History and Spel statistics; closing market data must never leak back into pre-race analysis.
4. Closing-market values are accepted for statistics only when they are tied to the same final official game source record that supplies the normalized final round result.
5. Official payout and turnover integers are preserved in raw source units with provenance. SEK presentation values are derived separately; jackpot states and winning-system counts are retained per right level.
6. Winner-rate tables use all eligible starters with a known value as their denominator, not only winners. Rank buckets are 1–9 plus 10+; missing facts are excluded from that metric rather than invented.
7. Aggregate system statistics use the canonical primary/main registered system for each round so stored alternatives do not double-count one race outcome.
8. Historical values remain null unless already verified or reproducible with the exact historical cutoff/version without result leakage.
9. Statistics describe observed outcomes and do not automatically change model weights or promote a single round into a learning rule.


## Statistics-history backfill is lineage-gated and non-inventive
1. Results, final official market and payout remain owned by the existing post-race settlement pipeline; the statistics backfill must not create a second provider-acquisition path.
2. The statistics backfill may repair closing-market rows from an already archived final official game source to repair normalized closing-market coverage, but must not fetch a duplicate source solely for that repair.
3. Historical Form/Form-rank prefers audited Step 1 provenance; replay at the original `as_of` must reproduce both the exact recorded `pack_id` and `facts_fingerprint`.
4. A Step 1 replay mismatch is manual review, never a best-effort write. For systems created before Step 1 pack lineage existed, a separate legacy fallback may calculate Form from that exact system model's stored eight-leg `ai_race_analyses.data_snapshot_at` values only when every timestamp is no later than the round's earliest verified pre-race cutoff. The fallback must be tagged `legacy_analysis_snapshot`, keep the per-leg cutoffs, and use source fetched-at guards so later imports cannot leak backwards.
5. Historical KentaurAI rank and ABCD come only from the canonical stored pre-race analysis associated with the primary registered system. They are not regenerated with a newer model.
6. Spike history comes only from the registered primary system and must retain the exact-three-spikes invariant; legacy or incomplete rows are surfaced as unavailable rather than rewritten.
7. Coverage/backfill state is operational metadata only. Canonical facts remain in their existing racing, analysis, system, market and Form snapshot tables.
8. Statistics-history repair is explicit/admin-only. Each invoked step advances at most one due round, preserving bounded Worker load, fairness and resumability; the per-round lease still protects overlapping operator calls.
9. Round work state is distinct from metric state: `waiting`, `retryable`, `manual_review`, `complete` and `complete_with_gaps` describe scheduling/lifecycle semantics, while factual/Form/KAI/ABCD/spike metrics retain their own completion states.
10. Terminal Form and closing-market decisions are tied to deterministic input fingerprints. Unchanged terminal input is not replayed; materially changed verified input reopens only the affected metric. A Form manual-review decision must never freeze later results, closing-market or payout refresh.
11. Retryable storage/database repair failures use delayed exponential retry rather than minute hot-looping. Deterministic replay/archive/provenance failures become terminal for the unchanged input, and passive source-of-truth audits do not increment attempt counters.
12. Legacy historical analysis evidence is usable only when both its `data_snapshot_at` and the analysis record creation time are compatible with the registered system and verified pre-race cutoff. Audited Step 1 lineage must likewise have both `as_of` and generation time no later than the verified pre-race cutoff and must have been generated no later than the registered system. Historical Form also applies source fetched-at cutoffs to every result row used in field-relative calculations.


## Historical official structural source gaps do not stop multi-year backfill
1. Historical official race capture remains identity-strict: requested race id, date, track and race number must still match exactly.
2. Only the long multi-day historical backfill may archive an identity-verified response whose `starts` collection is absent or non-array as `missing_starts_array`.
3. No race entries, participants or results are synthesized from such a response. Unknown remains unknown.
4. Daily/current historical jobs and ordinary/manual race capture remain strict; the source-gap exception is intentionally limited to the long-history recovery path.
5. Failed production history jobs are resumed from their persisted checkpoint after an explicitly authorized deployment; they are not restarted from scratch.


## Final-game race-entry resolution prefers canonical horse identity
1. When a final official game snapshot contains a canonical horse identity, KentaurAI resolves an existing race entry by race + horse before considering source_start_id.
2. source_start_id remains a fallback for payloads where canonical horse identity is unavailable.
3. Final normalization never overwrites an already known race-entry horse identity merely because a later payload presents a different source_start mapping.
4. This preserves pre-race/system lineage, avoids UNIQUE(race_id, horse_id) collisions and keeps source-id remapping from rewriting historical participant identity.


## Winner index, Trend sort and final settlement source ownership
1. Vinnarindex is calculated only within a metric's known-value population as (group winners / all winners) / (group starters / all starters). Missing factual metric values are excluded rather than inferred.
2. Vinnarindex is descriptive outcome statistics only. It does not alter ABCD, probabilities, model weights or value logic.
3. Trend win-rate sorting defaults to highest-first. Lowest-first uses the exact same filters, rows and calculations and changes only deterministic ordering/rank.
4. Horse Trend remains Form-ranked; the win-rate sort control applies to the existing trainer/driver win-rate leaderboards.
5. A post-race settlement final game capture declares post_race_settlement_final as its normalization owner in generic source metadata.
6. Scheduled live normalization must not claim a source owned by post-race settlement, and settlement-owned sources must not suppress unrelated regular live snapshots when choosing the latest normalizable source.
7. Once all eight factual winners are stored, settlement reads the final game source only for closing market plus final payout/result facts; it does not rewrite participant identity through a second full-game normalization pass.
8. Whole-game and chunked official normalization use the same identity precedence: canonical race + horse first, source start id as fallback, and known stored identity is never overwritten by a later remap.


## Production deployment has one promotion path
1. Explicit user approval to merge/deploy authorizes the reviewed KentaurAI release chain: merge the reviewed PR, run the production release workflow, apply pending migrations, deploy the Worker and verify production. It does not authorize a parallel provider-side Git push to promote production independently.
2. Cloudflare Workers Builds may remain connected to the public GitHub repository for build/status visibility, but the production Git trigger must use `npx wrangler versions upload`. A push to `main` may therefore create an inactive Worker version but must not activate it.
3. The production release workflow enforces this provider-side trigger policy before any D1 migration. It discovers the exact `kentaurai-api` Worker and exact GitHub/`kentaurai` production trigger, fails closed on missing/ambiguous identity or API permission, patches only the deploy command when necessary and verifies the persisted value.
4. `wrangler deploy` is reserved for the reviewed production release workflow. If the Cloudflare Builds policy cannot be verified, the release stops before database mutation or Worker deployment.
5. No recurring GitHub workflow is introduced for this policy. The durable protection is the Cloudflare trigger configuration itself, with release-time verification as a regression guard.


## Automatic maintenance cost-safety
1. KentaurAI automatic maintenance runs once each morning, not every minute. The normal schedule is `05:15 UTC`.
2. Upcoming official capture keeps a seven-day V85/V86 horizon so lower frequency does not reduce the normal upcoming-round workspace.
3. Automatic live normalization may process only bounded recent pending captures: today/upcoming plus at most the preceding three UTC dates needed for late catch-up. Older captured game history is outside automatic scope. The selection path must use dedicated pending-game and failed-normalization indexes rather than scanning accumulated source/import history.
4. Automatic official result ingestion operates only on the rolling one-day daily jobs created for recent settled dates. Long multi-day historical jobs are never selected implicitly by cron.
5. Automatic X-Labs ingestion operates only on explicit `daily_v85_v86` jobs for the previous three dates, newest first, within one fixed morning batch budget. This bounded catch-up window covers late-settled recent rounds without scanning history. Historical-all X-Labs jobs remain explicit/manual operations.
6. Multi-year history expansion has no recurring GitHub schedule. Starting or resuming such work requires explicit manual authorization.
7. Statistics-history repair, X-Labs interval repair and X-Labs position reconstruction do not run as general recurring cron repair loops. They remain explicit/admin operations until a separately reviewed low-cost queue model exists.
8. Existing stored history is preserved. Cost control must not delete verified racing facts or private raw provenance as a side effect.
9. Normal app reads and analysis exports must reuse stored data/derived state wherever possible; user navigation must not trigger provider acquisition or hidden historical backfill.
10. Cost safety takes precedence over background freshness: if bounded daily work cannot finish safely, remaining work waits for the next bounded run or explicit manual action rather than hot-looping.
11. Settings treats retained multi-day historical jobs as intentionally paused while automatic history is disabled; a paused job must not create a stale/error badge merely because it is not being scheduled. Explicit failed jobs still require attention. All recent bounded daily jobs in the three-day automatic window remain eligible to surface retry/failure alerts; a newer healthy day must not hide an older recent failure.
12. D1 cost observability must account for point reads as well as list/batch operations. When a D1 convenience method does not expose execution metadata, the observed path must use a semantically equivalent bounded metadata-returning query; observing a point read must never expand it into an unbounded full-result read merely to obtain metadata.
13. Cumulative morning D1 read/write/time metrics are part of the run-local circuit breaker. Several individually sub-threshold automatic operations must not evade the safety limit merely by splitting work across stages; once the cumulative budget is exceeded, later non-critical work is skipped.


## Destructive storage cleanup is explicit, bounded and plan-bound
1. Storage cleanup has no scheduled entry point. Every destructive batch requires cleanup-admin authorization, an exact batch confirmation phrase and the token from the immediately matching bounded dry run.
2. Snapshot cleanup removes only sequentially equal facts within the same logical partition. A later return to an older factual state remains a new change-point; null/value transitions remain changes.
3. Snapshot observation rows are repointed to the retained predecessor in the same D1 transaction. A database constraint forces rollback unless the number of deleted snapshot rows equals the dry-run plan.
4. Cleanup cursors are keyset-based, bounded and HMAC-signed. They preserve cross-page change-point state without repeatedly rescanning earlier rows and cannot be edited into a destructive plan.
5. Raw-object cleanup verifies/copies the canonical R2 object and normalizes D1 references in a single revision-guarded D1 transaction. Physical R2 deletion is disabled: legacy source objects remain intact. Any future physical garbage collection requires a separately reviewed cross-store reference fence and explicit authorization; current normalization does not reclaim R2 storage.
6. Hash, extension, metadata, object-presence or reference conflicts stop the batch. The executor does not run VACUUM, backfills, repair jobs or unrelated collection.
7. A snapshot source is represented by either its original snapshot row or an observation row on the retained change-point. Cleanup must preserve that representation for legacy pre-observation sources before deleting a duplicate row.
8. As-of reads always include the original snapshot row as a base event even when later identical observations reuse it. A later observation must never hide an earlier verified state from an earlier cutoff.
9. When a duplicate observation is rewired to a retained change-point, `factual_changed` is false. Rewiring provenance is not itself a factual change.
10. Snapshot observation reads and cleanup rewrites require an indexed `snapshot_family + snapshot_id` access path; production release verification must fail if that index is missing.


## Production cleanup is manually initiated through GitHub Actions
1. Production storage cleanup has no schedule. The operator starts the reviewed `workflow_dispatch` workflow on `main` once; execute mode may queue controlled resumable follow-on runs only while verified progress is being made.
2. Dry-run is the default mode. Destructive execution requires the exact human-entered confirmation string on the initial run. GitHub Actions then creates a short-lived `STORAGE_CLEANUP_TOKEN` scoped only to `/v1/storage-cleanup/*`; the normal `ADMIN_TOKEN` is not copied into GitHub.
3. A current D1 Time Travel bookmark must be verified before each mutating run. Missing Cloudflare credentials, cleanup auth, Worker route, health, bookmark, plan token or cost-safety acceptance fails closed.
4. The executor remains capped at 25 rows/references per request. Execute orchestration has no arbitrary 250-batch ceiling; instead it uses a soft wall-clock deadline, persists HMAC-signed resumable cursor state in D1 and queues a continuation only after a run that made progress. A stalled or conflicting run stops rather than looping.
5. Dry-run remains non-mutating and may use a bounded operator-selected batch cap.
6. Production cleanup workflow code may print only sanitized counts, completion flags and warning classes. It must never log private payloads, object keys, external ids, tokens, persisted cursors or bookmark values.
7. Run-until-complete progress is scoped to one explicit cleanup session, never permanent global target completion. After a session completes, a later manually authorized cleanup starts fresh and can process newly accumulated duplicates.
8. A running cleanup session is bound to the exact source commit, expires after 24 hours and may span at most 48 workflow runs. A changed source commit, expired session or exhausted continuation limit fails closed and requires a new manual decision.
9. Only one running cleanup session may exist for the same source commit. A retry of an interrupted run resumes that session instead of creating competing cursor state.
10. The additive migration `0044_storage_cleanup_resume_state.sql` is retained for migration-history integrity but its global state is superseded by the session-scoped `0045_storage_cleanup_sessions.sql` runtime contract.
11. Every new manual dry-run or execute session must pass a sanitized snapshot-provenance integrity audit before planning begins. Missing source representations, dangling observation links, identity/timestamp mismatches, stranded mutation state or abnormal audit cost fail closed. Controlled continuations may reuse the audit only when it is persisted for that exact source-bound session.
12. Production cleanup may run only when the checked-out `main` SHA exactly matches the latest successful production-release workflow SHA. Merged-but-not-deployed cleanup code must never operate against an older Worker contract.
13. Each cleanup workflow run also has a cumulative D1 row-read/write budget in addition to the per-request safety stop. Reaching that run budget stops further cleanup and explicitly disables automatic continuation so an unexpectedly expensive scan cannot repeat across chained runs.
14. Cleanup integrity preflight is cost-observed in bounded logical stages rather than as one monolithic D1 operation. Each snapshot family and the operational-state check keeps the normal per-operation cost stop, while the GitHub runner separately enforces the aggregate per-run D1 budget.
15. Snapshot source-representation audit counts one logical representation per source fact. A direct snapshot plus the factual observation that points back to that same source-owned snapshot counts once; an observation that represents a later source independently counts once. Extra independent representations still fail closed. Dedicated `source_record_id` indexes are required for all four snapshot families before production cleanup may run.


## Cost-efficiency v2: one observed morning owner and compact operational state
1. Every automatic data-processing task is owned by the canonical 05:15 UTC morning orchestrator. Worker UI/version overlays must not attach independent scheduled Start Points or official-snapshot side jobs.
2. Automatic Start Points and official horse/person snapshot promotion is limited to normalized official sources from the recent three-day recovery window. Older unsynchronized archived sources remain preserved and may be promoted only through explicit/manual work.
3. Live-game normalization progress is operational state, not audit reconstruction. A dedicated per-source state row stores the next cursor and failure status. Existing partial progress may be reconstructed once from legacy import-run audit records, after which automatic checks use the compact state row.
4. `import_runs` remains an append-only operational audit trail and must not be repeatedly scanned as the primary live-normalization checkpoint store.
5. The normal upcoming capture horizon is exactly seven calendar dates including today, not today plus seven additional dates.
6. The cumulative morning cost stop applies before both critical and non-critical processing stages. Raw live capture runs first; after an abnormal-cost stop, remaining processors wait rather than continuing to spend D1 reads.
7. Drift D1 analytics are scoped to the exact KentaurAI D1 database id. Account-wide D1 activity from unrelated databases must not be presented as KentaurAI usage.
8. Drift exposes two distinct cost views: exact D1 metadata recorded for each morning stage, and Cloudflare D1 Query Insights ordered by total rows read. The existing per-workflow daily allocation remains explicitly approximate.
9. Query Insights is diagnostic enrichment, not a prerequisite for basic usage reporting; if Cloudflare does not return that dataset, verified D1 usage/storage remains visible.
10. Cost optimization must preserve verified racing facts and raw provenance. Large historical repair/backfill and destructive storage cleanup remain explicit/manual operations.
11. Legacy Worker overlays must be transparent for scheduled events. Retired cron expressions must delegate to the canonical orchestrator and remain unsupported; an overlay must not attach its own background data or review job.
12. A recoverable official live source gap may be retried automatically at most once per exact source record. Once that source is recorded as `source_gap` in compact operational state, automatic selection skips it; a newly captured source record for the same game remains independently eligible.
13. Production release preflight must validate D1 analytics using the exact KentaurAI D1 database id, matching the runtime Drift query scope rather than proving only account-wide analytics access.


## Large production indexes are migrated in isolated idempotent steps
1. A production D1 index bundle that times out before its migration is recorded must not be recovered by raising cleanup or query safety limits.
2. When several additive indexes are the only content of the failed migration, recovery may replace that not-successfully-applied migration with a no-op reconciliation marker and move each intended index into its own subsequent idempotent migration.
3. Each recovery index uses `CREATE INDEX IF NOT EXISTS` so a partially persisted index from an interrupted provider operation cannot make the next release unsafe.
4. Production release verification must require both the recovery migration records and the exact expected index names before Worker deployment.
5. This migration recovery changes schema access paths only. It must not run cleanup, rewrite racing facts, or infer that destructive cleanup is authorized.


## Integrity audits must scope representation counts without discarding global checks
1. Full-history representation-count aggregations should not be repeated solely to reconcile the subset of official source records marked complete. Start from the completed sync source key and use source-indexed direct snapshots and observation lookups.
2. The canonical representation count for one completed source remains direct snapshots plus independent observations not duplicating that source's own snapshot; all discrepancy counts remain exact. Do not suppress duplicate-source or independent observation evidence to optimize D1 reads.
3. Orphaned observation identity/source-time mismatches and direct-snapshot source-time anomalies remain global integrity checks. Cost optimization cannot waive these safeguards or authorize cleanup after an incomplete audit.
4. Read-only integrity audits may report only sanitized read costs by query category, never private source IDs or racing payloads. D1 per-operation and cleanup-run cost limits are not increased; any stop fails closed and requires review before retry.


## Global cleanup integrity is resumable evidence, not one request
1. Every full-history integrity check is keyset-paginated with a fixed row bound. Splitting a scan does not weaken coverage: a successful audit requires every page of every family and operational target.
2. Representation counts are built by bounded direct and independent-observation streams, then compared with completed source-sync expectations. No page may hide an unbounded per-source correlated count.
3. `official_snapshot_source_sync` is the commit boundary for an official snapshot import. A monotonic revision changes once when a source sync is committed; an audit can complete only if that revision stays unchanged from its first page through finalization.
4. Incomplete, failed, stale, expired or exhausted audit progress is never cleanup permission. Planning requires the exact completed audit run and current revision. Execution additionally requires a running source-bound session with that audit persisted.
5. An audit exceeding one workflow's cumulative budget may be resumed, within its unchanged per-run cost, 24-hour expiry and 48-continuation limits. A manually started dry-run may queue a subsequent **read-only** workflow run automatically only if its exact source/revision-bound audit made verified forward progress without a cumulative or per-operation safety stop. A continuation may not start a replacement stale/expired audit unattended, carry an execute session or auto-cross from incomplete verification into destructive cleanup.
6. Snapshot planning must use the family order index and stable signed cursor. A query plan that needs a global temp sort is a cost-safety regression even when its result limit is 25.
7. Audit page reads do not directly mutate authorization evidence. A unique page/version receipt, source-count delta and cursor transition commit in one guarded D1 batch; the receipt remains pending until its complete cost is accepted. Pending, rejected or ambiguously interrupted pages can never finalize or authorize an audit.
8. The cleanup dataset fence covers source records, snapshot rows, observations, source-sync state and cleanup batches. An authorized cleanup batch may rebase only its exact bound audit/session, and only inside a revision-guarded transaction after reaching a verified safe state.
9. Observation paging must be driven by the family-first cleanup index. A matching-row LIMIT on the source-first primary key is not a read bound because unrelated families may occupy an arbitrarily long prefix.

## Production cleanup automation security boundary (2026-10-11)

1. The public GitHub cleanup workflow is **strictly read-only**. The old
   typed-phrase `execute` option is not an adequate protected approval
   boundary; actual D1/R2 cleanup remains DISABLED. A separately reviewed
   protected workflow/environment and explicit user authorization are required
   before ever re-enabling destructive operations.
2. Worker releases and cleanup run jobs share one exclusive GitHub production
   operation lock. The continuation dispatcher runs in a separate secretless
   job **after** the cleanup job releases that lock, so waiting for a real
   successor run cannot deadlock on its own predecessor.
3. Auto-dispatch is allowed only for accepted, source/revision-bound,
   cost-bounded read-only audit pages, never for pending/failed proof, missing
   progress, deadline/cap expiry, cost stop, ambiguous transport responses or
   unverified deployment SHA. A queued/pending workflow run is not treated as
   confirmed success because GitHub may replace a pending run.
4. Each reviewed production deployment injects its exact GitHub commit SHA
   into the Worker via a runtime binding. The cleanup health gates require
   an exact match. Neither a caller-supplied SHA nor an earlier successful
   release alone proves that the currently deployed Worker matches main.
5. The cleanup-only Worker token is ephemeral. A new locked operation first
   removes possible orphaned prior tokens; token cleanup runs after any
   token-creation attempt, and cleanup success requires healthy production.
   Unavoidable cancellation/cloud errors fail closed; never assume teardown
   without verification.
6. A lost response after a D1 audit page may leave durable progress. Inspect
   the authenticated read-only audit status without starting a new
   continuation and **do not auto-dispatch** while its caller-side costs are
   ambiguous. Human review can safely resume persisted bounded progress.
7. The 05:15 UTC importer remains enabled. It can invalidate a read-only
   audit's dataset revision; this is a safe stop, not permission to skip
   official data ingestion or to authorize stale cleanup proof.
8. One-click automation is best-effort under GitHub Actions availability.
   No code may silently bypass 24h/48-run expiry, D1 cost limits, independent
   release checks, or allow cleanup mutations for UX convenience.

## Upcoming horse cards: career averages and evidence completeness (2026-12-12)

1. **Intjänat snitt** is the official horse lifetime `earningsPerStart` amount in SEK when available. Otherwise, derive whole SEK by truncating the verified **same-snapshot** lifetime earnings / lifetime starts. Do not mix a mutable career-earnings column with older official counts, and never divide career winnings by the few locally stored races. The value is unknown when neither an official SEK/start field nor a verified matching numerator and denominator is available.
2. **Förstapris snitt** is the arithmetic mean of the first prizes in **every prior career start**. It is not the mean of a convenient sample of races. Expose a numeric value only when the number of finalized stored prior starts equals verified official lifetime starts and every one has a known nonnegative first prize. Pending/incomplete race results never count. Otherwise it is `null`, with known / lifetime coverage for the user interface. Never assume an absent first prize was zero.
3. Career win percentage and annual start totals must be sourced from verified official lifetime/year statistics; a partial D1 race history is not proof of zero seasonal starts or a valid career winning rate. Missing wins/places inside a partial annual snapshot must remain unknown, not be coerced to zero. A snapshot is eligible only when its official source-sync status is complete and the source was fetched before the round cutoff.
4. Before a race, prefer a same-context verified official age over a conflicting older birth-year inference. Always enforce the original round cutoff; never use post-race evidence in a pre-race card.
5. The card calculation does not trigger a backfill, R2 extraction or any mutation of official facts. Historical coverage can be improved only through a separately approved import.

## Horse card display: raw-money unit and lifetime scope validation (2026-12-12)

1. The earlier decision to treat official `earnings_per_start_raw` or `earnings_raw` as SEK was **incorrect**. The official snapshot contract explicitly preserves those fields as raw values of **unverified currency unit**, which must never be shown in kronor or used in a SEK calculation until the unit is established. Keep the immutable raw values; fix only the read model.
2. A trustworthy career `Intjänat snitt` uses source-backed `horse.money` normalized as SEK in the official horse observation, fetched no later than the round cutoff, divided by a verified positive lifetime start count **from the exact same immutable archived source record**, using integer truncation. Without a verified same-source numerator and denominator, return null. Do not mix mutable latest canonical horse money with a historical lifetime count or independent source observations.
3. An otherwise complete official `life` snapshot is not logically credible when its `starts` is smaller than the number of already verified finalized earlier starts for the same horse. Reject that lifetime denominator for SEK/start, career win percentage and first-prize coverage. Preserve source evidence and the mismatch; do not silently repair the raw source or backfill guessed starts.
4. `firstPrizeCoverage.careerStarts` is null when the lifetime denominator is invalid. The UI then displays an unknown value, not impossible counts such as more known starts than career starts. Exact first-prize averages still require all verified prior career races and prizes.
5. Annual stat snapshots with fewer starts than already verified prior results for that calendar year must not present zeros or an apparently complete annual breakdown. Raw year placements remain null when absent.
6. The official ATG UI's `Kr/start` definition is career winnings divided by the total number of career starts. The synthetic calculation tests must check this **semantic contract and source consistency**, not just arithmetic on raw fields. This read-model guard does not change automatic source collection or normalization.

## Official horse-card source and display contract (2026-12-12)

1. `horse.money` is whole career SEK; raw aggregate earnings/percentages have no verified unit. Both official import paths rank the sporting-event date separately from capture time. A newer capture can legitimately correct a lower balance; never keep an irreversible maximum. Keep each immutable source observation. The canonical horse cache is not the pre-race source.
2. The card prioritizes the relevant current game, then the latest eligible sporting event and capture. Show a conflict warning for contradictory balances without substituting a historical maximum. Post-cutoff observations and source identity conflicts cannot contribute.
3. Career starts and podium counts must be consistent with known finalized distinct prior races. Use compatible older observations with the same denominator for missing placing fields, or explicitly partial annual lower bounds. Do not divide different-source money and starts. Exact first-prize averages still require complete career history.
4. An incomplete promotion must not hide valid current-game facts. Only the exact latest normalized game capture may be read directly, bounded to one private R2 object with verified SHA-256, game/leg identity and official horse mapping; never fetch from the provider or write snapshots in a card read. Hash mismatch or unavailable raw data leaves the indexed path intact.
5. Pre-round form sequence is generated from distinct finalized prior results, not an unrestricted cached horse profile. Form scoring uses finalized source-backed results before the round/leg cutoff; the same calculation weights are retained. Failed form-score requests cannot resurrect cached scores. Record and telemetry observations respect the pre-round source cutoff, record method and actual start distance.
6. No migration, backfill, model changes, scheduling changes or private racing facts in the repository. CI synthetic cases do not alone prove production parity.

7. A current-game annual aggregate that is internally plausible but contradicts distinct stored finalized results is preserved as a separate official source value, alongside an explicitly partial stored minimum and a visible source-conflict warning. The release comparison independently recomputes the historical lower bound and verifies both displayed facts; a proved source disagreement is reported separately from an unexplained mismatch. Neither source is rewritten or treated as a reconciled total.

## Comprehensive horse-card QA correction (2026-12-12)

- A missing X-Labs extra-distance observation never becomes zero workload; available components retain the existing model weights and renormalization. Opposition earnings use verified SEK observations rather than raw amounts with unspecified units. Zero/invalid pace values cannot become records or speed evidence.
- The upcoming-round form calculation uses at most five distinct finalized starts across calendar years, at the exact supported cutoff; an unprovenanced legacy start can occupy a history slot but cannot supply a numeric score. Ordinary calendar-filtered statistics retain their selected-year semantics. Driver/trainer form is cutoff-scoped on round cards.
- Expanded history is the exact round-scoped five starts also displayed in the compact form row. Actual distance includes handicap, and rolling 12 months is anchored to the target round. Market snapshots require source availability before the round deadline; equipment uses the most recent eligible exact-game source, including explicit unknowns. No historical values are imputed.
- The browser checks request identity before assigning a round or rendering an expanded card. The light theme uses readable text/marker colors and the compact form and conflict rows wrap instead of truncating.
- All changes are read-model/UI corrections. No model weights, raw records, automatic schedules or database migrations change.

- Production verification now walks every leg of the nearest available normalized V75 and V86 rounds, with a bounded product/leg selector and aggregate-only output. The private Worker additionally checks prize coverage and mean, independent stored history and telemetry selection, matching records, raw equipment, pre-cutoff market, recent results and independent form arithmetic. Missing evidence is reported separately from matches; unavailable products are never called verified. The indexed pre-release check remains separate from the post-deployment archive check. Expanded person/context metrics are covered by targeted integration tests, not asserted as independently verified against every live result.

- CI includes a real Chromium geometry and contrast regression using the generated browser card renderer and production light-theme stylesheet, synthetic long names/numbers, a full five-result sequence and conflict warning at 320, 360, 375, 390, 768 and 1280 px. No private racing values or app credentials enter the browser fixture.

- Follow-up release-verification diagnostics: preserve the existing 500,000-row cumulative cap and the same fail-closed source/comparison gates, but report allowlisted per-leg cost counters and fixed failure stages before stopping. A transport/response error, cost limit, unavailable source and actual calculation mismatch are distinguishable without printing a private response, token, racing identity or provider payload. No data/model change.

- Full-round verification cost envelope (2026-12-12): the new extended read-only check can legitimately exceed the former 500,000-row cap across a single full round even though each leg's Worker safety gate passes. For explicitly owner-authorized release verification only, allocate up to 1,000,000 D1 reads per product and 2,000,000 total, no more than one seven-leg V75 and one eight-leg V86 round per run. Keep the 250,000-read / 45-second per-operation Worker stop, zero writes, 12-minute runner deadline, exact-deployment temporary capability and all source/comparison gates. No retries, background continuation, import/cleanup budget changes or arbitrary historical scans. Report both product and total read costs; stop on any budget breach. The previous 500,000 cap remains unchanged in indexed preflight and unrelated operations.
