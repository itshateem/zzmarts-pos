-- 008_sync_fixes.sql
--
-- Two faults found by running a real two-branch sync, not by reading the code.
--
-- 1. ECHO LOOP. Merging another branch's records fired this laptop's own
--    triggers, so merged rows re-entered the local outbox and would be
--    re-broadcast as if they originated here. Left alone, four branches
--    ping-pong the same sale forever and every report inflates.
--
-- 2. INVISIBLE STOCK. Sales sync as facts, but the stock deduction that
--    follows is a local side effect that never left the branch. A combined
--    stock report silently omitted every other branch's quantities.

-- A flag the triggers consult. Set while merging, cleared afterwards.
CREATE TABLE sync_control (applying INTEGER NOT NULL DEFAULT 0);
INSERT INTO sync_control (applying) VALUES (0);

-- Rebuild every trigger with the guard.
DROP TRIGGER sync_sales_insert;
DROP TRIGGER sync_sale_lines_insert;
DROP TRIGGER sync_payments_insert;
DROP TRIGGER sync_ledger_insert;
DROP TRIGGER sync_expenses_insert;
DROP TRIGGER sync_adjustments_insert;
DROP TRIGGER sync_products_insert;
DROP TRIGGER sync_products_update;
DROP TRIGGER sync_parties_insert;

CREATE TRIGGER sync_sales_insert AFTER INSERT ON sales
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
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

CREATE TRIGGER sync_sale_lines_insert AFTER INSERT ON sale_lines
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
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

CREATE TRIGGER sync_payments_insert AFTER INSERT ON payments
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'payment', NEW.id, 'insert',
    json_object('id',NEW.id,'branch_id',NEW.branch_id,'party_id',NEW.party_id,
      'direction',NEW.direction,'method',NEW.method,'amount',NEW.amount,
      'reference',NEW.reference,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_ledger_insert AFTER INSERT ON ledger_entries
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'ledger_entry', NEW.id, 'insert',
    json_object('id',NEW.id,'party_id',NEW.party_id,'branch_id',NEW.branch_id,
      'ref_type',NEW.ref_type,'ref_id',NEW.ref_id,'narration',NEW.narration,
      'debit',NEW.debit,'credit',NEW.credit,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_expenses_insert AFTER INSERT ON expenses
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'expense', NEW.id, 'insert',
    json_object('id',NEW.id,'branch_id',NEW.branch_id,'category_id',NEW.category_id,
      'amount',NEW.amount,'method',NEW.method,'note',NEW.note,'spent_on',NEW.spent_on,
      'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_adjustments_insert AFTER INSERT ON stock_adjustments
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'stock_adjustment', NEW.id, 'insert',
    json_object('id',NEW.id,'product_id',NEW.product_id,'branch_id',NEW.branch_id,
      'delta',NEW.delta,'reason',NEW.reason,'user_uid',NEW.user_uid,'created_at',NEW.created_at),
    datetime('now'));
END;

CREATE TRIGGER sync_products_insert AFTER INSERT ON products
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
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
  code, name, cost, price_retail, price_wholesale, active, category_id ON products
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'product', NEW.uid, 'update',
    json_object('uid',NEW.uid,'code',NEW.code,'legacy_code',NEW.legacy_code,'name',NEW.name,
      'brand',NEW.brand,'cost',NEW.cost,'price_retail',NEW.price_retail,
      'price_wholesale',NEW.price_wholesale,'active',NEW.active,'rev',NEW.rev,
      'updated_at',NEW.updated_at,'updated_by',NEW.updated_by,'updated_branch',NEW.updated_branch),
    datetime('now'));
END;

CREATE TRIGGER sync_parties_insert AFTER INSERT ON parties
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'party', NEW.uid, 'insert',
    json_object('uid',NEW.uid,'kind',NEW.kind,'name',NEW.name,'phone',NEW.phone,
      'address',NEW.address,'default_tier',NEW.default_tier,'active',NEW.active,
      'rev',NEW.rev,'updated_at',NEW.updated_at),
    datetime('now'));
END;

--
-- Stock now syncs as a per-branch value.
--
-- Safe precisely because the key is (product_id, branch_id) and only the
-- owning branch ever writes its own row. Branch 1 receiving Branch 2's row
-- cannot touch Branch 1's. This is not last-write-wins; there is no contest.
--
CREATE TRIGGER sync_stock_insert AFTER INSERT ON branch_stock
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'branch_stock',
    NEW.branch_id || ':' || NEW.product_id, 'update',
    json_object('branch_id',NEW.branch_id,'product_uid',
      (SELECT uid FROM products WHERE id = NEW.product_id),
      'qty',NEW.qty,'updated_at',NEW.updated_at),
    datetime('now'));
END;

CREATE TRIGGER sync_stock_update AFTER UPDATE OF qty ON branch_stock
WHEN (SELECT applying FROM sync_control) = 0 BEGIN
  UPDATE outbox_seq SET n = n + 1;
  INSERT INTO outbox (id, seq, entity, entity_id, op, payload, created_at)
  VALUES (lower(hex(randomblob(16))), (SELECT n FROM outbox_seq), 'branch_stock',
    NEW.branch_id || ':' || NEW.product_id, 'update',
    json_object('branch_id',NEW.branch_id,'product_uid',
      (SELECT uid FROM products WHERE id = NEW.product_id),
      'qty',NEW.qty,'updated_at',NEW.updated_at),
    datetime('now'));
END;
