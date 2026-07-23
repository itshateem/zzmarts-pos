/** Quotation lifecycle, and the safety checks at conversion. */
import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, closeDatabase, type Db } from '../electron/core/db.js';
import { migrate } from '../electron/core/migrate.js';
import { createQuote, checkConversion, convertToSale, expireOverdue, setStatus } from '../electron/quotations/quotations.js';
import type { Session } from '../electron/auth/session.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let dir: string;

const session = (role: 'admin' | 'salesperson' = 'admin'): Session => ({
  token: 't', userId: 1, userUid: 'U1', username: 'nasir', displayName: 'Nasir Latif',
  role, branchId: 1, createdAt: Date.now(), lastSeenAt: Date.now(),
});

function setup(): Db {
  dir = mkdtempSync(join(tmpdir(), 'zz-q-'));
  const db = openDatabase(join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO branches (id,code,name,created_at) VALUES (1,'B1','Lahore','n')").run();
  db.prepare(
    "INSERT INTO products (uid,code,name,cost,price_retail,price_wholesale,created_at,updated_at) VALUES ('X1','A1055','5MP AHD CAMERA',2765,4000,3500,'n','n')",
  ).run();
  db.prepare("INSERT INTO branch_stock (product_id, branch_id, qty, updated_at) VALUES (1,1,10,'n')").run();
  return db;
}

afterEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('quotations never touch stock', () => {
  it('leaves stock untouched when a quotation is created', () => {
    const db = setup();
    createQuote(db, { lines: [{ productUid: 'X1', qty: 8, tier: 'retail' }] }, session(), 1);
    const stock = db.prepare('SELECT qty FROM branch_stock WHERE product_id = 1').get() as { qty: number };
    expect(stock.qty).toBe(10);
  });
});

describe('creating a quotation', () => {
  it('freezes the price and numbers the quote per branch', () => {
    const db = setup();
    const quote = createQuote(db, { customerName: 'Ahmed', lines: [{ productUid: 'X1', qty: 3, tier: 'retail' }] }, session(), 1);
    expect(quote.quoteNo).toBe('Q1-00001');
    expect(quote.total).toBe(12000);
    expect(quote.lines[0].unitPrice).toBe(4000);
    expect(quote.status).toBe('draft');
  });

  it('asks for a price when the catalogue has none for that tier', () => {
    const db = setup();
    db.prepare('UPDATE products SET price_wholesale = 0 WHERE uid = ?').run('X1');
    expect(() =>
      createQuote(db, { lines: [{ productUid: 'X1', qty: 1, tier: 'wholesale' }] }, session(), 1),
    ).toThrow(/Type the price/);

    // ...but quoting one explicitly is fine. Unpriced items are quotable.
    const quote = createQuote(
      db,
      { lines: [{ productUid: 'X1', qty: 1, tier: 'wholesale', unitPrice: 3300 }] },
      session(),
      1,
    );
    expect(quote.total).toBe(3300);
  });
});

describe('conversion checks', () => {
  it('carries the quoted price into the sale, not today\'s catalogue price', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 2, tier: 'retail' }] }, session(), 1);
    db.prepare('UPDATE products SET price_retail = 4800 WHERE uid = ?').run('X1');

    const check = checkConversion(db, quote.id, true);
    expect(check.blocked).toBe(false);
    expect(check.issues.find((i) => i.kind === 'price_changed')?.detail).toContain('honoured');

    const sale = convertToSale(db, quote.id, 'cash', session(), 1);
    const line = db.prepare('SELECT unit_price FROM sale_lines WHERE sale_id = ?').get(sale.id) as { unit_price: number };
    expect(line.unit_price).toBe(4000); // the promise, not the new price
  });

  it('honours a negotiated price that was never in the catalogue', () => {
    const db = setup();
    // Quoted at 3,600 — between retail 4,000 and wholesale 3,500.
    const quote = createQuote(
      db,
      { lines: [{ productUid: 'X1', qty: 2, tier: 'retail', unitPrice: 3600 }] },
      session(),
      1,
    );
    expect(quote.total).toBe(7200);

    const sale = convertToSale(db, quote.id, 'cash', session(), 1);
    const line = db.prepare('SELECT unit_price FROM sale_lines WHERE sale_id = ?').get(sale.id) as { unit_price: number };
    expect(line.unit_price).toBe(3600);
  });

  it('quotes a custom line with no catalogue entry and moves no stock', () => {
    const db = setup();
    const quote = createQuote(
      db,
      {
        lines: [
          { productUid: 'X1', qty: 1, tier: 'retail' },
          { qty: 1, tier: 'retail', unitPrice: 15000, customCode: 'INSTALL', customName: 'CCTV installation, 8 cameras' },
        ],
      },
      session(),
      1,
    );
    expect(quote.total).toBe(19000);

    convertToSale(db, quote.id, 'cash', session(), 1);
    // Only the catalogue item moved: 10 - 1. The labour line has no stock.
    const stock = db.prepare('SELECT qty FROM branch_stock WHERE product_id = 1').get() as { qty: number };
    expect(stock.qty).toBe(9);
  });

  it('blocks a salesperson from quoting below cost, but not an admin', () => {
    const db = setup(); // cost 2,765
    const cheap = { lines: [{ productUid: 'X1', qty: 1, tier: 'retail' as const, unitPrice: 2000 }] };
    const quote = createQuote(db, cheap, session('salesperson'), 1);
    expect(() => convertToSale(db, quote.id, 'cash', session('salesperson'), 1)).toThrow(/Ask an admin/);

    const adminQuote = createQuote(db, cheap, session(), 1);
    expect(() => convertToSale(db, adminQuote.id, 'cash', session(), 1)).not.toThrow();
  });

  it('blocks conversion when an item has left the catalogue', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    db.prepare('UPDATE products SET active = 0 WHERE uid = ?').run('X1');

    expect(checkConversion(db, quote.id, true).blocked).toBe(true);
    expect(() => convertToSale(db, quote.id, 'cash', session(), 1)).toThrow(/no longer available/);
  });

  it('warns about short stock without blocking', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 25, tier: 'retail' }] }, session(), 1);
    const check = checkConversion(db, quote.id, true);
    expect(check.blocked).toBe(false);
    expect(check.issues.some((i) => i.kind === 'short_stock')).toBe(true);
  });

  it('tells an admin when the quoted price is now below cost, and tells a salesperson nothing', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    db.prepare('UPDATE products SET cost = 5000 WHERE uid = ?').run('X1');

    expect(checkConversion(db, quote.id, true).issues.some((i) => i.kind === 'below_cost')).toBe(true);
    // A salesperson may not see cost, so must not learn it from a warning.
    const forSalesperson = checkConversion(db, quote.id, false);
    expect(forSalesperson.issues.some((i) => i.kind === 'below_cost')).toBe(false);
    expect(JSON.stringify(forSalesperson.issues)).not.toContain('5000');
  });
});

