# V75 activation and missed-round recovery

## Product scope

The active products are V75 and V86. Historical V85 rounds, saved systems,
analysis artifacts and statistics remain readable at their original prices.

| Product | Legs | Full-stake row price | Payout tiers | Use |
| --- | ---: | ---: | --- | --- |
| V75 | 7 | 0.60 SEK | 7 / 6 / 5 | Active, rounds from 2026-11-28 |
| V86 | 8 | 0.25 SEK | 8 / 7 / 6 | Active |
| V85 | 8 | 0.50 SEK | 8 / 7 / 6 / 5 | Historical compatibility |

`src/game-types.js` is the shared source of these rules. V75 before the
relaunch date is deliberately rejected by round/system imports: the older
product had a different price. Ordinary horse start history can still record
older V75 participation. V7, reduced-stake systems and Boost are outside this
contract; explicit unsupported options are rejected rather than priced as
ordinary full-stake systems.

The external analysis workflow continues to require exactly three singleton
spike legs. The existing separate manual builder retains its selection
behavior. All systems use the product of selections across the appropriate
number of legs; a seven-leg, 400-row V75 system costs 240 SEK.

## Data and compatibility

Migration `0072_v75_game_support.sql` extends the final-result, external
horse-statistics and manual-system constraints and changes the pending live
source index to V75/V86. Its table replacements preserve every existing
column, row identifier, timestamp, stored stake and settlement value, and
recreate the original indexes. Migration `0073_v75_backfill_jobs.sql` adds
the private recovery journal and per-round receipts. Neither migration
starts a recovery job.

The morning calendar collector discovers V75/V86 from provider calendars;
it does not assume Saturday-only or Sweden-only racing. The normalizer uses
seven legs for V75 and eight for V85/V86. Race numbers are not leg numbers:
the provider's ordered game race list determines the leg positions.

V75 offsetless provider start times are interpreted as Europe/Stockholm
wall time and stored as canonical UTC timestamps. Explicit offsets remain
authoritative. Invalid or ambiguous local times remain unknown, preventing
a later leg from silently becoming the first-leg market deadline. Original
payloads and normalized raw observations retain the source's exact values.
Historical V85/V86 timestamp/fingerprint semantics are preserved.

Automatic settlement includes fully normalized recent active rounds even
when no user has saved a system. It fetches factual results and final game
payouts. All active entries need result coverage and each leg needs a unique
winner before automatic settlement completes. The recent candidate window
is the Stockholm date and its three preceding dates; existing queued work
can continue afterward. Older missed V75 rounds use explicit recovery.

Daily X-Labs collection retains its existing three-batch work limit. It can
continue one previously started active-product daily job outside the normal
recent-date window, with the remaining budget used for recent jobs. It does
not start unrestricted multi-year collection. The persisted scope name
`daily_v85_v86` is retained for compatibility; it now selects active V75/V86
races.

Final V75 payout amounts are converted from the provider's raw hundredths
of SEK. All three tiers must contain an amount or an explicit tier-level
jackpot marker. A confirmed final tier with `jackpot: true` and no amount
contributes zero payment to calculated settlement; its original null raw
amount is preserved. A missing amount without that marker remains unknown.
Incoming round-level jackpot amounts do not establish nonpayment.

## Private recovery API

The operator routes accept the existing `ADMIN_TOKEN`. The manual GitHub
workflow can instead use a short-lived capability restricted to the exact
V75 date range and deployed SHA. They are not browser session operations,
and no token is stored in the Spel UI.

| Method and route | Purpose |
| --- | --- |
| `POST /v1/v75/backfill/start` | Start or retrieve an idempotent date-range job |
| `POST /v1/v75/backfill/step` | Advance one bounded, leased unit of work |
| `GET /v1/v75/backfill/status?job_id=...` | Inspect persisted progress |
| `GET /v1/v75/backfill/report?job_id=...` | Read aggregate original/current coverage |
| `GET /v1/v75/backfill/auth-check` | Verify the temporary range and release scope |

Start body:

```json
{"start_date":"2026-11-28","end_date":"2026-12-08","resume":false}
```

Step body:

```json
{"job_id":"the-id-returned-by-start"}
```

Dates must be real ISO calendar dates, at or after 2026-11-28 and no later
than today in Stockholm. A request spans at most 366 dates. One running
range is allowed at a time. Repeating the same range returns the same job;
completed ranges do not start over. A failed job requires an explicit
`resume: true`, retaining its accepted checkpoints.

Each date proceeds through calendar discovery, verified game-source reuse
or capture, entry-by-entry normalization, Start Points promotion, official
snapshot promotion, closing market/final payouts, factual race settlement,
and the linked X-Labs daily job. Only then is the date advanced. Recovery
owns its captured sources so the scheduled normalizer cannot concurrently
claim the same unfinished source. Leases and persisted cursors protect
repeated/concurrent requests; the job is re-read after lease acquisition.

