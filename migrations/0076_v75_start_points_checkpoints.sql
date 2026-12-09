-- Preserve existing V75 recovery jobs and their accepted source and phase.
-- Old interrupted Start Points work restarts at cursor zero and reuses rows
-- protected by the unique (horse_id, source_record_id) constraint.
ALTER TABLE v75_backfill_jobs ADD COLUMN start_points_cursor INTEGER NOT NULL DEFAULT 0
  CHECK (typeof(start_points_cursor)='integer' AND start_points_cursor>=0);
CREATE INDEX IF NOT EXISTS idx_horse_start_points_source
  ON horse_start_points(source_record_id);
