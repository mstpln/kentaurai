# KentaurAI

Private V75/V86/GS75 trotting data, analysis backend and Travdata interface with a public codebase. Historical V85 remains supported.

## GS75 trotting-only data ingestion

GS75 has seven legs, one SEK per full-stake row, 7/6/5 payout tiers and
the green UI theme already merged in PR #392. The new importer extends the
existing, usage-guarded morning calendar/game pipeline (no additional cron).
Before requesting a game, all calendar-listed race IDs must map uniquely to
ATG `tracks[].sport='trot'`. Any gallop, missing, contradictory or mixed
discipline skips the whole round. Monté (ridden trotting) and verified foreign
trot are allowed. Direct captures also reject declared non-trot sport before
any detailed D1/R2 capture. See [GS75 ingestion and cost-safety plan](docs/GS75_INGESTION.md).

## V75 migration

Active collection and new Spel systems support V75 (seven legs, 0.60 SEK per
full-stake row) and V86 (eight legs, 0.25 SEK). Historical V85 rounds and
systems retain eight legs and their original 0.50 SEK price. The ordinary
V75 contract starts on 2026-11-28; V7, reduced-stake modes and Boost are not
included. Shared rules live in `src/game-types.js`.

The build includes idempotent, leased recovery of missed V75 dates, complete
result/payout settlement, X-Labs continuation, seven-leg analysis exports
and the Spel builder/saved-system UI. See [V75 activation and recovery](docs/V75_MIGRATION.md)
for the private API, bounded operator command, data limitations and release
checks. Production activation and recovery still require the normal approved
release; a feature build does not mean production gaps have been filled.

After the reviewed release, **Actions → Recover V75 history → Run workflow**
starts or continues the selected historical date range. It uses the existing
Cloudflare Actions configuration, creates its own temporary V75-only access,
and reports expected, existing, current and remaining coverage. No permanent
admin credential needs to be copied into GitHub. Interrupted healthy work can
continue in bounded runs; provider waits and usage limits remain explicit.

If recovery pauses, **Diagnose V75 recovery pause (read-only)** inspects the
same date range's saved checkpoint and current snapshot journal. It reports
fixed error categories and counters in the Actions log and summary. It does
not resume the import. An unfinished pause fails the recovery step; a healthy
bounded interval may succeed and schedule its continuation. Historical coverage
is complete only when the report explicitly says **Complete**. The aggregate
report is printed in both the Actions log and run summary.

Snapshot recovery advances at most eight facts per request and saves its own
cursor alongside verified counts. Interrupted pages replay idempotently; partial
source snapshots remain unavailable to complete-source readers. Migration 0075
preserves existing job progress and facts while adding these checkpoints.

## Current build
Version 0.6.0 contains the verified official/X-Labs data foundation, resumable history pipelines, the external V75/V86 analysis workflow with historical V85 compatibility, the historical sealed-v3 stack, replay/calibration, post-race learning diagnostics, private workflow/coverage observability and the read-only PWA. Real provider payloads and private reference/editorial/contact data remain outside the public repository; GitHub contains code, migrations, tests, documentation and synthetic fixtures only.

The latest successful reviewed production release is the currently deployed baseline. The production entrypoint is `src/worker-v079.js` with `ANALYSIS_WORKFLOW_MODE=v3`; worker-v079 adds the private Settings Drift usage/control layer while delegating the established v078/v077 application chain; that default mode now serves the external-AI workflow described below. Historical v1/v2 and sealed-v3 artifacts remain readable, while their creation/mutation routes are disabled in the default mode. `legacy_v2` remains a controlled release rollback value only. Production changes are accepted only through the repository's reviewed release workflow, which applies pending migrations before deploying the Worker and verifies health/private-route boundaries. Cloudflare Workers Builds may remain connected for build/status visibility, but its production Git trigger must use `npx wrangler versions upload` so a push to `main` can create an inactive version without promoting it. The reviewed release workflow is the only allowed `wrangler deploy` production-promotion path and enforces that trigger policy before any production migration. Builds-trigger reads/updates require Cloudflare's `Workers CI Write` permission; a dedicated user-scoped `CLOUDFLARE_BUILDS_API_TOKEN` may be configured for that API while the existing Worker token remains responsible for Worker discovery/deployment.