Snapshot promotion has a separate durable cursor and count checkpoint, added
by migration `0075_v75_snapshot_checkpoints.sql`. Each recovery request handles
at most eight facts from the immutable payload order and maps only the entities
it needs. The cursor and counts advance together after a verified page. An
interrupted page replays from the previous checkpoint and verifies already
stored facts instead of adding duplicates. Existing paused jobs preserve their
source, phase, normalization cursor and data; their snapshot cursor starts at
zero to verify earlier partial writes. Complete-source readers continue to
require the final snapshot journal proof. Automatic snapshot promotion excludes
sources held by running or failed V75 recovery jobs.

A source journal can retain an earlier real failure while new pages advance;
its status changes to complete only after the final proof. Use the job's
snapshot cursor and current retry state to distinguish forward progress from
a new failure. Earlier journal counts describe the last recorded attempt.

Database write metadata may include revision-trigger bookkeeping. A count other
than one therefore requires exact persisted-row verification, including the
source, entity, observation time, scope and facts. It is not accepted merely
because a reported count is positive. Conflicting or absent rows remain errors.

An unpublished calendar placeholder or incomplete final game facts produce
a waiting state and a later fresh capture. They are never certified as an
empty date or a settled round. Transient errors retain the current phase;
three consecutive failures stop the job for inspection. Recovery steps use
the existing optional-expansion cost guard and stop when that guard cannot
establish an acceptable account budget.

`processed_dates` and `processed_rounds` are accepted progress counters;
`reused_rounds` records reuse of an already stored eligible game source.
X-Labs absence is reported separately from successful measurements. A
prerequisite-expired X-Labs job is not accepted as successful recovery.

Per-round private receipts identify the final source and whether verified
pre-race market coverage was missing. A recovery cannot recreate an
unrecorded pre-race odds history, previous equipment observations or a
contemporaneous AI analysis. Recovered observations keep their actual
capture times and cannot be substituted into a historical blind analysis.
Unavailable provider facts and telemetry remain unknown.

## Bounded operator command

After the reviewed release and separately approved recovery, an operator
can run `node scripts/run-v75-backfill.mjs` with `WORKER_URL`, `ADMIN_TOKEN`,
`V75_START_DATE` and `V75_END_DATE` supplied privately in the environment.
The default start is 2026-11-28 and the default end is the Stockholm date.
Set `V75_RESUME=1` only to resume an inspected failed job.

The command accepts an HTTPS origin, blocks redirects, prints only progress
metadata, and never prints credentials, raw provider bodies or server error
bodies. A run makes at most 120 step requests or runs for eight minutes.
It stops on waiting, busy, failure, a future retry time or completion. It
does not automatically repeat an ambiguous POST after transport failure.
Exit code 0 means completed; 2 means persisted but unfinished; 1 means a
request or validation stopped. Inspect status and rerun the same range to
continue. Do not equate command exit, source capture or job creation with
complete recovered coverage.

## Manual GitHub workflow

After this change is reviewed, merged and deployed through the existing
release workflow, open **Actions → Recover V75 history → Run workflow** and
select **main**. The first date defaults to `2026-11-28`; leaving the last
date blank resolves it once to today's Stockholm date. Leave the internal
continuation counter at `0`. Leave **Resume failed job** off unless an
operator has inspected and resolved the failure that stopped that job.

This uses the repository's existing `secrets.CLOUDFLARE_API_TOKEN` and
`vars.CLOUDFLARE_ACCOUNT_ID`. It does not retrieve the permanent admin secret,
change it, or require it to be configured in GitHub. There is no push, cron
or pull-request trigger for recovery. A merged workflow and deployed schema
do not themselves start a backfill.

Each run verifies the exact latest successful release and live Worker SHA,
runs full QA, and holds the shared production-operation concurrency lock.
It generates a masked 30-minute capability for only this range and the five
V75 recovery route/method pairs. The Worker enforces the expiry, SHA and
range before recovery or usage-budget work can begin. Other admin routes
still require their existing credentials.

Installing a Worker secret changes its active version. Before both credential
installation and revocation, the workflow therefore verifies the deployed
SHA and requires one active version at 100%, equal to the latest uploaded
version. The ordinary Cloudflare secret PUT also refuses an undeployed latest
version server-side. The helper does not deploy an uploaded version, roll
back code, create a missing Worker or retry an uncertain secret write.
Revocation replaces the dedicated capability with an empty JSON object,
then verifies that the former token is rejected twice and checks health.
An inert binding remains; the token is gone. If cleanup is interrupted or
blocked, its fixed expiry still closes access. These checks do not change
the permanent admin credential, app login, live schedule or usage limits.

Each interval makes at most 360 recovery steps and runs for at most ten
minutes. Healthy progress can queue up to eight additional intervals, using
the same resolved dates and the same stored job. Continuation never enables
failed-job resume. Waiting, busy, provider failures, unverifiable responses,
usage limits and ambiguous POST outcomes stop continuation for inspection
or a later manual run. An explicit HTTP 401 may be retried because it was
rejected before dispatch. A successful Actions run is not proof of recovery;
its report must explicitly say **Complete**. An unfinished pause or error fails
the recovery step while cleanup still runs. Healthy bounded progress that
queues a continuation remains successful. The closed aggregate report is
printed in both the Actions log and run summary, with snapshot progress exposed
as a numeric cursor only.

