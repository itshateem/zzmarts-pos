-- 009_backups.sql — a record of every backup and restore.

CREATE TABLE backup_runs (
  id           TEXT    PRIMARY KEY,
  branch_id    INTEGER NOT NULL,
  kind         TEXT    NOT NULL CHECK (kind IN ('scheduled','manual','pre_restore')),
  file_name    TEXT    NOT NULL,
  local_path   TEXT    NOT NULL,
  drive_path   TEXT,
  bytes        INTEGER NOT NULL,
  -- A backup that has not been opened and checked is a hope, not a backup.
  verified     INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  verify_note  TEXT    NOT NULL DEFAULT '',
  user_uid     TEXT,
  created_at   TEXT    NOT NULL
);
CREATE INDEX idx_backup_created ON backup_runs(created_at DESC);

CREATE TABLE restore_runs (
  id            TEXT    PRIMARY KEY,
  branch_id     INTEGER NOT NULL,
  from_file     TEXT    NOT NULL,
  safety_backup TEXT    NOT NULL,
  user_uid      TEXT    NOT NULL,
  created_at    TEXT    NOT NULL
);
