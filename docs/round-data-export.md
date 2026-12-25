# Standalone AI round-data export

From Spel → Kommande, open a live V75, V86 or GS75 round and choose the
neutral **Exportera** button alongside the back button. Confirm in the dialog; cancelling does not start any database reads. Confirmation downloads one
UTF-8 JSON file for the entire round, not just the selected leg. Upload the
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
totals. Track and race-prior comparison populations are deliberately bounded to the selected track and the last 365 days, with no national comparison scan. Driver/trainer Form uses at most 30 starts within the same 365-day window. Horse-specific stored history remains unrestricted by this population window. The directly comparable lane-ladder group is explicitly separated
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
Statements are serialized to prevent a burst of queued reads. Missing
usage metadata fails closed. Limits: advisory log at over 250,000 reads;
stop over 1,000,000 reads, at most 900 statements, 45 seconds, 20 MiB JSON.
An individual statement can overshoot the read ceiling. These are
per-request safeguards, not an account-wide spending cap. The existing
rate-limit binding is reused with a separate constant key (8/minute under
the current configured binding), in addition to isolate-local single-flight
and 30-second start cooldown. Neither is a global distributed hard cap.
No partially generated file is returned on errors. Logs report counts,
duration and status, not racing payloads. The production cost must still
be confirmed by an explicitly approved controlled export; local SQLite
reports returned rows, not Cloudflare's actual scanned rows.

Large files should be read programmatically and analyzed one leg at a time
by the receiving assistant. The exact file size depends on stored evidence
and market snapshot coverage.
