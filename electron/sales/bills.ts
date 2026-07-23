/** Committing a sale. One transaction: bill, lines, stock, audit. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { branchId as makeId, nowIso } from '../core/ids.js';
import * as audit from '../auth/audit.js';
import { post } from '../ledgers/ledger.js';
import type { Session } from '../auth/session.js';
import { allocateBillDiscount, lineTotal, money, resolveTier, totals, type CartLine, type Tier } from './cart.js';

export interface SubmitLine {
  /** Catalogue item. Omit for a custom line such as installation or labour. */
  uid?: string | null;
  qty: number;
  tier: Tier;
  discount: number;
  /**
   * Agreed price, overriding the catalogue. Set when converting a quotation:
   * a quoted price is a promise and must reach the bill unchanged.
   */
  unitPriceOverride?: number | null;
  /** Required for a custom line, ignored otherwise. */
  customCode?: string;
  customName?: string;
}

export interface SubmitInput {
  lines: SubmitLine[];
  billDiscount: number;
  paymentMethod: 'cash' | 'bank' | 'account';
  tendered?: number;
  customerId?: number | null;
}

export interface SavedSale {
  id: string;
  billNo: string;
  total: number;
  change: number;
  createdAt: string;
  /** Items sold beyond recorded stock. The sale still completes. */
  oversold: OversoldNote[];
}

export interface OversoldNote {
  code: string;
  name: string;
  available: number;
  sold: number;
}

/** Per-branch, gap-free, and display-only. Never used as a foreign key —
 *  four branches each counting from 1 would collide instantly. */
function nextBillNo(db: Db, branch: number): string {
  db.prepare(
    'INSERT INTO bill_sequences (branch_id, next_no) VALUES (?, 1) ON CONFLICT(branch_id) DO NOTHING',
  ).run(branch);
  const row = db.prepare('SELECT next_no FROM bill_sequences WHERE branch_id = ?').get(branch) as {
    next_no: number;
  };
  db.prepare('UPDATE bill_sequences SET next_no = next_no + 1 WHERE branch_id = ?').run(branch);
  return `B${branch}-${String(row.next_no).padStart(6, '0')}`;
}

