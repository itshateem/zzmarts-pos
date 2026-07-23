-- 002_catalogue.sql — products, categories, per-branch stock, imports.

CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  parent_id  INTEGER REFERENCES categories(id),
  rev        INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT    NOT NULL,
  updated_by TEXT
);

CREATE TABLE products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  uid           TEXT    NOT NULL UNIQUE,
  code          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  -- The original Retalix code, truncated at 20 chars by that system.
  -- Preserved so staff can still find items by the code they have memorised.
  legacy_code   TEXT,
  name          TEXT    NOT NULL,
  description   TEXT    NOT NULL DEFAULT '',
  category_id   INTEGER REFERENCES categories(id),
  brand         TEXT,
  cost          REAL,
  price_retail  REAL,
  -- NULL means "no wholesale price set" and makes the tier unselectable.
  -- 58 items in the legacy export are in this state. See ADR-004.
  price_wholesale REAL,
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  -- Set when the legacy export had no real description (desc == part_no).
  needs_description INTEGER NOT NULL DEFAULT 0 CHECK (needs_description IN (0,1)),
  rev           INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  updated_by    TEXT,
  updated_branch INTEGER
);
CREATE INDEX idx_products_legacy ON products(legacy_code) WHERE legacy_code IS NOT NULL;
CREATE INDEX idx_products_category ON products(category_id);

-- Search index. Rebuilt by reindex; never written to directly.
CREATE VIRTUAL TABLE products_fts USING fts5(
  code, legacy_code, name, brand,
  content='products', content_rowid='id', tokenize='unicode61'
);

-- Quantities are per branch. Products and prices are shared; stock is not.
CREATE TABLE branch_stock (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  qty        REAL    NOT NULL DEFAULT 0,
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (product_id, branch_id)
);

CREATE TABLE stock_adjustments (
  id         TEXT    PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  delta      REAL    NOT NULL,
  reason     TEXT    NOT NULL,
  user_uid   TEXT,
  created_at TEXT    NOT NULL
);
CREATE INDEX idx_adj_product ON stock_adjustments(product_id, created_at);

CREATE TABLE stocktakes (
  id         TEXT    PRIMARY KEY,
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  status     TEXT    NOT NULL CHECK (status IN ('open','closed','abandoned')),
  started_at TEXT    NOT NULL,
  closed_at  TEXT,
  user_uid   TEXT
);

CREATE TABLE stocktake_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  stocktake_id TEXT    NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  system_qty   REAL    NOT NULL,
  counted_qty  REAL,
  UNIQUE (stocktake_id, product_id)
);

-- Reusable column mappings, so the next branch export is one click.
CREATE TABLE import_profiles (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  mapping_json TEXT  NOT NULL,
  created_at TEXT    NOT NULL
);

CREATE TABLE import_runs (
  id           TEXT    PRIMARY KEY,
  branch_id    INTEGER NOT NULL,
  source_name  TEXT    NOT NULL,
  profile_name TEXT,
  rows_read    INTEGER NOT NULL,
  imported     INTEGER NOT NULL,
  updated      INTEGER NOT NULL,
  skipped      INTEGER NOT NULL,
  warnings     INTEGER NOT NULL,
  report_json  TEXT    NOT NULL,
  user_uid     TEXT,
  created_at   TEXT    NOT NULL
);

INSERT INTO categories (uid, name, updated_at)
VALUES ('00000000000000000000000000', 'Uncategorized', datetime('now'));