Migration `0074_v75_backfill_reporting.sql` stores private manifests and the
coverage immediately before each round's first normalization. The summary
distinguishes existing races from missing V75 links and counts declared
entries, active-entry results, closing streck observations and all three
payout tiers. X-Labs entry/race coverage is scoped to the expected active
V75 entries, not the broader daily X-Labs job counters. Raw facts, identities
and credential values are neither printed nor uploaded as Actions artifacts.

Baselines persist across retries. Net additions are changes since those
baselines and may include normal concurrent collection; they are not claimed
as writes made exclusively by this job. Discovery and counts remain partial
until the requested range finishes. A job that predates reporting has unknown
original missing counts; the workflow never creates a retrospective baseline.
Absent measurements are reported as absent in D1, not automatically as
provider-confirmed unavailability. Unknown pre-race evidence remains unknown.

### Read-only diagnosis of a paused recovery

Use **Actions → Diagnose V75 recovery pause (read-only)** with the exact
start/end dates of the saved recovery job. A blank end date resolves to
today in Stockholm; for an older paused range, enter that range's original
end date. A missing matching job is reported as missing, not created or
replaced. The workflow also runs after a reviewed merge that changes its
workflow file; ordinary code and release pushes do not trigger it. This
automatic incident check is fixed to `2026-11-28` through `2026-12-08`, the
original paused range, even if the merge occurs on a later date. Manual
dispatch supports other explicitly selected ranges.

Full QA and a live health check against the latest successful release run
before private diagnosis. The shared production-operation lock prevents
overlap with release or recovery workflows. No Worker version is promoted,
no temporary credential is installed, and no data or recovery state changes.

The diagnostic reads only the selected checkpoint and its current snapshot
status using bounded, parameterized SELECT statements. Errors are converted
to fixed categories inside D1. The log and summary contain only sanitized
status, retry timing and snapshot counters, with no raw errors, source IDs,
provider payloads or credentials. An absent journal or unrecognized error
remains unknown. Snapshot journal counts describe that import's recorded
progress; they are not the full-range recovery coverage report.

Use this evidence to determine the next fix or inspected retry. A successful
diagnostic does not mean recovery is complete and does not authorize or
automatically start another import.

## Release and verification

1. Require green QA and review of the exact PR head. Obtain approval to
   merge that PR and activate its production release.
2. The existing reviewed release workflow applies migrations, checks the
   V75 constraints/journal schema, deploys the Worker and verifies the exact
   release SHA, health and private-route authentication. The release marker
   is intentionally unchanged in this feature branch.
3. Verify current V75/V86 calendar collection, complete seven/eight-leg
   normalization and Spel upcoming/build/save behavior against the private
   deployment. Check a preserved historical V85 system as well.
4. With explicit production recovery approval, run the missed date range.
   Continue its persisted checkpoints until completed or a concrete
   provider/coverage issue requires investigation.
5. Review every discovered V75 round for seven linked legs, all active
   entry results, closing distribution, complete final payout tiers,
   recovery receipt and X-Labs completion/unavailability. Report actual
   counts and remaining unavailable evidence; never infer production
   completion from synthetic tests.

Local verification includes populated historical schema upgrades with
foreign keys enabled, synthetic full recovery/retry/idempotency tests,
legacy artifact fingerprint checks, full Worker API tests, and Chromium
checks at six mobile/tablet/desktop widths. Real provider payloads remain
outside this repository. Local browser verification is not a claim that
production data has already been imported.

## Official product references

- [ATG: V75 returns on 28 November](https://www.mynewsdesk.com/se/atg/pressreleases/v75-r-tillbaka-paa-loerdagarna-premiaer-28-november-3467622)
- [ATG: V75 relaunch questions](https://atg-extern.kb.kundo.se/guide/v75-ar-tillbaka-28-november-2026?category=hast)
- [ATG: products and row prices](https://atg-extern.kb.kundo.se/guide/vilka-spelformer-finns-och-hur-hogt-ar-radpriset)
- [ATG: jackpot meaning](https://atg-extern.kb.kundo.se/guide/vad-ar-en-jackpot)

Research and implementation date: 2026-12-08. Future product changes need
new verified rules; do not infer them from the product name alone.

## Recovery timeout correction (migration 0076)

Start Points promotion now handles at most eight unique horse observations per
request with a durable `start_points_cursor`. A partial or interrupted page
is replayed from its last accepted cursor; source/horse uniqueness prevents
duplicate observations, and the source is marked complete only after the final
page. Existing recovery jobs resume from cursor zero for this phase, checking
already saved observations. Normalization performs at most four chunks per
request, and the Actions client reserves time at the end of each run rather
than starting a new sixty-second request too close to its deadline. This
addresses the uncertain transport outcome observed on continuation 3.
