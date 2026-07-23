/**
 * Quotations. Draft, share, convert to a sale.
 *
 * The hard part is conversion. A quotation is a promise made on a date; the
 * catalogue moves on. Items get deactivated, costs rise, stock runs out. The
 * quoted price is honoured — that is the whole point of quoting — but every
 * difference is surfaced before the sale is written, never after.
 */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { branchId as makeId, nowIso } from '../core/ids.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type Status = 'draft' | 'sent' | 'accepted' | 'expired' | 'converted' | 'declined';

export interface QuoteLineInput {
  /** Omit for a custom line — installation, labour, a cable run. */
  productUid?: string | null;
  qty: number;
  tier: 'retail' | 'wholesale';
  discount?: number;
  /**
   * Agreed price. When absent the catalogue price for the tier is used as a
   * starting point; when present it wins. Quotations are negotiated, so the
   * price is a decision, not a lookup.
   */
  unitPrice?: number | null;
  customCode?: string;
  customName?: string;
}

export interface QuoteInput {
  customerName?: string;
  customerPhone?: string;
  partyUid?: string;
  validUntil?: string;
  note?: string;
  lines: QuoteLineInput[];
}

export interface QuoteView {
  id: string;
  quoteNo: string;
  customerName: string;
  customerPhone: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  validUntil: string | null;
  status: Status;
  note: string;
  createdAt: string;
  lines: Array<{
    code: string;
    name: string;
    qty: number;
    unitPrice: number;
    tier: 'retail' | 'wholesale';
    discount: number;
    lineTotal: number;
  }>;
}

function nextQuoteNo(db: Db, branch: number): string {
  db.prepare('INSERT INTO quote_sequences (branch_id, next_no) VALUES (?, 1) ON CONFLICT(branch_id) DO NOTHING').run(branch);
  const row = db.prepare('SELECT next_no FROM quote_sequences WHERE branch_id = ?').get(branch) as { next_no: number };
  db.prepare('UPDATE quote_sequences SET next_no = next_no + 1 WHERE branch_id = ?').run(branch);
  return `Q${branch}-${String(row.next_no).padStart(5, '0')}`;
}

