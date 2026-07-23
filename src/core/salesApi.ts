import { call } from './api.js';
import type { Product } from './inventoryApi.js';

export type Tier = 'retail' | 'wholesale';

export interface SubmitLine {
  uid: string;
  qty: number;
  tier: Tier;
  discount: number;
  /** Agreed price at the till. Null uses the catalogue price for the tier. */
  unitPriceOverride?: number | null;
}

export interface SaleResult {
  id: string;
  billNo: string;
  total: number;
  change: number;
  printed: boolean;
  printMessage: string;
  preview: string;
  oversold: Array<{ code: string; name: string; available: number; sold: number }>;
}

export const sales = {
  submit: (
    lines: SubmitLine[],
    billDiscount: number,
    paymentMethod: 'cash' | 'bank' | 'account',
    tendered?: number,
  ) => call<SaleResult>('sales:submit', { lines, billDiscount, paymentMethod, tendered }),
  reprint: (id: string) =>
    call<{ printed: boolean; printMessage: string; preview: string }>('sales:reprint', { id }),
  hold: (label: string, payload: unknown) => call<{ id: string }>('sales:hold', { label, payload }),
  held: () => call<Array<{ id: string; label: string; created_at: string }>>('sales:held'),
  resume: (id: string) => call<unknown>('sales:resume', { id }),
  today: () => call<{ count: number; total: number }>('sales:today'),
};

export type { Product };
