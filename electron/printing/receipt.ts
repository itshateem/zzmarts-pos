/** Turns a completed sale into printable bytes. */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { EscPos, COLUMNS_80MM } from './escpos.js';
import { render, fallbackReceipt, type Tokens, type LineTokens } from './template.js';

export interface ReceiptLine {
  name: string;
  code: string;
  qty: number;
  unitPrice: number;
  discount: number;
  lineTotal: number;
}

export interface ReceiptData {
  templateName: 'Sale' | 'SaleReturn';
  company: string;
  address1: string;
  address2: string;
  phone: string;
  billNo: string;
  originalBill?: string;
  date: string;
  time: string;
  branch: string;
  cashier: string;
  customer?: string;
  reason?: string;
  lines: ReceiptLine[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: string;
  tendered?: number;
  change?: number;
}

const pkr = (value: number): string =>
  value.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function buildTokens(data: ReceiptData): { tokens: Tokens; items: LineTokens[] } {
  return {
    tokens: {
      LOGO: '',
      COMPANY: data.company,
      ADDRESS1: data.address1,
      ADDRESS2: data.address2,
      PHONE: data.phone,
      BILL_NO: data.billNo,
      ORIGINAL_BILL: data.originalBill ?? '',
      DATE: data.date,
      TIME: data.time,
      BRANCH: data.branch,
      CASHIER: data.cashier,
      CUSTOMER: data.customer ?? '',
      REASON: data.reason ?? '',
      ITEM_COUNT: data.lines.reduce((sum, l) => sum + l.qty, 0),
      SUBTOTAL: pkr(data.subtotal),
      DISCOUNT: pkr(data.discount),
      TOTAL: pkr(data.total),
      PAYMENT_METHOD: data.paymentMethod,
      TENDERED: data.tendered === undefined ? '' : pkr(data.tendered),
      CHANGE: data.change === undefined ? '' : pkr(data.change),
    },
    items: data.lines.map((l) => ({
      NAME: l.name,
      CODE: l.code,
      QTY: String(l.qty),
      PRICE: pkr(l.unitPrice),
      LINE_DISCOUNT: pkr(l.discount),
      LINE_TOTAL: pkr(l.lineTotal),
    })),
  };
}

export interface RenderedReceipt {
  lines: string[];
  bytes: Buffer;
  unknownTokens: string[];
  usedFallback: boolean;
}

/**
 * Templates are read from disk on every print, not cached, so an Admin can
 * edit Sale.txt and see the change on the next receipt without restarting.
 * A print is a few times a minute; the read is free at that rate.
 */
export function renderReceipt(
  data: ReceiptData,
  templateDir: string,
  width = COLUMNS_80MM,
  logo?: { bitmap: Uint8Array; width: number; height: number },
): RenderedReceipt {
  const { tokens, items } = buildTokens(data);
  const path = join(templateDir, `${data.templateName}.txt`);

  let lines: string[];
  let unknown: string[] = [];
  let usedFallback = false;

  try {
    if (!existsSync(path)) throw new Error(`Template missing: ${path}`);
    const result = render(readFileSync(path, 'utf8'), { width, tokens, items });
    lines = result.lines;
    unknown = result.unknown;
  } catch (error) {
    // A broken template must never block a sale. Print something correct
    // and plain, and let the Admin find the problem later.
    console.error('[printing] falling back to built-in receipt:', error);
    lines = fallbackReceipt({ width, tokens, items });
    usedFallback = true;
  }

  const printer = new EscPos().init();
  if (logo) {
    printer.align('center').raster(logo.bitmap, logo.width, logo.height).align('left');
  }
  printer.lines(lines).cut();

  return { lines, bytes: printer.toBuffer(), unknownTokens: unknown, usedFallback };
}
