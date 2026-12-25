# Standalone AI round-data export

From Spel → Kommande, open a live V75, V86 or GS75 round and choose the
neutral **Exportera** button alongside the back button. Confirm in the dialog; cancelling does not start any database reads. An indeterminate progress bar is displayed while the server gathers the data; once the exact uncompressed byte count arrives in the response, the bar tracks actual received bytes. A completed round is automatically downloaded as one UTF-8 JSON file, not just the selected leg. An incomplete collection is explicitly marked as not ready for AI analysis; no automatic download is offered. A deliberate manual partial-file download or explicitly labelled diagnostic share remains possible without repeating any requests; neither is an AI-ready file. Every file has its export UTC timestamp (including milliseconds) in the filename so it cannot be confused with a previous attempt for the same round. The result dialog displays the exact filename and received byte size; incomplete exports also display their first unsuccessful section, sanitized failure reason, read/statement counts, elapsed time and overload retry count. These fields use the existing response, never extra database queries. The completed result shows the expected Downloads location. The PWA cannot verify the browser/Android download manager's actual save result or destination. If a browser blocks the automatic attempt, the visible **Ladda ner igen** link reuses the same in-memory Blob under a fresh user gesture. **Dela fil** uses the native Web Share file capability only if that browser supports this JSON file. Closing the dialog releases the Blob URL after a short grace period for the download; it is not cached, persisted or re-exported. Errors are displayed in the dialog, and a mismatched/empty transfer is not downloaded. Upload the
file to the analysis assistant; do not share application credentials.
The file contains stored data at the export's server-side cutoff, not a
live refresh. It contains no personal notes, systems, editorial signals,
interviews or external horse statistics. Synthetic previews are explicitly
marked; standalone demo cards do not expose this action.

## Contract

`kentaurai-round-data-export-v1` is a standalone read-only data contract,
not a Step 1 lock, external-analysis registration or system.
`sports.legs` contains current facts, all start entries including scratches,
cutoff-safe historical aggregates and selected individual starts, the
existing performance, equipment, person, race-prior and X-Labs features,
Form, and contextual track and position statistics. Track context is shared
by `track_context_id`. Prior-year official snapshot statistics and actual
start points are included where available. Unknown values remain null.
Prior-year stored-history aggregates are not official complete career
totals. Track, race-prior and X-Labs comparison populations are deliberately bounded to the selected track and the last 365 days, with no national comparison scan. X-Labs population diagnostics and backoff are labelled as track-local, not national; full horse-specific telemetry remains available. Driver/trainer Form uses at most 30 starts within the same 365-day window. Horse-specific stored history remains unrestricted by this population window. The directly comparable lane-ladder group is explicitly separated
from other/unclassified races, which can include unrecognized ladder races.
The driver's historical-market-adjusted Form is in `market`; the
result-only driver Form is in `sports`. Market snapshots are linked via
`race_entry_id`, with first/latest observations and history. The
`player_profile` contains interpretation preferences, not system rules.
One file is not a technically blinded analysis; analyze sports first.

Evidence metrics retain their `value` inline. For any object with
`evidence_ref`, look up that zero-based index in `evidence_catalog`;
the field order is `reading_guide.evidence_envelope.fields`. This is a
lossless encoding of the known evidence envelope metadata and avoids
repeating identical metadata across hundreds of metrics. All additional
metric fields remain named. Provenance source_refs with catalog_indices resolve zero-based indices in source_ref_catalog; the original ref objects are retained once.

## Cost and security

One authenticated same-origin GET with an explicit export header, only after explicit confirmation, no client
polling/retry. No additional binding, database migration, provider calls,
cache storage, system registration, or D1 writes. Read operations use a
restricted D1 facade; a completed statement's actual D1 metadata counts
against the ceiling and further reads stop immediately when over budget.
Statements are serialized to prevent a burst of queued reads. A documented D1 queue-full overload rejection may retry the same unexecuted statement at most six times across the entire export, with 1 s, 2.5 s, 5 s, 8 s, 12 s and 16 s waits; each attempt counts against the statement and time budgets. An ambiguous quota, rate limit, timeout or unknown error never retries. Missing usage metadata fails closed. Limits: advisory log at over 250,000 reads;
stop over 4,000,000 reads, at most 900 statements, 180 seconds, 20 MiB JSON.
An individual statement can overshoot the read ceiling. These are
per-request safeguards, not an account-wide spending cap. The existing
rate-limit binding is reused with a separate constant key (8/minute under
the current configured binding), in addition to isolate-local single-flight
and 30-second start/finish cooldown. Neither is a global distributed hard cap.
The verified current race and start-list observations are mandatory. The standalone export collects market data, official horse and person statistics, history, track/position comparisons and Form before optional advanced models. If later reads cannot complete within the cost or time budget, a valid JSON file is returned with `collection.status=limited`, each section status, and a timestamped `-begransad.json` filename, with `collection.analysis_ready=false`. Completed files have `collection.analysis_ready=true`; missing individual source facts are still explicit unknowns. No truncated JSON or silent missing data is returned. Read-only and missing usage metadata failures remain fail-closed. Logs report counts,
duration and status, not racing payloads. The per-export budget is an application-level guard, not a Cloudflare plan or platform quota change. Local SQLite reports returned rows, not Cloudflare's actual scanned rows; a fixed native Worker preview test checks the actual production D1 binding and completeness before promotion.

Official observations are read through the entity index. Standalone exports
try a recent, timezone-safe indexed slice and fall back to the exact full
as-of lookup for unresolved entities. Horse Form field queries are divided
into smaller race batches. Official horse snapshots and related ID-scoped
queries materialize the requested entities first and use existing lookup
indexes to avoid national scans; no scoring or historical evidence is omitted.
Standalone collection combines typed entity observation selectors into indexed JSON-parameter queries, with exact fallback. Horse Form shares historical field rows across legs only for the same fixed cutoff. Failures report a sanitized collection stage and reason, including a distinct invocation limit, D1 overload, daily quota or rate limit, without raw SQL or source records. Collection metadata includes metered rows, statements and elapsed time.

Large files should be read programmatically and analyzed one leg at a time
by the receiving assistant. The exact file size depends on stored evidence
and market snapshot coverage.

A release explicitly marked `round_export_verify=required` temporarily enables a deployment-bound, 15-minute aggregate-only verification of the fixed Solvalla V75 round on 2026-12-26. It exercises normal app authentication and the real deployed export handler; the internal session never leaves the Worker. It uses exactly one export invocation, the unchanged export meter, and one indexed round lookup. It verifies all 17 sections, coverage counts, zero writes and the complete byte stream, and fails release verification if any section is incomplete. No raw file or credential is returned or logged. An unmarked release or expired capability cannot authorize verification.

The production 26 December V75 verification completed at 113.791 s with three D1 overload retries, 2,597,326 rows read, and zero writes. Only the application's wall-clock deadline is extended from 120 to 180 seconds, with a matching 210-second browser/release timeout and six globally bounded queue-full retries. This is not a Cloudflare plan, CPU limit, row budget or statement-budget increase; successful statements are still never retried, and each retry attempt counts against the same 900-statement ceiling.
