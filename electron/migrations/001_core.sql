-- 001_core.sql — branches, users, audit, settings.
-- Phase 1 scope. Catalogue and transaction tables arrive in 002.
-- Forward-only. Never edit an applied migration; add a new one.

CREATE TABLE branches (
  id          INTEGER PRIMARY KEY,
  code        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  address     TEXT    NOT NULL DEFAULT '',
  phone       TEXT    NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at  TEXT    NOT NULL
);

CREATE TABLE users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  uid            TEXT    NOT NULL UNIQUE,
  username       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  display_name   TEXT    NOT NULL,
  password_hash  TEXT    NOT NULL,
  role           TEXT    NOT NULL CHECK (role IN ('admin','salesperson')),
  branch_id      INTEGER NOT NULL REFERENCES branches(id),
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL,
  updated_by     TEXT,
  rev            INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_users_branch ON users(branch_id) WHERE active = 1;

-- Append-only. No UPDATE or DELETE path exists in application code.
CREATE TABLE audit_log (
  id          TEXT    PRIMARY KEY,
  user_uid    TEXT,
  username    TEXT,
  branch_id   INTEGER,
  entity      TEXT    NOT NULL,
  entity_id   TEXT,
  action      TEXT    NOT NULL,
  before_json TEXT,
  after_json  TEXT,
  created_at  TEXT    NOT NULL
);
CREATE INDEX idx_audit_created ON audit_log(created_at);
CREATE INDEX idx_audit_entity  ON audit_log(entity, entity_id);

CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Failed login attempts, for lockout and for the security audit trail.
CREATE TABLE login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  ok         INTEGER NOT NULL CHECK (ok IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_login_attempts ON login_attempts(username, created_at);
