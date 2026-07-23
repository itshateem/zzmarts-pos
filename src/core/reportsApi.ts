import { call } from './api.js';

export interface Period { from: string; to: string }

export interface SalesSummary {
  bills: number; items: number; gross: number; discounts: number; net: number;
  byMethod: Array<{ method: string; bills: number; total: number }>;
}
export interface ProfitReport {
  revenue: number; costOfGoods: number; grossProfit: number; grossMarginPct: number;
  expenses: number; netProfit: number; linesMissingCost: number;
}
export interface TrendPoint { day: string; bills: number; net: number }
export interface TopProduct { code: string; name: string; qty: number; revenue: number }
export interface CategorySlice { category: string; revenue: number; qty: number }
export interface BranchRow { branchId: number; branch: string; bills: number; net: number; expenses: number }
export interface ExpenseRow {
  id: string; category: string; amount: number; method: 'cash' | 'bank';
  note: string; spent_on: string; cashier: string | null; approved_by: string | null;
}

export const reports = {
  sales: (p: Period) => call<SalesSummary>('reports:sales', p),
  profit: (p: Period) => call<ProfitReport>('reports:profit', p),
  trend: (p: Period) => call<TrendPoint[]>('reports:trend', p),
  top: (p: Period) => call<TopProduct[]>('reports:topProducts', p),
  byCategory: (p: Period) => call<CategorySlice[]>('reports:byCategory', p),
  branches: (p: Period) => call<BranchRow[]>('reports:branches', p),
  exportTo: (kind: 'sales' | 'stock' | 'expenses', p: Period) =>
    call<{ saved: string } | null>('reports:export', { kind, ...p }),
};

export const expenses = {
  list: (p: Period) => call<ExpenseRow[]>('expenses:list', p),
  categories: () => call<Array<{ id: number; name: string }>>('expenses:categories'),
  record: (categoryId: number, amount: number, method: 'cash' | 'bank', note = '') =>
    call<{ id: string }>('expenses:record', { categoryId, amount, method, note }),
};

/** Last n days as an inclusive period, both ends local dates. */
export function lastDays(n: number): Period {
  const to = new Date();
  const from = new Date(to.getTime() - (n - 1) * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}