### Default external AI analysis workflow
1. Select one complete active V75/V86 round and AI provider in the private app. Historical V85 artifacts remain readable.
2. Step 1 exports a deterministic market-blind analysis pack. It contains verified KentaurAI facts/features only; editorial/interview material is excluded.
3. Step 2 exports verified current market data. The same AI conversation compares the frozen blind assessment with the market but does not build the system yet.
4. Step 3 exports relevant previously stored external horse statistics and horse/trainer interview context. The user may add current private PDFs/screenshots manually in the same AI conversation. New factual/statistical evidence may justify a sports-only day adjustment, while the Step 1 baseline remains conceptually separate and market movement alone never changes probabilities.
5. Step 4 is the user/AI system-building dialogue. The finished system must still follow the exact-three-spikes rule and configured budget policy.
6. External horse statistics/interviews are registered through a separate round-scoped workflow that may be completed before or after the race: download import context, copy the import instruction, let the AI create structured JSON, then import it. Private PDFs/images are never uploaded directly into KentaurAI.
7. External horse statistics are append-only dated snapshots. Supported contexts include career/all starts, current track, source-defined season, V75/V85/V86, lead, current verified balance and current verified wagon. Interviews are linked to the horse and trainer/stable context with the actual speaker/role; drivers are intentionally outside this storage flow.
8. System registration remains separate and may happen later. KentaurAI validates canonical identities and exactly three singleton spike legs, then deterministically calculates row count and cost.
9. Registration records external-analysis lineage, reproducible Step 1/Step 2 fingerprints and server-side import timing. Post-deadline registrations are retained for diagnostics but excluded from automatic learning.
10. Registered analysis/system data feeds Spel plus external-aware F1 replay and F2 post-race diagnostics. Historical sealed-v3 paths remain compatibility-only.


C4 named X-Labs trip labels are implemented as a conservative calculated layer on top of C3. Stable evidence around 500 m remaining populates the existing `race_positions` model as `calculated_xlabs`; the bounded production reconstruction through the current stored historical target interval is complete, while unsupported/ambiguous labels remain null.

The current build contains:
- D1 normalized relational schema and provenance model
- R2 exact raw-snapshot support
- private import APIs for reference-round and structured editorial data
- private official-provider calendar/day, game and ordinary-race capture
- verified official-game normalizer for the observed live payload shape
- automatic upcoming V75/V86 calendar/game capture once each morning across exactly seven calendar dates: today plus the next six days
- bounded, resumable automatic normalization of captured V75/V86 game snapshots, with operational cursor/failure state stored separately from the append-only import audit log
- Start Points and official horse/person snapshot promotion are owned by the same cost-observed morning orchestrator and automatically consider only recent normalized sources; older promotion backlog remains manual
- Drift scopes D1 usage to the KentaurAI database and exposes exact morning-stage D1 cost plus Cloudflare Query Insights for the highest-read SQL
- automatic multi-year history expansion is disabled; historical backfill remains explicit/manual-only while current daily official/X-Labs ingestion is bounded
- immutable normalized observations plus timestamped betting/odds/equipment snapshots
- private raw-vs-normalized verification endpoint
- private read-only KentaurAI interface at `/app`
- installable scoped PWA packaging with KentaurAI Sagittarius icons and no caching of authenticated app/API data
- global horse/trainer/driver search
- paginated entity lists and grouped detail pages for horses, trainers and drivers
- paginated full start-history reads per horse/trainer/driver, with all stored measurement families enriched only for the current page
- paginated linked-horse history for trainer/driver profiles
- Trend workspace with category/time-period controls
- Bana list/detail with Banprofil, Bananalys, Spårstatistik and Hemmatränare; Bananalys combines deterministic 200 m start-position evidence and conservative C4 trip scenarios with same-country baselines and transparent sample/backoff handling
- nullable track address/website presentation with fact-level provenance for private enrichment
- structured physical track profiles with provenance-backed width/curve/banking facts and distance-specific first-turn distances; values distinguish verified measurements from deterministic calculations and preserve unknowns/conflicts
- Spel area with active V75/V86 upcoming rounds, seven/eight-leg manual builders and saved systems including historical V85
- F1 replay/calibration and ablation evidence with chronological leakage guards
- F2 post-race probability/system diagnostics for both historical sealed-v3 and external-analysis lineage, with repeated eligible misses recorded as candidate learning only and no automatic model changes
- guided private four-stage external-AI workflow, separate external-evidence registration and sanitized coverage/backfill observability
- complete presentation of currently stored measurement families on entity/start detail, including horse External statistics / Interviews and trainer Interviews tabs, while internal provenance remains backend-only
- verified X-Labs race-telemetry capture, whole-race and 100 m interval normalization, bounded repair of previously captured telemetry, and raw-vs-normalized checks; exact payloads remain private
- bounded three-day X-Labs daily catch-up for recent stored V75/V86 game legs, with continuation of previously started daily jobs within the same work budget
- a separate three-year-capable historical X-Labs job that follows verified official-history readiness rather than outrunning it
- persistent official and X-Labs backfill jobs with idempotent source reuse, checkpoints, leases and bounded retries
- private sanitized X-Labs script inspection for request mechanisms and endpoint clues without returning raw script bodies
- secure app login with a separate `APP_PASSWORD` and HttpOnly session cookie
- strict validation, idempotency and SQLite-backed integration QA

