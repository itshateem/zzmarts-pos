-- 006_discounts_quotations.sql — reusable discount schemes, quotations.

CREATE TABLE discount_schemes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  kind       TEXT    NOT NULL CHECK (kind IN ('percent','flat')),
  scope      TEXT    NOT NULL CHECK (scope IN ('item','bill')),
  value      REAL    NOT NULL CHECK (value > 0),
  -- Optional window. NULL on either end means open-ended.
  starts_on  TEXT,
  ends_on    TEXT,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  rev        INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL,
  updated_by TEXT,
  -- A percentage over 100 turns a sale into a refund.
  CHECK (kind <> 'percent' OR value <= 100),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);

CREATE TABLE quotations (
  id            TEXT    PRIMARY KEY,
  branch_id     INTEGER NOT NULL REFERENCES branches(id),
  quote_no      TEXT    NOT NULL,
  party_id      INTEGER REFERENCES parties(id),
  customer_name TEXT    NOT NULL DEFAULT '',
  customer_phone TEXT   NOT NULL DEFAULT '',
  user_uid      TEXT    NOT NULL,
  subtotal      REAL    NOT NULL DEFAULT 0,
  discount_total REAL   NOT NULL DEFAULT 0,
  total         REAL    NOT NULL DEFAULT 0,
  valid_until   TEXT,
  status        TEXT    NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','sent','accepted','expired','converted','declined')),
  converted_sale_id TEXT REFERENCES sales(id),
  note          TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  UNIQUE (branch_id, quote_no)
);
CREATE INDEX idx_quotations_status ON quotations(branch_id, status, created_at);

CREATE TABLE quotation_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id  TEXT    NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id    INTEGER REFERENCES products(id),
  code_snapshot TEXT    NOT NULL,
  name_snapshot TEXT    NOT NULL,
  qty           REAL    NOT NULL CHECK (qty > 0),
  -- The price quoted, frozen. What happens when the catalogue moves on is
  -- decided explicitly at conversion, never silently.
  unit_price    REAL    NOT NULL,
  price_tier    TEXT    NOT NULL CHECK (price_tier IN ('retail','wholesale')),
  line_discount REAL    NOT NULL DEFAULT 0,
  line_total    REAL    NOT NULL
);
CREATE INDEX idx_quotation_lines ON quotation_lines(quotation_id);

CREATE TABLE quote_sequences (
  branch_id INTEGER PRIMARY KEY REFERENCES branches(id),
  next_no   INTEGER NOT NULL DEFAULT 1
);