describe('lifecycle', () => {
  it('cannot be converted twice', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    convertToSale(db, quote.id, 'cash', session(), 1);
    expect(() => convertToSale(db, quote.id, 'cash', session(), 1)).toThrow(/already been converted/);
  });

  it('refuses a status change once converted', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    convertToSale(db, quote.id, 'cash', session(), 1);
    expect(() => setStatus(db, quote.id, 'declined', session())).toThrow(/already converted/);
  });

  it('expires quotes past their validity date, leaving accepted ones alone', () => {
    const db = setup();
    const stale = createQuote(db, { validUntil: '2026-01-01', lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    const good = createQuote(db, { validUntil: '2099-01-01', lines: [{ productUid: 'X1', qty: 1, tier: 'retail' }] }, session(), 1);
    setStatus(db, good.id, 'accepted', session());

    expect(expireOverdue(db, '2026-07-22')).toBe(1);
    const status = db.prepare('SELECT status FROM quotations WHERE id = ?').get(stale.id) as { status: string };
    expect(status.status).toBe('expired');
  });

  it('deducts stock when converted, like any other sale', () => {
    const db = setup();
    const quote = createQuote(db, { lines: [{ productUid: 'X1', qty: 4, tier: 'retail' }] }, session(), 1);
    convertToSale(db, quote.id, 'cash', session(), 1);
    const stock = db.prepare('SELECT qty FROM branch_stock WHERE product_id = 1').get() as { qty: number };
    expect(stock.qty).toBe(6);
  });
});