## Interface
Bottom navigation order is:
1. Trend
2. Statistik
3. Analys
4. Spel

Statistik groups the factual entity workspaces under one primary destination. Its top selector uses the approved four-way control: **Tränare / Hästar / Kuskar / Bana**. The selector sits above the current page heading and preserves each workspace's existing content, tabs, detail pages and statistics behavior.

Trend is the first primary workspace. It switches between Tränare / Hästar / Kuskar and 2 weeks / 4 weeks / 3 months / 6 months / 1 year. Trend output remains unavailable until sufficient verified result history exists; the interface never fabricates rankings.

Entity detail views group profile/activity data and measured start history instead of flattening every field into one page. Stored race/start/result facts, market/odds histories, equipment, X-Labs, positions, conditions, calculated features, AI analyses and structured editorial signals are separated into natural sections. Unknown facts remain null/unknown. Start history is paginated rather than capped to a fixed latest-100 window, so the same interface can support the planned multi-year backfill.

Bana is a factual workspace inside Statistik. Banprofil presents stored physical facts and hides missing contact fields. Bananalys is a separate deterministic derived workspace with compact dropdown filters behind the shared sliders icon, individual 200 m lane outcomes, C4 trip-scenario/winner profiles, same-country comparisons and explicit sample/backoff metadata. Its short summary is winner-focused and written in natural Swedish rather than exposing internal baseline terminology. The user-facing country label is localized while DB/API country codes remain unchanged. Spårstatistik remains the detailed factual lane-statistics inspector and applies its existing filters with AND semantics; the all/default period label remains literally `All data`.

Analys is a primary workspace for the existing external-AI round workflow, including blind analysis, market analysis, external evidence registration and system registration. Settings is operational/data-only relative to the analysis workflow and is split into **Drift** and **Data**. Drift controls scheduled automation and shows verified Cloudflare usage/job status; Data owns stored-data counts and coverage.

Spel is separate from entity browsing. It uses **Kommande / Historik / Översikt** as its primary tabs; V75/V86 are active filters, with V85 retained in historical views. Historik lists every saved system as its own row even when several systems belong to the same round; opening a row selects that exact system in the round detail view. Saved systems preserve the exactly-three-spikes system rule. Once all product-specific legs have one unambiguous factual winner, KentaurAI can automatically write deterministic per-leg post-race reviews. Covered winners are recorded as no change; misses are candidate learning only. Dead heats remain unreviewed automatically until dedicated verified semantics exist.

The visual system is minimal, dark and structured. The approved Sagittarius mark is used for the KentaurAI brand. Bottom navigation uses the existing Trend chart icon for Trend, the Phosphor Table icon for Statistik, the Phosphor Magnifying Glass icon for Analys and the Phosphor Currency Circle Dollar icon for Spel. Tränare, Hästar, Kuskar and Bana are switched through the four-way Statistik selector above the page heading. Entity profile tiles use initials rather than category icons.

