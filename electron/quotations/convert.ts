/**
 * Turning a quotation into a sale.
 *
 * A quotation is a promise made on a date; by the time the customer agrees,
 * the catalogue has moved on. This module decides what blocks and what merely
 * warns, and carries the quoted price through to the bill unchanged.
 */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { nowIso } from '../core/ids.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';
import { submitSale, type SavedSale } from '../sales/bills.js';
import { getQuote, type QuoteView } from './quotations.js';

export interface ConversionIssue {
  code: string;
  kind: 'missing' | 'price_changed' | 'short_stock' | 'below_cost';
  detail: string;
}

export interface ConversionCheck {
  quote: QuoteView;
  issues: ConversionIssue[];
  blocked: boolean;
}

/**
 * Dry run before converting. Never writes.
 *
 * `missing` blocks — an item that no longer exists cannot be sold. Everything
 * else is surfaced and the cashier decides, because a quoted price is a
 * promise and honouring it is usually the right business call even at a
 * thinner margin.
 */
export function checkConversion(db: Db, id: string, isAdmin: boolean): ConversionCheck {
  const quote = getQuote(db, id);
  const issues: ConversionIssue[] = [];
  let blocked = false;

  const rows = db.prepare('SELECT * FROM quotation_lines WHERE quotation_id = ? ORDER BY id').all(id) as Array<
    Record<string, string | number>
  >;

  for (const line of rows) {
    if (line.product_id === null) continue; // custom line: nothing to check
    const product = db
      .prepare(
        `SELECT p.id, p.code, p.active, p.cost, p.price_retail, p.price_wholesale,
                COALESCE(bs.qty, 0) AS qty
           FROM products p
           LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = (SELECT branch_id FROM quotations WHERE id = ?)
          WHERE p.id = ?`,
      )
      .get(id, line.product_id) as
      | { id: number; code: string; active: number; cost: number | null; price_retail: number | null; price_wholesale: number | null; qty: number }
      | undefined;

    const code = String(line.code_snapshot);

    if (!product || product.active !== 1) {
      issues.push({ code, kind: 'missing', detail: 'No longer in the catalogue. Remove it or re-quote.' });
      blocked = true;
      continue;
    }

    const current = line.price_tier === 'wholesale' ? product.price_wholesale : product.price_retail;
    const quoted = Number(line.unit_price);
    if (current !== null && Math.abs(current - quoted) > 0.005) {
      issues.push({
        code,
        kind: 'price_changed',
        detail: `Quoted ${quoted}, now ${current}. The quoted price will be honoured.`,
      });
    }

    if (Number(line.qty) > product.qty) {
      issues.push({ code, kind: 'short_stock', detail: `${product.qty} in stock, ${line.qty} quoted.` });
    }

    // Only an admin sees cost, so only an admin is told about margin.
    if (isAdmin && product.cost && product.cost > 0 && quoted < product.cost) {
      issues.push({ code, kind: 'below_cost', detail: `Quoted ${quoted} is below the current cost ${product.cost}.` });
    }
  }

  return { quote, issues, blocked };
}

export function convertToSale(
  db: Db,
  id: string,
  paymentMethod: 'cash' | 'bank' | 'account',
  session: Session,
  branch: number,
): SavedSale & { quoteNo: string } {
  return db.transaction(() => {
    const check = checkConversion(db, id, session.role === 'admin');
    if (check.blocked) {
      throw new AppError('CONFLICT', 'Some items on this quotation are no longer available. Edit it before converting.');
    }
    if (check.quote.status === 'converted') {
      throw new AppError('CONFLICT', 'This quotation has already been converted to a sale.');
    }

    const rows = db.prepare('SELECT * FROM quotation_lines WHERE quotation_id = ? ORDER BY id').all(id) as Array<
      Record<string, string | number>
    >;
    const partyRow = db.prepare('SELECT party_id FROM quotations WHERE id = ?').get(id) as { party_id: number | null };

    const sale = submitSale(
      db,
      {
        lines: rows.map((l) => {
          const product =
            l.product_id === null
              ? null
              : (db.prepare('SELECT uid FROM products WHERE id = ?').get(l.product_id) as { uid: string } | undefined);
          return {
            uid: product?.uid ?? null,
            qty: Number(l.qty),
            tier: String(l.price_tier) as 'retail' | 'wholesale',
            discount: Number(l.line_discount),
            // The quoted price is the promise. Passing it explicitly is what
            // stops the sale silently re-pricing from today's catalogue.
            unitPriceOverride: Number(l.unit_price),
            customCode: String(l.code_snapshot),
            customName: String(l.name_snapshot),
          };
        }),
        billDiscount: 0,
        paymentMethod,
        customerId: partyRow.party_id,
      },
      session,
      branch,
    );

    db.prepare("UPDATE quotations SET status = 'converted', converted_sale_id = ?, updated_at = ? WHERE id = ?")
      .run(sale.id, nowIso(), id);

    audit.record(db, session, {
      entity: 'quotation', entityId: id, action: 'convert',
      after: { quoteNo: check.quote.quoteNo, saleId: sale.id, billNo: sale.billNo },
    });

    return { ...sale, quoteNo: check.quote.quoteNo };
  })();
}

