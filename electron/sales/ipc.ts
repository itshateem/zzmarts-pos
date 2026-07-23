/** Billing IPC surface. */
import { join } from 'node:path';
import { app } from 'electron';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import * as bills from './bills.js';
import * as held from './heldBills.js';
import { renderReceipt, type ReceiptData } from '../printing/receipt.js';
import { printRaw, preview } from '../printing/spoolerWin.js';
import type { AppConfig } from '../core/config.js';
import type { Tier } from './cart.js';

function templateDir(): string {
  // Templates live beside app data so an Admin can edit them without
  // touching the installation, and an update never overwrites their wording.
  return join(app.getPath('userData'), 'templates');
}

function receiptFor(
  detail: bills.SaleDetail,
  config: AppConfig,
  company: { name: string; address1: string; address2: string; phone: string },
): ReceiptData {
  const sale = detail.sale as Record<string, string | number>;
  const created = new Date(String(sale.created_at));
  return {
    templateName: 'Sale',
    company: company.name,
    address1: company.address1,
    address2: company.address2,
    phone: company.phone,
    billNo: String(sale.bill_no),
    date: created.toLocaleDateString('en-GB'),
    time: created.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    branch: config.branchName,
    cashier: String(sale.cashier_name),
    lines: detail.lines.map((l) => ({
      name: String(l.name_snapshot),
      code: String(l.code_snapshot),
      qty: Number(l.qty),
      unitPrice: Number(l.unit_price),
      discount: Number(l.line_discount),
      lineTotal: Number(l.line_total),
    })),
    subtotal: Number(sale.subtotal),
    discount: Number(sale.discount_total),
    total: Number(sale.grand_total),
    paymentMethod: String(sale.payment_method) === 'cash' ? 'Cash' : 'Bank transfer',
    tendered: sale.tendered === null ? undefined : Number(sale.tendered),
  };
}

function companySettings(): { name: string; address1: string; address2: string; phone: string } {
  const db = getDatabase();
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const get = (key: string, fallback: string) => rows.find((r) => r.key === key)?.value ?? fallback;
  return {
    name: get('company.name', 'ZZ MARTS'),
    address1: get('company.address1', ''),
    address2: get('company.address2', ''),
    phone: get('company.phone', ''),
  };
}

export function registerSalesHandlers(config: AppConfig): void {
  const branch = config.branchId;

  defineHandler<bills.SubmitInput, bills.SavedSale & { printed: boolean; printMessage: string; preview: string }>(
    'sales:submit',
    {
      access: 'session',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const lines = Array.isArray(r.lines) ? r.lines : [];
        if (lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');
        const method = r.paymentMethod;
        if (method !== 'cash' && method !== 'bank' && method !== 'account') {
          throw new AppError('INVALID_INPUT', 'Choose how the customer is paying.');
        }
        return {
          lines: lines.map((l) => {
            const line = (l ?? {}) as Record<string, unknown>;
            if (typeof line.uid !== 'string') throw new AppError('INVALID_INPUT', 'Bad item on the bill.');
            const qty = Number(line.qty);
            if (!Number.isFinite(qty) || qty <= 0) throw new AppError('INVALID_INPUT', 'Quantity must be more than zero.');
            return {
              uid: line.uid,
              qty,
              tier: (line.tier === 'wholesale' ? 'wholesale' : 'retail') as Tier,
              discount: Number(line.discount) || 0,
            };
          }),
          billDiscount: Number(r.billDiscount) || 0,
          paymentMethod: method,
          tendered: r.tendered === undefined ? undefined : Number(r.tendered),
          customerId: typeof r.customerId === 'number' ? r.customerId : null,
        };
      },
      handle: async (input, ctx) => {
        const db = getDatabase();
        const saved = bills.submitSale(db, input, ctx.session!, branch);

        // The sale is already committed. Printing is best-effort from here:
        // a jammed printer must never roll back a completed transaction.
        const rendered = renderReceipt(
          receiptFor(bills.getSale(db, saved.id), config, companySettings()),
          templateDir(),
          config.receiptCols,
        );
        const printed = await printRaw(rendered.bytes, config.printerName);
        if (rendered.unknownTokens.length) {
          console.warn('[printing] unknown tokens in Sale.txt:', rendered.unknownTokens.join(', '));
        }

        return {
          ...saved,
          printed: printed.ok,
          printMessage: printed.message,
          preview: preview(rendered.lines, config.receiptCols),
        };
      },
    },
  );

  defineHandler<{ id: string }, { printed: boolean; printMessage: string; preview: string }>(
    'sales:reprint',
    {
      access: 'session',
      parse: (raw) => {
        const id = (raw as Record<string, unknown>)?.id;
        if (typeof id !== 'string') throw new AppError('INVALID_INPUT', 'Which bill?');
        return { id };
      },
      handle: async (input) => {
        const db = getDatabase();
        const rendered = renderReceipt(
          receiptFor(bills.getSale(db, input.id), config, companySettings()),
          templateDir(),
          config.receiptCols,
        );
        const printed = await printRaw(rendered.bytes, config.printerName);
        return {
          printed: printed.ok,
          printMessage: printed.message,
          preview: preview(rendered.lines, config.receiptCols),
        };
      },
    },
  );

  defineHandler<{ label: string; payload: unknown }, { id: string }>('sales:hold', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return { label: typeof r.label === 'string' ? r.label : '', payload: r.payload };
    },
    handle: (input, ctx) => ({
      id: held.holdBill(getDatabase(), branch, ctx.session!, input.label, input.payload),
    }),
  });

  defineHandler<void, ReturnType<typeof held.listHeld>>('sales:held', {
    access: 'session',
    handle: () => held.listHeld(getDatabase(), branch),
  });

  defineHandler<{ id: string }, unknown>('sales:resume', {
    access: 'session',
    parse: (raw) => {
      const id = (raw as Record<string, unknown>)?.id;
      if (typeof id !== 'string') throw new AppError('INVALID_INPUT', 'Which held bill?');
      return { id };
    },
    handle: (input) => held.resumeBill(getDatabase(), input.id),
  });

  defineHandler<void, { count: number; total: number }>('sales:today', {
    access: 'session',
    handle: () => {
      const row = getDatabase()
        .prepare(
          `SELECT COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total FROM sales
            WHERE branch_id = ? AND status != 'void' AND DATE(created_at) = DATE('now','localtime')`,
        )
        .get(branch) as { count: number; total: number };
      return row;
    },
  });
}
