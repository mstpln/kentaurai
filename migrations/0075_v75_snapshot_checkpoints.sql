-- Existing jobs retain their phase, source, normalization cursor and facts.
-- A paused snapshot import starts at zero and verifies any partial prior writes.
ALTER TABLE v75_backfill_jobs ADD COLUMN snapshot_cursor INTEGER NOT NULL DEFAULT 0
  CHECK (typeof(snapshot_cursor)='integer' AND snapshot_cursor>=0);
ALTER TABLE v75_backfill_jobs ADD COLUMN snapshot_counts_json TEXT NOT NULL
  DEFAULT '{"horseProfiles":0,"horseStats":0,"horseRecords":0,"personStats":0,"skippedUnmapped":0}'
  CHECK (json_valid(snapshot_counts_json));
