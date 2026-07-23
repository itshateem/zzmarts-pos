-- 004_ledgers.sql — parties, one unified ledger, payments, purchases.

CREATE TABLE parties (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT    NOT NULL UNIQUE,
  kind       TEXT    NOT NULL CHECK (kind IN ('customer','supplier')),
  name       TEXT    NOT NULL,
  phone      TEXT    NOT NULL DEFAULT '',
  address    TEXT    NOT NULL DEFAULT '',
  -- A dealer defaults to wholesale so nobody has to remember to switch tier.
  default_tier TEXT  NOT NULL DEFAULT 'retail' CHECK (default_tier IN ('retail','wholesale')),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  rev        INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL,
  updated_by TEXT,
  UNIQUE (kind, name COLLATE NOCASE)
);
CREATE INDEX idx_parties_kind ON parties(kind) WHERE active = 1;

-- ONE ledger for customers and suppliers alike — the khata model.
--
-- SIGN CONVENTION, applied identically to both:
--   debit  = moves the balance in OUR favour (they owe us more)
--   credit = moves it against us (we owe them more)
--
--   balance = SUM(debit) - SUM(credit)
--     positive -> the party owes us      (a customer with an unpaid bill)
--     negative -> we owe the party       (a supplier awaiting payment)
--
-- Balance is NEVER stored. A stored balance drifts out of step the first
-- time a sync merge replays entries out of order.
CREATE TABLE ledger_entries (
  id         TEXT    PRIMARY KEY,
  -- Local insertion order. A statement's running-balance column is only
  -- meaningful if the rows are ordered stably; relying on the id happening
  -- to be time-sortable makes correctness incidental rather than guaranteed.
  -- Ordering is (created_at, seq): chronological across branches after a
  -- sync merge, deterministic within one.
  seq        INTEGER NOT NULL,
  party_id   INTEGER NOT NULL REFERENCES parties(id),
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  ref_type   TEXT    NOT NULL CHECK (ref_type IN
               ('opening','sale','sale_return','purchase','purchase_return','payment','adjustment')),
  ref_id     TEXT,
  narration  TEXT    NOT NULL DEFAULT '',
  debit      REAL    NOT NULL DEFAULT 0 CHECK (debit  >= 0),
  credit     REAL    NOT NULL DEFAULT 0 CHECK (credit >= 0),
  user_uid   TEXT,
  created_at TEXT    NOT NULL,
  -- Exactly one side carries a value. Both, or neither, is a coding error,
  -- and the database refuses it rather than quietly corrupting a balance.
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX idx_ledger_party ON ledger_entries(party_id, created_at, seq);
CREATE TABLE ledger_seq (n INTEGER NOT NULL);
INSERT INTO ledger_seq (n) VALUES (0);
CREATE INDEX idx_ledger_ref ON ledger_entries(ref_type, ref_id);

CREATE TABLE payments (
  id         TEXT    PRIMARY KEY,
  branch_id  INTEGER NOT NULL REFERENCES branches(id),
  party_id   INTEGER NOT NULL REFERENCES parties(id),
  direction  TEXT    NOT NULL CHECK (direction IN ('in','out')),
  method     TEXT    NOT NULL CHECK (method IN ('cash','bank')),
  amount     REAL    NOT NULL CHECK (amount > 0),
  reference  TEXT    NOT NULL DEFAULT '',
  user_uid   TEXT    NOT NULL,
  created_at TEXT    NOT NULL
);
CREATE INDEX idx_payments_day ON payments(branch_id, created_at);

CREATE TABLE purchases (
  id          TEXT    PRIMARY KEY,
  branch_id   INTEGER NOT NULL REFERENCES branches(id),
  party_id    INTEGER NOT NULL REFERENCES parties(id),
  invoice_no  TEXT    NOT NULL DEFAULT '',
  total       REAL    NOT NULL,
  user_uid    TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);
CREATE INDEX idx_purchases_party ON purchases(party_id, created_at);

CREATE TABLE purchase_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id TEXT    NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  code_snapshot TEXT  NOT NULL,
  qty         REAL    NOT NULL CHECK (qty > 0),
  unit_cost   REAL    NOT NULL CHECK (unit_cost >= 0),
  line_total  REAL    NOT NULL
);

CREATE TABLE purchase_returns (
  id          TEXT    PRIMARY KEY,
  purchase_id TEXT    REFERENCES purchases(id),
  branch_id   INTEGER NOT NULL REFERENCES branches(id),
  party_id    INTEGER NOT NULL REFERENCES parties(id),
  reason      TEXT    NOT NULL,
  total       REAL    NOT NULL,
  user_uid    TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);

CREATE TABLE purchase_return_lines (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id TEXT    NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  code_snapshot TEXT NOT NULL,
  qty       REAL    NOT NULL CHECK (qty > 0),
  unit_cost REAL    NOT NULL,
  line_total REAL   NOT NULL
);

-- Day-end cash count. Expected is recomputed on read, never trusted from
-- the row, so a later correction to a sale flows through automatically.
CREATE TABLE day_ends (
  id           TEXT    PRIMARY KEY,
  branch_id    INTEGER NOT NULL REFERENCES branches(id),
  business_day TEXT    NOT NULL,
  opening_float REAL   NOT NULL DEFAULT 0,
  counted_cash REAL    NOT NULL,
  expected_cash REAL   NOT NULL,
  variance     REAL    NOT NULL,
  note         TEXT    NOT NULL DEFAULT '',
  user_uid     TEXT    NOT NULL,
  created_at   TEXT    NOT NULL,
  UNIQUE (branch_id, business_day)
);

-- Sales on account need a customer. Added here rather than in 003 so the
-- foreign key can point at the parties table.
CREATE INDEX idx_sales_customer ON sales(customer_id) WHERE customer_id IS NOT NULL;