KentaurAI is packaged as an installable PWA. Its manifest is scoped to `/app/`, launches standalone and uses dedicated normal/maskable Sagittarius icons. The service worker caches only public PWA metadata/icon assets; authenticated app HTML and `/app/api/*` responses are never placed in its offline cache.

## Public-code / private-data boundary
This repository contains code, migrations, tests, documentation and synthetic fixtures only.

Never commit:
- real imported editorial data
- real reference-round exports
- database dumps or raw provider payloads
- researched production track/contact datasets
- private source names or URLs that are not intended to be public
- API keys, tokens, passwords or Cloudflare secrets

Real source data belongs only in the private Cloudflare D1/R2 deployment or is supplied temporarily at import time. Expected private-import filenames and directories are blocked by `.gitignore`, and CI scans committed repository files for configured private-source leakage indicators.

## Private access
- `/app/login` - private browser login using `APP_PASSWORD`
- `/app` - private read-only KentaurAI interface
- `/app/api/*` - private session-authenticated interface read APIs
- `/v1/*` - operational APIs protected by `ADMIN_TOKEN`
- `GET /health` - intentionally public health check

`APP_PASSWORD` and `ADMIN_TOKEN` are separate Cloudflare runtime secrets. Neither belongs in GitHub. The interface never asks for or stores `ADMIN_TOKEN`.

## Private operational API
- `GET /v1/rounds/:roundId` - Bearer ADMIN_TOKEN
- `POST /v1/provider/capture` - Bearer ADMIN_TOKEN
- `POST /v1/provider/normalize` - Bearer ADMIN_TOKEN
- `POST /v1/provider/normalize-race` - Bearer ADMIN_TOKEN
- `POST /v1/provider/verify-normalization` - Bearer ADMIN_TOKEN
- `POST /v1/live/capture` - Bearer ADMIN_TOKEN; explicit upcoming V75/V86 calendar/game refresh
- `POST /v1/live/normalize-next` - Bearer ADMIN_TOKEN; advances the next pending captured V75/V86 source from its durable successful checkpoint
- `POST /v1/v75/backfill/start` - Bearer ADMIN_TOKEN; create/retrieve a missed-round date-range recovery job
- `POST /v1/v75/backfill/step` - Bearer ADMIN_TOKEN; advance one bounded recovery step
- `GET /v1/v75/backfill/status?job_id=...` - Bearer ADMIN_TOKEN; inspect recovery progress
- `GET /v1/v75/backfill/report?job_id=...` - Bearer ADMIN_TOKEN; aggregate recovery coverage
- `GET /v1/v75/backfill/auth-check` - verify admin or temporary range-scoped V75 authorization
- `POST /v1/xlabs/capture` - Bearer ADMIN_TOKEN; raw date-page capture for provenance/diagnostics
- `POST /v1/xlabs/capture-script` - Bearer ADMIN_TOKEN; captures an allowlisted referenced X-Labs script to private R2
- `POST /v1/xlabs/capture-race-json` - Bearer ADMIN_TOKEN; captures one browser-verified telemetry object
- `POST /v1/xlabs/normalize` - Bearer ADMIN_TOKEN; maps the verified telemetry subset
- `POST /v1/xlabs/verify-normalization` - Bearer ADMIN_TOKEN; compares private raw telemetry with normalized rows
- `POST /v1/xlabs/interval-repair` - Bearer ADMIN_TOKEN; bounded repair of missing v2 interval rows from already captured private raw telemetry
- `POST /v1/xlabs/backfill/start` - Bearer ADMIN_TOKEN; creates/resumes a historical X-Labs date-range job
- `POST /v1/xlabs/backfill/step` - Bearer ADMIN_TOKEN; advances one X-Labs checkpoint
- `GET /v1/xlabs/backfill/status?job_id=...` - Bearer ADMIN_TOKEN
- `POST /v1/xlabs/inspect` - Bearer ADMIN_TOKEN; sanitized structural inspection of a captured X-Labs date page
- `POST /v1/xlabs/inspect-script` - Bearer ADMIN_TOKEN; sanitized read-only inspection of a captured X-Labs script for request mechanisms and endpoint candidates
- `GET /v1/admin/tracks/contact-targets` - Bearer ADMIN_TOKEN; returns the private exact track identities requiring contact verification
- `POST /v1/admin/tracks/contact-enrichment` - Bearer ADMIN_TOKEN; exact-ID, provenance-backed, conflict-preserving private track contact update
- `GET /v1/admin/tracks/profile-targets` - Bearer ADMIN_TOKEN; exact track identities for private physical-profile enrichment
- `POST /v1/admin/tracks/profile-enrichment` - Bearer ADMIN_TOKEN; provenance-backed, layout-aware physical geometry and first-turn-distance import
- `POST /v1/import/editorial` - Bearer ADMIN_TOKEN
- `POST /v1/import/reference-round` - Bearer ADMIN_TOKEN
- `POST /v1/import/raw` - Bearer ADMIN_TOKEN
- `GET /v1/statistics/backfill/status` - Bearer ADMIN_TOKEN; sanitized coverage status for the statistics-history fill
- `POST /v1/statistics/backfill/step` - Bearer ADMIN_TOKEN; advances one safe statistics-history checkpoint (optional `round_id`)
- `POST /v1/learning/hypotheses` - Bearer ADMIN_TOKEN
- `POST /v1/post-race/review-next` - Bearer ADMIN_TOKEN; manually advances one eligible deterministic post-race review
- `POST /v1/historical/backfill/start` - Bearer ADMIN_TOKEN; creates or resumes an official date-range job
- `POST /v1/historical/backfill/step` - Bearer ADMIN_TOKEN; processes one official checkpointed race
- `GET /v1/historical/backfill/status?job_id=...` - Bearer ADMIN_TOKEN

