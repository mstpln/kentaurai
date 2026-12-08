-- Existing jobs have no trustworthy original before-normalization inventory.
ALTER TABLE v75_backfill_jobs ADD COLUMN reporting_version TEXT;

-- Private immutable identities and before coverage; only aggregate counts leave
-- the Worker. A round can be absent when its baseline is recorded, so its ID
-- deliberately does not reference game_rounds.
CREATE TABLE v75_backfill_report_rounds (
  job_id TEXT NOT NULL REFERENCES v75_backfill_jobs(id),
  game_round_id TEXT NOT NULL,
  source_record_id TEXT NOT NULL REFERENCES source_records(id),
  baseline_at TEXT NOT NULL,
  baseline_known INTEGER NOT NULL CHECK(baseline_known IN (0,1)),
  manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json)),
  before_json TEXT NOT NULL CHECK(json_valid(before_json)),
  accepted_at TEXT,
  PRIMARY KEY(job_id, game_round_id)
);
