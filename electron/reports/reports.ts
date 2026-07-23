/**
 * Report queries.
 *
 * Anything returning cost, margin or profit is reachable only through an
 * admin-gated IPC channel. Redaction alone is not enough here: a profit
 * report with its profit column stripped is not a safe report, it is a
 * confusing one.
 */
import type { Db } from '../core/db.js';

export interface Period {
  from: string; // YYYY-MM-DD inclusive
  to: string;   // YYYY-MM-DD inclusive
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface SalesSummary {
  bills: number;
  items: number;
  gross: number;
  discounts: number;
  net: number;
  byMethod: Array<{ method: string; bills: number; total: number }>;
}

export function salesSummary(db: Db, branch: number | null, period: Period): SalesSummary {
  const scope = branch === null ? '' : 'AND s.branch_id = ?';
  const args = branch === null ? [period.from, period.to] : [period.from, period.to, branch];

  const head = db
    .prepare(
      `SELECT COUNT(*) AS bills,
              COALESCE(SUM(s.subtotal), 0) AS gross,
              COALESCE(SUM(s.discount_total), 0) AS discounts,
              COALESCE(SUM(s.grand_total), 0) AS net
         FROM sales s
        WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}`,
    )
    .get(...args) as { bills: number; gross: number; discounts: number; net: number };

  const items = db
    .prepare(
      `SELECT COALESCE(SUM(l.qty), 0) AS items FROM sale_lines l
         JOIN sales s ON s.id = l.sale_id
        WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}`,
    )
    .get(...args) as { items: number };

  const byMethod = db
    .prepare(
      `SELECT s.payment_method AS method, COUNT(*) AS bills, COALESCE(SUM(s.grand_total), 0) AS total
         FROM sales s
        WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}
        GROUP BY s.payment_method ORDER BY total DESC`,
    )
    .all(...args) as Array<{ method: string; bills: number; total: number }>;

  return {
    bills: head.bills,
    items: round2(items.items),
    gross: round2(head.gross),
    discounts: round2(head.discounts),
    net: round2(head.net),
    byMethod: byMethod.map((m) => ({ ...m, total: round2(m.total) })),
  };
}

export interface ProfitReport {
  revenue: number;
  costOfGoods: number;
  grossProfit: number;
  grossMarginPct: number;
  expenses: number;
  netProfit: number;
  /** Lines whose cost was never recorded — profit on these is overstated. */
  linesMissingCost: number;
}

/**
 * ADMIN ONLY.
 *
 * Cost comes from `cost_snapshot` on each sale line, not from the product
 * table, so a later purchase-price change never rewrites historic margin.
 */
export function profit(db: Db, branch: number | null, period: Period): ProfitReport {
  const scope = branch === null ? '' : 'AND s.branch_id = ?';
  const args = branch === null ? [period.from, period.to] : [period.from, period.to, branch];

  const row = db
    .prepare(
      `SELECT COALESCE(SUM(l.line_total), 0) AS revenue,
              COALESCE(SUM(COALESCE(l.cost_snapshot, 0) * l.qty), 0) AS cogs,
              SUM(CASE WHEN l.cost_snapshot IS NULL OR l.cost_snapshot = 0 THEN 1 ELSE 0 END) AS missing
         FROM sale_lines l JOIN sales s ON s.id = l.sale_id
        WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}`,
    )
    .get(...args) as { revenue: number; cogs: number; missing: number };

  const expenseScope = branch === null ? '' : 'AND branch_id = ?';
  const exp = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
        WHERE spent_on BETWEEN ? AND ? ${expenseScope}`,
    )
    .get(...args) as { total: number };

  const revenue = round2(row.revenue);
  const costOfGoods = round2(row.cogs);
  const grossProfit = round2(revenue - costOfGoods);
  const expenses = round2(exp.total);

  return {
    revenue,
    costOfGoods,
    grossProfit,
    grossMarginPct: revenue === 0 ? 0 : round2((grossProfit / revenue) * 100),
    expenses,
    netProfit: round2(grossProfit - expenses),
    linesMissingCost: row.missing ?? 0,
  };
}

export interface TrendPoint {
  day: string;
  bills: number;
  net: number;
}

export function salesTrend(db: Db, branch: number | null, period: Period): TrendPoint[] {
  const scope = branch === null ? '' : 'AND branch_id = ?';
  const args = branch === null ? [period.from, period.to] : [period.from, period.to, branch];
  return (
    db
      .prepare(
        `SELECT DATE(created_at) AS day, COUNT(*) AS bills, COALESCE(SUM(grand_total), 0) AS net
           FROM sales
          WHERE status != 'void' AND DATE(created_at) BETWEEN ? AND ? ${scope}
          GROUP BY day ORDER BY day`,
      )
      .all(...args) as TrendPoint[]
  ).map((p) => ({ ...p, net: round2(p.net) }));
}

export interface TopProduct {
  code: string;
  name: string;
  qty: number;
  revenue: number;
}

export function topProducts(db: Db, branch: number | null, period: Period, limit = 15): TopProduct[] {
  const scope = branch === null ? '' : 'AND s.branch_id = ?';
  const args =
    branch === null ? [period.from, period.to, limit] : [period.from, period.to, branch, limit];

  return (
    db
      .prepare(
        `SELECT l.code_snapshot AS code, l.name_snapshot AS name,
                SUM(l.qty) AS qty, SUM(l.line_total) AS revenue
           FROM sale_lines l JOIN sales s ON s.id = l.sale_id
          WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}
          GROUP BY l.code_snapshot ORDER BY revenue DESC LIMIT ?`,
      )
      .all(...args) as TopProduct[]
  ).map((p) => ({
    ...p,
    qty: round2(p.qty),
    revenue: round2(p.revenue),
  }));
}

export interface CategorySlice {
  category: string;
  revenue: number;
  qty: number;
}

export function salesByCategory(db: Db, branch: number | null, period: Period): CategorySlice[] {
  const scope = branch === null ? '' : 'AND s.branch_id = ?';
  const args = branch === null ? [period.from, period.to] : [period.from, period.to, branch];
  return (
    db
      .prepare(
        `SELECT COALESCE(c.name, 'Uncategorized') AS category,
                SUM(l.line_total) AS revenue, SUM(l.qty) AS qty
           FROM sale_lines l
           JOIN sales s ON s.id = l.sale_id
           LEFT JOIN products p ON p.id = l.product_id
           LEFT JOIN categories c ON c.id = p.category_id
          WHERE s.status != 'void' AND DATE(s.created_at) BETWEEN ? AND ? ${scope}
          GROUP BY category ORDER BY revenue DESC`,
      )
      .all(...args) as CategorySlice[]
  ).map((c) => ({ ...c, revenue: round2(c.revenue), qty: round2(c.qty) }));
}

export interface StockRow {
  code: string;
  name: string;
  category: string;
  qty: number;
  value?: number;
}

/** `withValue` requires cost and is therefore admin-only at the IPC layer. */
export function stockReport(db: Db, branch: number | null, withValue: boolean): StockRow[] {
  const value = withValue ? ', ROUND(COALESCE(p.cost,0) * COALESCE(SUM(bs.qty),0), 2) AS value' : '';
  const scope = branch === null ? '' : 'AND bs.branch_id = ?';
  const args = branch === null ? [] : [branch];
  return db
    .prepare(
      `SELECT p.code, p.name, COALESCE(c.name, 'Uncategorized') AS category,
              COALESCE(SUM(bs.qty), 0) AS qty ${value}
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN branch_stock bs ON bs.product_id = p.id ${scope}
        WHERE p.active = 1
        GROUP BY p.id ORDER BY p.name`,
    )
    .all(...args) as StockRow[];
}

export interface BranchRow {
  branchId: number;
  branch: string;
  bills: number;
  net: number;
  expenses: number;
}

/**
 * Until the sync engine lands (Phase 7) this reflects only what has reached
 * this laptop. The UI must say so rather than implying the other branches
 * had a quiet day.
 */
export function branchComparison(db: Db, period: Period): BranchRow[] {
  return (
    db
      .prepare(
        `SELECT b.id AS branchId, b.name AS branch,
                (SELECT COUNT(*) FROM sales s
                  WHERE s.branch_id = b.id AND s.status != 'void'
                    AND DATE(s.created_at) BETWEEN ? AND ?) AS bills,
                (SELECT COALESCE(SUM(s.grand_total), 0) FROM sales s
                  WHERE s.branch_id = b.id AND s.status != 'void'
                    AND DATE(s.created_at) BETWEEN ? AND ?) AS net,
                (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e
                  WHERE e.branch_id = b.id AND e.spent_on BETWEEN ? AND ?) AS expenses
           FROM branches b WHERE b.active = 1 ORDER BY net DESC`,
      )
      .all(period.from, period.to, period.from, period.to, period.from, period.to) as BranchRow[]
  ).map((r) => ({ ...r, net: round2(r.net), expenses: round2(r.expenses) }));
}