All `/v1/*` routes fail closed unless `ADMIN_TOKEN` is configured and supplied.

### Automatic V75/V86 acquisition
The primary Worker schedule is `15 5 * * *` UTC. It captures exactly seven calendar dates (today plus the next six), normalizes current games within a fixed budget, imports recent official results, settles eligible saved and fully normalized recent active rounds and processes a bounded three-day X-Labs window. A separate `45 5 * * *` UTC *recovery check* runs only when the primary has a persisted incomplete checkpoint, is not still active and has not already attempted recovery; it resumes unfinished essential steps, prioritizing official results and X-Labs ahead of heavy live normalization, with no optional promotion, duplicate successful step or repeat Cloudflare analytics. No automatic evening refresh, minute cron, unattended multi-year backfill or additional data-writing work is scheduled when the primary completes normally. Late changes remain admin-only manual refreshes.

Each calendar snapshot is archived privately before game discovery. Discovery accepts V75/V86 identities for the requested date with exactly seven/eight same-date race ids respectively. Each discovered game is then captured through the same verified official provider path and archived before normalization. A partial date/game capture failure marks the scheduled operation as failed rather than silently reporting success.

Captured game normalization is bounded inside the morning run and resumes only from successful contiguous checkpoints. Exhausted failed-import history is not rescanned as a fallback. Long multi-day official history jobs, `historical_all` X-Labs jobs and general repair/reconstruction queues are never selected implicitly by the automatic schedule.

### Official-provider capture and normalization
Calendar/day, game-by-id and ordinary race-by-id are wired from observed official browser traffic. Captured responses are archived exactly to private R2 and recorded in D1 before any field mapping occurs.

The normalizer reads a previously captured game source record from private R2 and maps only the verified subset into normalized D1 tables. It preserves source timestamps and source-record references for observations, betting percentages, odds and equipment snapshots. Reprocessing the same captured source record is a no-op.

Production normalization is split across bounded Worker invocations so a full V75/V86 round cannot exceed Cloudflare's per-invocation external-service request budget. `POST /v1/provider/normalize` accepts `source_record_id` and an optional integer `cursor` starting at `0`. Each non-final response returns `nextCursor`; the caller submits that value in the next request. When `done` becomes `true`, the source record is marked `normalized_verified_subset`. Repeating a completed source record returns `reused: true`.