export function submitSale(
  db: Db,
  input: SubmitInput,
  session: Session,
  branch: number,
): SavedSale {
  if (input.lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');

  return db.transaction(() => {
    // Prices are re-read and re-checked here. Whatever the renderer sent is
    // treated as a request, never as a price — the guardrails in cart.ts are
    // applied again on the trusted side before anything is written.
    const priced: CartLine[] = [];
    const productIds: Array<number | null> = [];
    const costs: Array<number | null> = [];
    const oversold: OversoldNote[] = [];

    for (const requested of input.lines) {
      // Custom lines — installation, labour, cable runs — have no catalogue
      // entry, so no stock moves and no cost is known.
      if (!requested.uid) {
        const name = requested.customName?.trim();
        if (!name) throw new AppError('INVALID_INPUT', 'A custom line needs a description.');
        const price = requested.unitPriceOverride;
        if (price === null || price === undefined || !Number.isFinite(price) || price < 0) {
          throw new AppError('INVALID_INPUT', `Enter a price for "${name}".`);
        }
        const grossCustom = money(requested.qty * price);
        priced.push({
          uid: '', code: requested.customCode?.trim() || 'CUSTOM', name,
          qty: requested.qty, tier: requested.tier, unitPrice: price,
          discount: Math.min(Math.max(requested.discount, 0), grossCustom),
        });
        productIds.push(null);
        costs.push(null);
        continue;
      }

      const product = db
        .prepare(
          `SELECT p.id, p.uid, p.code, p.name, p.cost, p.price_retail, p.price_wholesale,
                  COALESCE(bs.qty, 0) AS qty
             FROM products p
             LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = ?
            WHERE p.uid = ? AND p.active = 1`,
        )
        .get(branch, requested.uid) as
        | {
            id: number;
            uid: string;
            code: string;
            name: string;
            cost: number | null;
            price_retail: number | null;
            price_wholesale: number | null;
            qty: number;
          }
        | undefined;

      if (!product) throw new AppError('NOT_FOUND', 'An item on this bill no longer exists.');

      // An agreed price bypasses tier resolution by design — that is what
      // makes a quotation binding. The guardrails still apply below.
      const override = requested.unitPriceOverride;
      const hasOverride = override !== null && override !== undefined && Number.isFinite(override);

      let unitPrice: number;
      if (hasOverride) {
        if (override < 0) throw new AppError('INVALID_INPUT', 'A price cannot be negative.');
        // A salesperson may not agree a loss-making price unaided. An admin
        // may. The refusal never quotes the cost, which they cannot see.
        if (session.role !== 'admin' && product.cost && product.cost > 0 && override < product.cost) {
          throw new AppError('FORBIDDEN', `${product.code} cannot be sold at that price. Ask an admin.`);
        }
        unitPrice = override;
      } else {
        const resolved = resolveTier(
          {
            uid: product.uid,
            code: product.code,
            name: product.name,
            priceRetail: product.price_retail,
            priceWholesale: product.price_wholesale,
            cost: product.cost,
            qty: product.qty,
          },
          requested.tier,
          session.role,
        );
        if (!resolved.allowed) throw new AppError('FORBIDDEN', resolved.reason);
        unitPrice = resolved.price;
      }

      // Selling more than the recorded count is allowed: the item is in the
      // customer's hand and refusing the sale would be absurd. But it must
      // never pass silently — an unremarked negative quantity makes every
      // downstream stock report untrustworthy. Record it, surface it at the
      // till, and let the branch reconcile with a stock-take.
      if (requested.qty > product.qty) {
        oversold.push({
          code: product.code,
          name: product.name,
          available: product.qty,
          sold: requested.qty,
        });
      }

      const gross = money(requested.qty * unitPrice);
      priced.push({
        uid: product.uid,
        code: product.code,
        name: product.name,
        qty: requested.qty,
        tier: requested.tier,
        unitPrice,
        discount: Math.min(Math.max(requested.discount, 0), gross),
      });
      productIds.push(product.id);
      costs.push(product.cost);
    }

    const summary = totals(priced, input.billDiscount);
    const spread = allocateBillDiscount(priced, summary.billDiscount);

    const id = makeId(branch);
    const billNo = nextBillNo(db, branch);
    const now = nowIso();

    db.prepare(
      `INSERT INTO sales (id, branch_id, bill_no, customer_id, user_uid, cashier_name,
                          subtotal, discount_total, grand_total, payment_method, tendered, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, branch, billNo, input.customerId ?? null, session.userUid, session.displayName,
      summary.subtotal, summary.discountTotal, summary.total,
      input.paymentMethod, input.tendered ?? null, now,
    );

    const insertLine = db.prepare(
      `INSERT INTO sale_lines (sale_id, product_id, code_snapshot, name_snapshot, qty,
                               unit_price, price_tier, cost_snapshot, line_discount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const takeStock = db.prepare(
      `UPDATE branch_stock SET qty = qty - ?, updated_at = ? WHERE product_id = ? AND branch_id = ?`,
    );

    priced.forEach((line, i) => {
      const discount = money(line.discount + spread[i]);
      insertLine.run(
        id, productIds[i], line.code, line.name, line.qty, line.unitPrice, line.tier,
        costs[i], discount, money(lineTotal(line) - spread[i]),
      );
      // Custom lines have no catalogue entry, so nothing to deduct.
      if (productIds[i] !== null) takeStock.run(line.qty, now, productIds[i], branch);
    });

    // A sale on account is a debt, not a payment. Without this entry the
    // goods leave the shop and nothing records that anyone owes for them.
    if (input.paymentMethod === 'account') {
      if (!input.customerId) {
        throw new AppError('INVALID_INPUT', 'Choose the customer this bill goes on account for.');
      }
      post(db, {
        partyId: input.customerId,
        branchId: branch,
        refType: 'sale',
        refId: id,
        narration: `Bill ${billNo}`,
        debit: summary.total,
        userUid: session.userUid,
        at: now,
      });
    }

    audit.record(db, session, {
      entity: 'sale',
      entityId: id,
      action: 'create',
      after: { billNo, total: summary.total, lines: priced.length, method: input.paymentMethod },
    });

    // A separate audit entry, so "which sales drove this branch negative?"
    // is one query rather than a reconstruction.
    if (oversold.length) {
      audit.record(db, session, {
        entity: 'stock',
        entityId: id,
        action: 'oversold',
        after: { billNo, branchId: branch, items: oversold },
      });
    }

    const change =
      input.paymentMethod === 'cash' && input.tendered !== undefined
        ? money(Math.max(input.tendered - summary.total, 0))
        : 0;

    return { id, billNo, total: summary.total, change, createdAt: now, oversold };
  })();
}

export interface SaleDetail {
  sale: Record<string, unknown>;
  lines: Array<Record<string, unknown>>;
}

export function getSale(db: Db, id: string): SaleDetail {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id) as Record<string, unknown>;
  if (!sale) throw new AppError('NOT_FOUND', 'That bill no longer exists.');
  const lines = db
    .prepare('SELECT * FROM sale_lines WHERE sale_id = ? ORDER BY id')
    .all(id) as Array<Record<string, unknown>>;
  return { sale, lines };
}
