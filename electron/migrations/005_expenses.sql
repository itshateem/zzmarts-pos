-- 005_expenses.sql — categorised branch expenses, feeding net profit.

CREATE TABLE expense_categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  updated_at TEXT    NOT NULL
);

CREATE TABLE expenses (
  id          TEXT    PRIMARY KEY,
  branch_id   INTEGER NOT NULL REFERENCES branches(id),
  category_id INTEGER NOT NULL REFERENCES expense_categories(id),
  amount      REAL    NOT NULL CHECK (amount > 0),
  -- Cash expenses leave the drawer and must appear in the day-end count.
  method      TEXT    NOT NULL CHECK (method IN ('cash','bank')),
  note        TEXT    NOT NULL DEFAULT '',
  spent_on    TEXT    NOT NULL,          -- business day, YYYY-MM-DD
  user_uid    TEXT    NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at  TEXT    NOT NULL
);
CREATE INDEX idx_expenses_day ON expenses(branch_id, spent_on);
CREATE INDEX idx_expenses_category ON expenses(category_id, spent_on);

INSERT INTO expense_categories (uid, name, updated_at) VALUES
  ('EXPCAT00000000000000000001', 'Rent',            datetime('now')),
  ('EXPCAT00000000000000000002', 'Electricity',     datetime('now')),
  ('EXPCAT00000000000000000003', 'Salaries',        datetime('now')),
  ('EXPCAT00000000000000000004', 'Transport',       datetime('now')),
  ('EXPCAT00000000000000000005', 'Packing & supplies', datetime('now')),
  ('EXPCAT00000000000000000006', 'Repairs',         datetime('now')),
  ('EXPCAT00000000000000000007', 'Tea & refreshments', datetime('now')),
  ('EXPCAT00000000000000000008', 'Miscellaneous',   datetime('now'));
