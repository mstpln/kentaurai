-- Extend three leaf-table CHECK constraints to allow GS75 while copying
-- all saved V75/V85/V86 systems, payouts and horse statistics unchanged.
-- Extend supported products without repricing or rewriting historical records.
-- Replacement tables retain column order, constraints, IDs and timestamps.
-- These leaf tables have no incoming foreign keys; migrations run transactionally.


CREATE TABLE game_round_final_results_gs75 (
  game_round_id TEXT PRIMARY KEY REFERENCES game_rounds(id) ON DELETE CASCADE,
  game_type TEXT NOT NULL CHECK (game_type IN ('V75','V85','V86','GS75')),
  source_record_id TEXT NOT NULL REFERENCES source_records(id),
  captured_at TEXT NOT NULL,
  status TEXT NOT NULL,
  turnover_raw INTEGER,
  turnover_sek REAL,
  system_count INTEGER,
  payouts_json TEXT NOT NULL CHECK (json_valid(payouts_json)),
  highest_payout_level INTEGER,
  highest_payout_raw INTEGER,
  highest_payout_sek REAL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO game_round_final_results_gs75 SELECT * FROM game_round_final_results;
DROP TABLE game_round_final_results;
ALTER TABLE game_round_final_results_gs75 RENAME TO game_round_final_results;


CREATE INDEX IF NOT EXISTS idx_game_round_final_results_source
  ON game_round_final_results(source_record_id);

CREATE INDEX IF NOT EXISTS idx_game_round_final_results_payout
  ON game_round_final_results(highest_payout_sek, game_type);

CREATE TABLE external_horse_stat_snapshots_gs75 (
  id TEXT PRIMARY KEY,
  horse_id TEXT NOT NULL REFERENCES horses(id),
  race_entry_id TEXT REFERENCES race_entries(id),
  game_round_id TEXT REFERENCES game_rounds(id),
  context_type TEXT NOT NULL CHECK(context_type IN (
    'all_starts','current_track','season','v75','v85','v86','gs75','lead','balance','wagon'
  )),
  context_key TEXT,
  context_label TEXT NOT NULL,
  starts INTEGER CHECK(starts IS NULL OR starts >= 0),
  wins INTEGER CHECK(wins IS NULL OR wins >= 0),
  seconds INTEGER CHECK(seconds IS NULL OR seconds >= 0),
  thirds INTEGER CHECK(thirds IS NULL OR thirds >= 0),
  win_rate_percent REAL CHECK(win_rate_percent IS NULL OR (win_rate_percent >= 0 AND win_rate_percent <= 100)),
  roi_percent REAL,
  observed_at TEXT NOT NULL,
  source_record_id TEXT NOT NULL REFERENCES source_records(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_record_id, horse_id, race_entry_id, context_type, context_key)
);
INSERT INTO external_horse_stat_snapshots_gs75 SELECT * FROM external_horse_stat_snapshots;
DROP TABLE external_horse_stat_snapshots;
ALTER TABLE external_horse_stat_snapshots_gs75 RENAME TO external_horse_stat_snapshots;


CREATE INDEX IF NOT EXISTS idx_external_horse_stats_horse_context_time
  ON external_horse_stat_snapshots(horse_id, context_type, context_key, observed_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_external_horse_stats_round
  ON external_horse_stat_snapshots(game_round_id, horse_id, observed_at DESC);

CREATE TABLE travdata_manual_systems_gs75 (
  id TEXT PRIMARY KEY,
  game_round_id TEXT NOT NULL REFERENCES game_rounds(id),
  game_type TEXT NOT NULL CHECK(game_type IN ('V75','V85','V86','GS75')),
  system_name TEXT NOT NULL,
  selections_json TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK(row_count > 0),
  stake_sek REAL NOT NULL CHECK(stake_sek >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  settlement_state TEXT NOT NULL DEFAULT 'pending'
    CHECK(settlement_state IN ('pending','settled','manual_review')),
  next_check_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  payout_sek REAL,
  net_sek REAL,
  correct_legs INTEGER,
  winner_numbers_json TEXT,
  settled_at TEXT,
  review_reason TEXT
);
INSERT INTO travdata_manual_systems_gs75 SELECT * FROM travdata_manual_systems;
DROP TABLE travdata_manual_systems;
ALTER TABLE travdata_manual_systems_gs75 RENAME TO travdata_manual_systems;


CREATE INDEX IF NOT EXISTS idx_travdata_manual_systems_round
  ON travdata_manual_systems(game_round_id, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_travdata_manual_systems_unsettled
  ON travdata_manual_systems(settlement_state, created_at)
  WHERE deleted_at IS NULL AND settlement_state = 'pending';


DROP INDEX IF EXISTS idx_source_records_live_game_pending;
CREATE INDEX idx_source_records_live_game_pending
  ON source_records(quality_status,
    (CASE WHEN substr(external_id,1,10)='game:GS75_' THEN substr(external_id,11,10) ELSE substr(external_id,10,10) END),
    fetched_at DESC,id DESC)
  WHERE source_type='official_provider'
    AND quality_status IN ('captured_unmapped','captured_source_gap')
    AND (substr(external_id,1,9) IN ('game:V75_','game:V86_') OR substr(external_id,1,10)='game:GS75_');

-- Do not automatically classify GS75 as V75/STL higher-prize race scope.