export function createQuote(db: Db, input: QuoteInput, session: Session, branch: number): QuoteView {
  if (input.lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');

  return db.transaction(() => {
    const id = makeId(branch);
    const quoteNo = nextQuoteNo(db, branch);
    const now = nowIso();

    let party: number | null = null;
    if (input.partyUid) {
      const row = db.prepare('SELECT id FROM parties WHERE uid = ?').get(input.partyUid) as { id: number } | undefined;
      party = row?.id ?? null;
    }

    db.prepare(
      `INSERT INTO quotations (id, branch_id, quote_no, party_id, customer_name, customer_phone,
                               user_uid, valid_until, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, branch, quoteNo, party, input.customerName?.trim() ?? '', input.customerPhone?.trim() ?? '',
          session.userUid, input.validUntil ?? null, input.note?.trim() ?? '', now, now);

    let subtotal = 0;
    let discountTotal = 0;

    for (const line of input.lines) {
      const agreed = line.unitPrice;
      const hasAgreed = agreed !== null && agreed !== undefined && Number.isFinite(agreed);
      if (hasAgreed && agreed < 0) throw new AppError('INVALID_INPUT', 'A price cannot be negative.');

      let productId: number | null = null;
      let code: string;
      let name: string;
      let price: number;

      if (!line.productUid) {
        // Custom line. Common on quotations for this trade: installation,
        // labour, cabling — things that are not stock and never will be.
        name = line.customName?.trim() ?? '';
        if (!name) throw new AppError('INVALID_INPUT', 'A custom line needs a description.');
        if (!hasAgreed) throw new AppError('INVALID_INPUT', `Enter a price for "${name}".`);
        code = line.customCode?.trim() || 'CUSTOM';
        price = agreed as number;
      } else {
        const product = db
          .prepare('SELECT id, code, name, price_retail, price_wholesale FROM products WHERE uid = ? AND active = 1')
          .get(line.productUid) as
          | { id: number; code: string; name: string; price_retail: number | null; price_wholesale: number | null }
          | undefined;
        if (!product) throw new AppError('NOT_FOUND', 'An item on this quotation no longer exists.');

        productId = product.id;
        code = product.code;
        name = product.name;

        const catalogue = line.tier === 'wholesale' ? product.price_wholesale : product.price_retail;
        if (hasAgreed) {
          price = agreed as number;
        } else {
          // No agreed price and none in the catalogue: nothing to quote from.
          if (!catalogue || catalogue <= 0) {
            throw new AppError('INVALID_INPUT', `${code} has no ${line.tier} price. Type the price you are quoting.`);
          }
          price = catalogue;
        }
      }

      const gross = round2(line.qty * price);
      const discount = round2(Math.min(Math.max(line.discount ?? 0, 0), gross));
      subtotal = round2(subtotal + gross);
      discountTotal = round2(discountTotal + discount);

      db.prepare(
        `INSERT INTO quotation_lines (quotation_id, product_id, code_snapshot, name_snapshot,
                                      qty, unit_price, price_tier, line_discount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, productId, code, name, line.qty, price, line.tier, discount, round2(gross - discount));
    }

    db.prepare('UPDATE quotations SET subtotal = ?, discount_total = ?, total = ? WHERE id = ?')
      .run(subtotal, discountTotal, round2(subtotal - discountTotal), id);

    audit.record(db, session, { entity: 'quotation', entityId: id, action: 'create', after: { quoteNo, total: round2(subtotal - discountTotal) } });
    return getQuote(db, id);
  })();
}

export function getQuote(db: Db, id: string): QuoteView {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id) as Record<string, string | number | null> | undefined;
  if (!q) throw new AppError('NOT_FOUND', 'That quotation no longer exists.');

  const lines = db.prepare('SELECT * FROM quotation_lines WHERE quotation_id = ? ORDER BY id').all(id) as Array<
    Record<string, string | number>
  >;

  return {
    id: String(q.id), quoteNo: String(q.quote_no),
    customerName: String(q.customer_name), customerPhone: String(q.customer_phone),
    subtotal: Number(q.subtotal), discountTotal: Number(q.discount_total), total: Number(q.total),
    validUntil: q.valid_until === null ? null : String(q.valid_until),
    status: String(q.status) as Status, note: String(q.note), createdAt: String(q.created_at),
    lines: lines.map((l) => ({
      code: String(l.code_snapshot), name: String(l.name_snapshot), qty: Number(l.qty),
      unitPrice: Number(l.unit_price), tier: String(l.price_tier) as 'retail' | 'wholesale',
      discount: Number(l.line_discount), lineTotal: Number(l.line_total),
    })),
  };
}

export function listQuotes(db: Db, branch: number, status?: Status): QuoteView[] {
  const rows = db
    .prepare(
      `SELECT id FROM quotations WHERE branch_id = ? ${status ? 'AND status = ?' : ''}
        ORDER BY created_at DESC LIMIT 100`,
    )
    .all(...(status ? [branch, status] : [branch])) as Array<{ id: string }>;
  return rows.map((r) => getQuote(db, r.id));
}

export function setStatus(db: Db, id: string, status: Status, session: Session): void {
  const info = db
    .prepare("UPDATE quotations SET status = ?, updated_at = ? WHERE id = ? AND status != 'converted'")
    .run(status, nowIso(), id);
  if (info.changes === 0) {
    throw new AppError('CONFLICT', 'That quotation is missing, or already converted to a sale.');
  }
  audit.record(db, session, { entity: 'quotation', entityId: id, action: `status_${status}` });
}

/** Marks quotations past their validity date. Run on app start. */
export function expireOverdue(db: Db, today = new Date().toISOString().slice(0, 10)): number {
  return db
    .prepare(
      `UPDATE quotations SET status = 'expired', updated_at = ?
        WHERE valid_until IS NOT NULL AND valid_until < ?
          AND status IN ('draft','sent')`,
    )
    .run(nowIso(), today).changes;
}

// Conversion lives in its own module; re-exported so callers need one import.
export { checkConversion, convertToSale, type ConversionCheck, type ConversionIssue } from './convert.js';