`POST /v1/provider/verify-normalization` is a read-only verification gate. It re-reads the exact private R2 snapshot for a completed source record, compares representative raw facts and aggregate counts with normalized D1 rows, and returns per-check pass/fail details. It does not mutate normalized racing data.

Verified mapping rules include:
- stable official IDs for races, horses, drivers, trainers and tracks
- race distance, start method, scheduled start and status
- start number, post position and actual start distance
- voltstart handicap derived only from the observed start distance minus the race base distance
- horse `money` stored directly as SEK; nested statistics earnings are not reused as a substitute
- V75/V85/V86 `betDistribution` divided by 100 into market percentage
- winner/place odds divided by 100
- reported shoe and sulky state stored as source-backed equipment snapshots
- missing optional facts remain null

Ordinary historical race payloads expose an explicit boolean `scratched`; that field is mapped as verified. The live-game mapper remains conservative where its own captured payload does not establish scratch semantics.

Historical official acquisition filters calendar data to Swedish trotting tracks, deduplicates race identifiers and processes one race per durable checkpoint. Each explicitly invoked bounded batch may process up to three checkpoints sequentially, with no parallel source requests. Long multi-day jobs remain manual-only; the morning automatic path invokes only rolling recent one-day job ids within its fixed shared batch budget. Jobs persist their date/race cursor in D1, retry the same checkpoint up to three consecutive failures, reuse already captured or normalized sources, and continue in place after deployment. A job range is capped at 1,096 days.

### X-Labs telemetry and scheduling
Browser network inspection established the actual race-object recipe as `1MMDDTTRR.json`, where `TT` is the zero-padded official track id and `RR` is the zero-padded race number. The payload is a time-ordered array of telemetry frames with `trackId`, `raceNumber`, `timestamp` and target positions. Capture validates every frame against the requested race before archiving it privately.

The mapper reproduces the observed closest-frame pace calculations for first/last sections, travelled distance, extra distance and converted kilometre time. At least 99% target-frame coverage is required per starter. Raw telemetry does not contain a lane field, so source slipstream is deliberately stored as null rather than inferred. The verification route re-derives every accepted field from the private raw snapshot and requires at least ten representative field comparisons. Missing X-Labs remains neutral and never breaks the official-data pipeline.

X-Labs acquisition has two deliberately separate scopes. The single `05:15 UTC` morning orchestrator ensures `daily_v85_v86` jobs for the previous three UTC dates, newest first, and processes already-normalized V75/V86 game legs within a fixed shared batch budget. `historical_all` is explicit/manual-only and considers all normalized Swedish races; it waits until the official historical backfill has completed the corresponding date before advancing, preventing temporary missing official data from being misclassified as permanent missing X-Labs.

The morning automatic path invokes explicit recent `daily_v85_v86` job ids and may prioritize one already-started older daily job within the same three-batch budget; it never selects `historical_all`. Each X-Labs batch advances at most three sequential checkpoints with no parallel source requests. X-Labs date/race 404 responses are recorded as neutral unavailable coverage and advance the checkpoint. Technical source pushback stops the remaining batch and applies bounded retry cooldown; technical/structural/provenance failures stay on the same checkpoint and stop the job after three consecutive failures until explicitly resumed.

The script-inspection endpoint is read-only. It reports bounded counts of common browser request mechanisms, sanitized literal request URLs, sanitized candidate endpoint strings and coarse keyword counts. It does not return the raw script body, query strings, credentials or arbitrary nearby source snippets.

## Reference-round import
`kentaurai-reference-v1` is the pre-race reference contract. The validator requires exactly seven V75 or eight V85/V86 legs, complete analysis coverage, probabilities summing to 100% per leg, exactly three spikar in three different legs, one selected horse in every spike leg, and system row count equal to the product of selections.

## Manual editorial JSON
See `fixtures/editorial-import.example.json` for the public synthetic contract. Real exports are never committed to this repository.


### Automatic post-race settlement
Saved V75/V85/V86 systems and fully normalized recent active rounds have a separate post-race factual pipeline. After the last known race start plus a safety delay, KentaurAI checks unresolved eligible rounds, captures the exact linked official race ids, archives each final-result snapshot privately, and normalizes verified results through the ordinary-race mapper. This path is independent of the Swedish-only long historical discovery flow, so saved foreign rounds can also settle when the official race endpoint provides them.

