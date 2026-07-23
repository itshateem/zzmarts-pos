/**
 * Supplier purchases. One transaction: stock up, cost updated, supplier
 * credited. A purchase that raised stock without recording the debt would
 * make the shop look richer than it is.
 */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { branchId as makeId, nowIso } from '../core/ids.js';
import { post, round2 } from '../ledgers/ledger.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';

export interface PurchaseLineInput {
  productUid: string;
  qty: number;
  unitCost: number;
}

export interface PurchaseInput {
  partyUid: string;
  invoiceNo?: string;
  lines: PurchaseLineInput[];
  /** Paid immediately, in full or part. The remainder stays on the ledger. */
  paidNow?: number;
  paidMethod?: 'cash' | 'bank';
}

export interface PurchaseResult {
  id: string;
  total: number;
  paid: number;
  outstanding: number;
}

export function recordPurchase(
  db: Db,
  input: PurchaseInput,
  session: Session,
  branch: number,
): PurchaseResult {
  if (input.lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');

  return db.transaction(() => {
    const supplier = db
      .prepare("SELECT id, name FROM parties WHERE uid = ? AND kind = 'supplier' AND active = 1")
      .get(input.partyUid) as { id: number; name: string } | undefined;
    if (!supplier) throw new AppError('NOT_FOUND', 'That supplier no longer exists.');

    const id = makeId(branch);
    const now = nowIso();
    let total = 0;

    const insertLine = db.prepare(
      `INSERT INTO purchase_lines (purchase_id, product_id, code_snapshot, qty, unit_cost, line_total)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const addStock = db.prepare(
      `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(product_id, branch_id) DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at`,
    );
    // Latest purchase cost becomes the product cost. Sale lines snapshot cost
    // at their own moment, so historic profit is untouched by this.
    const setCost = db.prepare(
      'UPDATE products SET cost = ?, updated_at = ?, updated_by = ?, rev = rev + 1 WHERE id = ?',
    );

    db.prepare(
      `INSERT INTO purchases (id, branch_id, party_id, invoice_no, total, user_uid, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
    ).run(id, branch, supplier.id, input.invoiceNo?.trim() ?? '', session.userUid, now);

    for (const line of input.lines) {
      if (line.qty <= 0) throw new AppError('INVALID_INPUT', 'Quantity must be more than zero.');
      if (line.unitCost < 0) throw new AppError('INVALID_INPUT', 'Cost cannot be negative.');

      const product = db.prepare('SELECT id, code FROM products WHERE uid = ? AND active = 1').get(line.productUid) as
        | { id: number; code: string }
        | undefined;
      if (!product) throw new AppError('NOT_FOUND', 'An item on this purchase no longer exists.');

      const lineTotal = round2(line.qty * line.unitCost);
      total = round2(total + lineTotal);

      insertLine.run(id, product.id, product.code, line.qty, line.unitCost, lineTotal);
      addStock.run(product.id, branch, line.qty, now);
      setCost.run(line.unitCost, now, session.userUid, product.id);
    }

    db.prepare('UPDATE purchases SET total = ? WHERE id = ?').run(total, id);

    // We now owe the supplier: credit moves the balance against us.
    post(db, {
      partyId: supplier.id, branchId: branch, refType: 'purchase', refId: id,
      narration: `Purchase ${input.invoiceNo?.trim() || id}`,
      credit: total, userUid: session.userUid, at: now,
    });

    const paid = round2(Math.min(Math.max(input.paidNow ?? 0, 0), total));
    if (paid > 0) {
      const paymentId = makeId(branch);
      db.prepare(
        `INSERT INTO payments (id, branch_id, party_id, direction, method, amount, reference, user_uid, created_at)
         VALUES (?, ?, ?, 'out', ?, ?, ?, ?, ?)`,
      ).run(paymentId, branch, supplier.id, input.paidMethod ?? 'cash', paid, `Against ${id}`, session.userUid, now);

      // Paying reduces what we owe: debit moves the balance back our way.
      post(db, {
        partyId: supplier.id, branchId: branch, refType: 'payment', refId: paymentId,
        narration: `Paid against ${input.invoiceNo?.trim() || id}`,
        debit: paid, userUid: session.userUid, at: now,
      });
    }

    audit.record(db, session, {
      entity: 'purchase', entityId: id, action: 'create',
      after: { supplier: supplier.name, total, paid, lines: input.lines.length },
    });

    return { id, total, paid, outstanding: round2(total - paid) };
  })();
}

export interface PurchaseReturnInput {
  purchaseId?: string;
  partyUid: string;
  reason: string;
  lines: PurchaseLineInput[];
}

export function recordPurchaseReturn(
  db: Db,
  input: PurchaseReturnInput,
  session: Session,
  branch: number,
): { id: string; total: number } {
  if (input.lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');
  if (input.reason.trim().length < 3) throw new AppError('INVALID_INPUT', 'Give a reason for the return.');

  return db.transaction(() => {
    const supplier = db
      .prepare("SELECT id, name FROM parties WHERE uid = ? AND kind = 'supplier'")
      .get(input.partyUid) as { id: number; name: string } | undefined;
    if (!supplier) throw new AppError('NOT_FOUND', 'That supplier no longer exists.');

    const id = makeId(branch);
    const now = nowIso();
    let total = 0;

    db.prepare(
      `INSERT INTO purchase_returns (id, purchase_id, branch_id, party_id, reason, total, user_uid, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(id, input.purchaseId ?? null, branch, supplier.id, input.reason.trim(), session.userUid, now);

    for (const line of input.lines) {
      const product = db.prepare('SELECT id, code FROM products WHERE uid = ?').get(line.productUid) as
        | { id: number; code: string }
        | undefined;
      if (!product) throw new AppError('NOT_FOUND', 'An item on this return no longer exists.');

      const lineTotal = round2(line.qty * line.unitCost);
      total = round2(total + lineTotal);

      db.prepare(
        `INSERT INTO purchase_return_lines (return_id, product_id, code_snapshot, qty, unit_cost, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, product.id, product.code, line.qty, line.unitCost, lineTotal);

      db.prepare(
        'UPDATE branch_stock SET qty = qty - ?, updated_at = ? WHERE product_id = ? AND branch_id = ?',
      ).run(line.qty, now, product.id, branch);
    }

    db.prepare('UPDATE purchase_returns SET total = ? WHERE id = ?').run(total, id);

    // Goods went back, so we owe the supplier less: debit.
    post(db, {
      partyId: supplier.id, branchId: branch, refType: 'purchase_return', refId: id,
      narration: `Return: ${input.reason.trim()}`, debit: total,
      userUid: session.userUid, at: now,
    });

    audit.record(db, session, {
      entity: 'purchase_return', entityId: id, action: 'create',
      after: { supplier: supplier.name, total, reason: input.reason.trim() },
    });

    return { id, total };
  })();
}
