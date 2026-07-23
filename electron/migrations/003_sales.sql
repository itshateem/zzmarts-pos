-- 003_sales.sql — bills, lines, held bills, returns.

CREATE TABLE bill_sequences (
  branch_id INTEGER PRIMARY KEY REFERENCES branches(id),
  next_no   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE sales (
  id             TEXT    PRIMARY KEY,          -- B{branch}-{ULID}
  branch_id      INTEGER NOT NULL REFERENCES branches(id),
  bill_no        TEXT    NOT NULL,             -- display only, never a key
  customer_id    INTEGER,
  user_uid       TEXT    NOT NULL,
  cashier_name   TEXT    NOT NULL,
  subtotal       REAL    NOT NULL,
  discount_total REAL    NOT NULL DEFAULT 0,
  grand_total    REAL    NOT NULL,
  payment_method TEXT    NOT NULL CHECK (payment_method IN ('cash','bank','account')),
  tendered       REAL,
  status         TEXT    NOT NULL DEFAULT 'completed'
                         CHECK (status IN ('completed','void','returned','part_returned')),
  created_at     TEXT    NOT NULL,
  voided_by      TEXT,
  voided_at      TEXT,
  void_reason    TEXT,
  UNIQUE (branch_id, bill_no)
);
CREATE INDEX idx_sales_created ON sales(created_at);
CREATE INDEX idx_sales_branch_day ON sales(branch_id, created_at);

CREATE TABLE sale_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id       TEXT    NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id    INTEGER REFERENCES products(id),
  -- Snapshots: a reprint six months from now must show what the customer
  -- was handed, not what the catalogue says today.
  code_snapshot TEXT    NOT NULL,
  name_snapshot TEXT    NOT NULL,
  qty           REAL    NOT NULL,
  unit_price    REAL    NOT NULL,
  price_tier    TEXT    NOT NULL CHECK (price_tier IN ('retail','wholesale')),
  -- Cost AT SALE TIME. Without this, last year's profit report silently
  -- rewrites itself every time a purchase price moves.
  cost_snapshot REAL,
  line_discount REAL    NOT NULL DEFAULT 0,
  line_total    REAL    NOT NULL
);
CREATE INDEX idx_sale_lines_sale ON sale_lines(sale_id);
CREATE INDEX idx_sale_lines_product ON sale_lines(product_id);

CREATE TABLE held_bills (
  id         TEXT    PRIMARY KEY,
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  user_uid   TEXT    NOT NULL,
  label      TEXT    NOT NULL,
  payload_json TEXT  NOT NULL,
  created_at TEXT    NOT NULL
);

CREATE TABLE sale_returns (
  id               TEXT    PRIMARY KEY,
  original_sale_id TEXT    REFERENCES sales(id),
  branch_id        INTEGER NOT NULL REFERENCES branches(id),
  return_no        TEXT    NOT NULL,
  user_uid         TEXT    NOT NULL,
  reason           TEXT    NOT NULL,
  total            REAL    NOT NULL,
  refund_method    TEXT    NOT NULL CHECK (refund_method IN ('cash','bank','account')),
  created_at       TEXT    NOT NULL,
  UNIQUE (branch_id, return_no)
);

CREATE TABLE sale_return_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id     TEXT    NOT NULL REFERENCES sale_returns(id) ON DELETE CASCADE,
  product_id    INTEGER REFERENCES products(id),
  code_snapshot TEXT    NOT NULL,
  name_snapshot TEXT    NOT NULL,
  qty           REAL    NOT NULL,
  unit_price    REAL    NOT NULL,
  line_total    REAL    NOT NULL
);
