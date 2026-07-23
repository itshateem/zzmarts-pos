/**
 * Reports, profit, and the expense/cash integration.
 *
 * The rule under test throughout: profit uses `cost_snapshot` from the sale
 * line, never the live product cost, so a later purchase-price change cannot
 * rewrite a margin that was already reported.
 */
import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, closeDatabase, type Db } from '../electron/core/db.js';
import { migrate } from '../electron/core/migrate.js';
import { salesSummary, profit, topProducts, branchComparison } from '../electron/reports/reports.js';
import { cashPosition } from '../electron/payments/payments.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
const DAY = '2026-07-22';
let dir: string;

function setup(): Db {
  dir = mkdtempSync(join(tmpdir(), 'zz-r-'));
  const db = openDatabase(join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO branches (id,code,name,created_at) VALUES (1,'B1','Lahore','n')").run();
  db.prepare("INSERT INTO branches (id,code,name,created_at) VALUES (2,'B2','Karachi','n')").run();
  db.prepare(
    "INSERT INTO products (uid,code,name,cost,price_retail,created_at,updated_at) VALUES ('X1','A1055','5MP AHD CAMERA',2765,4000,'n','n')",
  ).run();
  return db;
}

function sell(db: Db, id: string, method: string, qty: number, price: number, cost: number | null) {
  const total = qty * price;
  db.prepare(
    `INSERT INTO sales (id,branch_id,bill_no,user_uid,cashier_name,subtotal,discount_total,grand_total,payment_method,created_at)
     VALUES (?,1,?, 'U1','Nasir',?,0,?,?,?)`,
  ).run(id, id, total, total, method, `${DAY}T12:00:00Z`);
  db.prepare(
    `INSERT INTO sale_lines (sale_id,product_id,code_snapshot,name_snapshot,qty,unit_price,price_tier,cost_snapshot,line_discount,line_total)
     VALUES (?,1,'A1055','5MP AHD CAMERA',?,?,'retail',?,0,?)`,
  ).run(id, qty, price, cost, total);
}

function spend(db: Db, amount: number, method: 'cash' | 'bank') {
  const categoryId = (db.prepare("SELECT id FROM expense_categories WHERE name='Transport'").get() as { id: number }).id;
  db.prepare(
    `INSERT INTO expenses (id,branch_id,category_id,amount,method,note,spent_on,user_uid,created_at)
     VALUES (?,1,?,?,?,'',?,'U1','n')`,
  ).run(`E${amount}${method}`, categoryId, amount, method, DAY);
}

afterEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const PERIOD = { from: DAY, to: DAY };

describe('sales summary', () => {
  it('splits by payment method and excludes voided bills', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 2, 4000, 2765);
    sell(db, 'S2', 'account', 1, 4000, 2765);
    sell(db, 'S3', 'cash', 1, 4000, 2765);
    db.prepare("UPDATE sales SET status='void' WHERE id='S3'").run();

    const result = salesSummary(db, 1, PERIOD);
    expect(result.bills).toBe(2);
    expect(result.net).toBe(12000);
    expect(result.byMethod.find((m) => m.method === 'cash')?.total).toBe(8000);
  });
});

describe('profit', () => {
  it('uses the cost snapshot, so a later cost change cannot rewrite history', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 4, 4000, 2900);

    const before = profit(db, 1, PERIOD);
    expect(before.revenue).toBe(16000);
    expect(before.costOfGoods).toBe(11600);
    expect(before.grossProfit).toBe(4400);

    // A new purchase raises the live product cost sharply.
    db.prepare('UPDATE products SET cost = 3900 WHERE code = ?').run('A1055');

    const after = profit(db, 1, PERIOD);
    expect(after.grossProfit).toBe(4400); // unchanged
  });

  it('subtracts expenses to reach net profit', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 4, 4000, 2900);
    spend(db, 1200, 'cash');
    spend(db, 800, 'bank');

    const result = profit(db, 1, PERIOD);
    expect(result.grossProfit).toBe(4400);
    expect(result.expenses).toBe(2000);
    expect(result.netProfit).toBe(2400);
  });

  it('counts lines with no recorded cost so the figure is not silently overstated', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 1, 4000, null);
    const result = profit(db, 1, PERIOD);
    expect(result.linesMissingCost).toBe(1);
    expect(result.costOfGoods).toBe(0); // would otherwise look like 100% margin
  });
});

describe('day-end cash', () => {
  it('counts cash expenses out of the drawer', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 5, 4000, 2765); // 20,000 cash
    spend(db, 1200, 'cash');
    spend(db, 8500, 'bank'); // must NOT affect the drawer

    const position = cashPosition(db, 1, DAY);
    expect(position.cashSales).toBe(20000);
    expect(position.cashExpenses).toBe(1200);
    // Without the expense the drawer would be expected 1,200 high every day
    // and the cashier blamed for a shortfall the software invented.
    expect(position.expected).toBe(18800);
  });

  it('excludes sales on account from cash takings', () => {
    const db = setup();
    sell(db, 'S1', 'account', 5, 4000, 2765);
    expect(cashPosition(db, 1, DAY).cashSales).toBe(0);
  });

  it('warns rather than reporting an impossible negative drawer', () => {
    const db = setup();
    spend(db, 5000, 'cash'); // nothing taken, 5,000 out
    const position = cashPosition(db, 1, DAY);
    expect(position.expected).toBeLessThan(0);
    expect(position.warnings.length).toBeGreaterThan(0);
  });
});

describe('scope', () => {
  it('ranks top products by revenue', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 3, 4000, 2765);
    expect(topProducts(db, 1, PERIOD)[0].code).toBe('A1055');
  });

  it('lists every branch even before sync has brought their data over', () => {
    const db = setup();
    sell(db, 'S1', 'cash', 1, 4000, 2765);
    const rows = branchComparison(db, PERIOD);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.branch === 'Karachi')?.net).toBe(0);
  });
});