The single morning orchestrator runs a bounded post-race settlement batch, which advances at most three race checkpoints sequentially. Incomplete results remain unknown and are retried; ambiguous winner states fail closed. When all seven V75 or eight V85/V86 legs have exactly one factual winner, Spel can calculate system/spike results from the stored facts, an exact-date X-Labs enrichment job is queued or reopened, and the existing deterministic post-race review/learning pipeline runs afterward.

### Upcoming V75/V86 factual Spel view
The private Spel UI has a pre-analysis `Kommande` surface alongside `Historik` and `Översikt`. Upcoming stored V75/V86 rounds are grouped by date and remain factual: game/track timing, saved-system state, historical X-Labs coverage and latest fetch timestamp.

Opening a round shows its seven or eight stored legs, based on the product. Horse rows expose only deterministic facts/features needed for inspection before analysis: existing horse Form, fastest verified first-200 pace from the same start method, fastest verified last-400 pace, market share, and expandable historical context for driver/trainer Form, rolling wins, gallop, current driver/track/start method/distance/lane category and canonical higher-prize/weekday scopes. No AI ranking, probability, scenario, value, spike recommendation, tips or interview/editorial evidence is introduced by this view.



### Statistics-history data completion
Spel outcome statistics reuse canonical stored data first. Results, final official market and final payout continue to arrive through post-race settlement. Statistics-history repair is not part of automatic morning maintenance; it remains an explicit admin-only bounded backfill that fills only gaps not already covered by normal acquisition.

Historical Form prefers audited Step 1 lineage. KentaurAI rebuilds the pre-market pack at the original `as_of` and writes Form/Form-rank only when both the rebuilt `pack_id` and `facts_fingerprint` exactly match the recorded Step 1 export. For older registered systems that predate Step 1 packs, Form may instead be reconstructed from that system model's own stored `ai_race_analyses.data_snapshot_at` values, but only when all eight leg snapshots are verified before the round's earliest pre-race cutoff; each leg keeps its own cutoff and the snapshot is explicitly tagged `legacy_analysis_snapshot`. Historical KentaurAI rank/ABCD and spike facts are never regenerated from a current model; missing canonical historical judgments remain unavailable. If a stored final game source exists but its closing-market normalization is incomplete, the backfill may run a narrow closing-market repair against that already archived private source without making a new provider request.

## Storage cleanup safety

The production GitHub storage workflow is **read-only (dry-run only)**.
Destructive `execute` is disabled in **both** the GitHub workflow and Worker
HTTP API (including direct calls using ADMIN_TOKEN or the temporary audit token).
The session/start, session/audit, session/checkpoint, snapshots/execute and
raw/execute endpoints reject requests even when authenticated. A separately
reviewed and protected authorization mechanism, plus explicit operator
approval, is required before any execution routes may be restored. A manually started
integrity audit can resume through bounded, source/revision-bound GitHub runs.
Each request is subject to the existing D1 cost limits, and the 24-hour/48-run
audit expiry and continuation caps are unchanged.

Production releases and cleanup audits share an exclusive job lock. A
separate *secretless* dispatch job runs only after the preceding cleanup
operation and credential teardown have finished. The dispatcher must observe
the next GitHub run actually starting; a replaceable pending run is not
accepted as success. It stops safely on invalid or stale evidence, cost or
integrity stops, lost/unreconciled responses, version mismatch, expiry, or
failed handoff. GitHub may still require operator attention during outages,
cancelled/replaced jobs, or official imports that invalidate evidence.

The deployed Worker reports a release-injected commit SHA that must match
the exact GitHub release before an audit runs. Scheduled official imports
are not suppressed; if they change audit-relevant data, the integrity
evidence becomes stale and cannot authorize cleanup. Read-only planning
does not delete D1 rows or R2 objects. Physical R2 garbage collection remains
separately deferred. See
[`docs/STORAGE_CLEANUP_COST_AUDIT.md`](docs/STORAGE_CLEANUP_COST_AUDIT.md)
for bounded audit and integrity details.
