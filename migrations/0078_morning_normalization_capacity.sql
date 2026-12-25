-- Small, durable counters. No racing facts or source timestamps are changed.
CREATE TABLE morning_normalization_daily (
  day TEXT PRIMARY KEY,
  promotion_pages INTEGER NOT NULL DEFAULT 0 CHECK(promotion_pages BETWEEN 0 AND 384),
  batches INTEGER NOT NULL DEFAULT 0 CHECK(batches BETWEEN 0 AND 96),
  rows_read INTEGER NOT NULL DEFAULT 0 CHECK(rows_read >= 0),
  rows_written INTEGER NOT NULL DEFAULT 0 CHECK(rows_written >= 0),
  reserved_reads INTEGER NOT NULL DEFAULT 0 CHECK(reserved_reads >= 0),
  reserved_writes INTEGER NOT NULL DEFAULT 0 CHECK(reserved_writes >= 0),
  completed_sources INTEGER NOT NULL DEFAULT 0,
  source_gaps INTEGER NOT NULL DEFAULT 0,
  last_slot TEXT,
  analytics_rechecked INTEGER NOT NULL DEFAULT 0,
  analytics_expansion_allowed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  stop_reason TEXT,
  promotion_reason TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE morning_normalization_lease (
  id INTEGER PRIMARY KEY CHECK(id=1),
  token TEXT NOT NULL,
  until_at TEXT NOT NULL
);
CREATE TABLE morning_capture_receipts (
  day TEXT NOT NULL,
  game_id TEXT NOT NULL,
  source_record_id TEXT NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
  fetched_at TEXT NOT NULL,
  coverage_json TEXT,
  PRIMARY KEY(day,game_id)
);
CREATE TABLE scheduled_provider_guard (
  provider TEXT PRIMARY KEY CHECK(provider IN ('official','xlabs')),
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0 CHECK(requests >= 0),
  cooldown_until TEXT,
  lease_token TEXT,
  lease_until TEXT
);

CREATE TABLE morning_promotion_progress (
  source_record_id TEXT NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('start_points','snapshots')),
  cursor INTEGER NOT NULL DEFAULT 0 CHECK(cursor >= 0),
  counts_json TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(source_record_id,kind)
);
