-- Explicit, resumable recovery. No scheduler or production work is started by migration.
CREATE TABLE v75_backfill_jobs (
  id TEXT PRIMARY KEY,
  start_date TEXT NOT NULL CHECK(start_date >= '2026-11-28'),
  end_date TEXT NOT NULL CHECK(end_date >= start_date),
  next_date TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT 'calendar'
    CHECK(phase IN ('calendar','game','normalize','start_points','snapshots','finalize','settle','xlabs','advance')),
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','failed')),
  calendar_source_record_id TEXT REFERENCES source_records(id),
  game_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(game_ids_json)),
  next_game_index INTEGER NOT NULL DEFAULT 0 CHECK(next_game_index >= 0),
  game_source_record_id TEXT REFERENCES source_records(id),
  game_source_reused INTEGER NOT NULL DEFAULT 0 CHECK(game_source_reused IN (0,1)),
  refresh_game INTEGER NOT NULL DEFAULT 0 CHECK(refresh_game IN (0,1)),
  normalize_cursor INTEGER NOT NULL DEFAULT 0 CHECK(normalize_cursor >= 0),
  xlabs_job_id TEXT REFERENCES xlabs_backfill_jobs(id),
  processed_dates INTEGER NOT NULL DEFAULT 0,
  processed_rounds INTEGER NOT NULL DEFAULT 0,
  reused_rounds INTEGER NOT NULL DEFAULT 0,
  xlabs_unavailable_races INTEGER NOT NULL DEFAULT 0,
  xlabs_unavailable_dates INTEGER NOT NULL DEFAULT 0,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_check_at TEXT,
  lease_token TEXT,
  lease_until TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);

-- Overlapping ranges cannot concurrently normalize the same recovery-owned source.
CREATE UNIQUE INDEX idx_v75_backfill_one_running ON v75_backfill_jobs((1)) WHERE status='running';

CREATE TABLE v75_backfill_rounds (
  game_round_id TEXT PRIMARY KEY REFERENCES game_rounds(id),
  job_id TEXT NOT NULL REFERENCES v75_backfill_jobs(id),
  source_record_id TEXT NOT NULL REFERENCES source_records(id),
  recovered_at TEXT NOT NULL,
  missing_pre_race_history INTEGER NOT NULL DEFAULT 1 CHECK(missing_pre_race_history IN (0,1))
);
CREATE INDEX idx_v75_backfill_rounds_job ON v75_backfill_rounds(job_id, game_round_id);
