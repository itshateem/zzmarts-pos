-- 007_sync.sql — outbox, idempotent merge state, and the triggers that fill them.

CREATE TABLE outbox (
  id         TEXT    PRIMARY KEY,
  seq        INTEGER NOT NULL,
  entity     TEXT    NOT NULL,
  entity_id  TEXT    NOT NULL,
  op         TEXT    NOT NULL CHECK (op IN ('insert','update')),
  payload    TEXT    NOT NULL,
  created_at TEXT    NOT NULL,
  batched_at TEXT,
  batch_file TEXT
);
CREATE INDEX idx_outbox_pending ON outbox(batched_at) WHERE batched_at IS NULL;

CREATE TABLE outbox_seq (n INTEGER NOT NULL);
INSERT INTO outbox_seq (n) VALUES (0);

-- Every record ever merged, so replaying a batch twice is a no-op.
CREATE TABLE seen_records (
  record_id  TEXT PRIMARY KEY,
  branch_id  INTEGER NOT NULL,
  entity     TEXT NOT NULL,
  merged_at  TEXT NOT NULL
);

CREATE TABLE sync_state (
  branch_id       INTEGER PRIMARY KEY,
  last_batch_read TEXT,
  last_seen_at    TEXT,
  last_heartbeat  TEXT
);

CREATE TABLE sync_files (
  path      TEXT PRIMARY KEY,
  branch_id INTEGER NOT NULL,
  read_at   TEXT NOT NULL,
  records   INTEGER NOT NULL
);

--
-- Triggers, not hand-written enqueue calls.
--
-- Every mutation must reach the outbox inside the same transaction that wrote
-- it, or a branch can commit a sale that never syncs. Relying on each module
-- to remember an enqueue() means one forgotten call silently loses data on one
-- branch only, which is close to undiagnosable. A trigger cannot be forgotten.
--
CREATE TRIGGER sync_sales_insert AFTER INSERT ON sales BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'sale', NEW.id, 'insert',
    json_object('id',NEW.id,'branch_id',NEW.branch_id,'bill_no',NEW.bill_no,
      'customer_id',NEW.customer_id,'user_uid',NEW.user_uid,'cashier_name',NEW.cashier_name,
      'subtotal',NEW.subtotal,'discount_total',NEW.discount_total,'grand_total',NEW.grand_total,
      'payment_method',NEW.payment_method,'tendered',NEW.tendered,'status',NEW.status,
      'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_sale_lines_insert AFTER INSERT ON sale_lines BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'sale_line',
    NEW.sale_id || ':' || NEW.id, 'insert',
    json_object('sale_id',NEW.sale_id,'code_snapshot',NEW.code_snapshot,
      'name_snapshot',NEW.name_snapshot,'qty',NEW.qty,'unit_price',NEW.unit_price,
      'price_tier',NEW.price_tier,'cost_snapshot',NEW.cost_snapshot,
      'line_discount',NEW.line_discount,'line_total',NEW.line_total),
    datetime('now'));
END;

CREATE TRIGGER sync_payments_insert AFTER INSERT ON payments BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'payment', NEW.id, 'insert',
    json_object('id',NEW.id,'branch_id',NEW.branch_id,'party_id',NEW.party_id,
      'direction',NEW.direction,'method',NEW.method,'amount',NEW.amount,
      'reference',NEW.reference,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_ledger_insert AFTER INSERT ON ledger_entries BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'ledger_entry', NEW.id, 'insert',
    json_object('id',NEW.id,'party_id',NEW.party_id,'branch_id',NEW.branch_id,
      'ref_type',NEW.ref_type,'ref_id',NEW.ref_id,'narration',NEW.narration,
      'debit',NEW.debit,'credit',NEW.credit,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_expenses_insert AFTER INSERT ON expenses BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'expense', NEW.id, 'insert',
    json_object('id',NEW.id,'branch_id',NEW.branch_id,'category_id',NEW.category_id,
      'amount',NEW.amount,'method',NEW.method,'note',NEW.note,'spent_on',NEW.spent_on,
      'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_adjustments_insert AFTER INSERT ON stock_adjustments BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'stock_adjustment', NEW.id, 'insert',
    json_object('id',NEW.id,'product_id',NEW.product_id,'branch_id',NEW.branch_id,
      'delta',NEW.delta,'reason',NEW.reason,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

-- Master data carries `rev`, so both insert and update are captured.
CREATE TRIGGER sync_products_insert AFTER INSERT ON products BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'product', NEW.uid, 'insert',
    json_object('uid',NEW.uid,'code',NEW.code,'legacy_code',NEW.legacy_code,'name',NEW.name,
      'brand',NEW.brand,'cost',NEW.cost,'price_retail',NEW.price_retail,
      'price_wholesale',NEW.price_wholesale,'active',NEW.active,'rev',NEW.rev,
      'updated_at',NEW.updated_at,'updated_by',NEW.updated_by,'updated_branch',NEW.updated_branch),
    datetime('now'));
END;

CREATE TRIGGER sync_products_update AFTER UPDATE OF
  code, name, cost, price_retail, price_wholesale, active, category_id ON products BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'product', NEW.uid, 'update',
    json_object('uid',NEW.uid,'code',NEW.code,'legacy_code',NEW.legacy_code,'name',NEW.name,
      'brand',NEW.brand,'cost',NEW.cost,'price_retail',NEW.price_retail,
      'price_wholesale',NEW.price_wholesale,'active',NEW.active,'rev',NEW.rev,
      'updated_at',NEW.updated_at,'updated_by',NEW.updated_by,'updated_branch',NEW.updated_branch),
    datetime('now'));
END;

CREATE TRIGGER sync_parties_insert AFTER INSERT ON parties BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'party', NEW.uid, 'insert',
    json_object('uid',NEW.uid,'kind',NEW.kind,'name',NEW.name,'phone',NEW.phone,
      'address',NEW.address,'default_tier',NEW.default_tier,'active',NEW.active,
      'rev',NEW.rev,'updated_at',NEW.updated_at),
    datetime('now'));
END;
