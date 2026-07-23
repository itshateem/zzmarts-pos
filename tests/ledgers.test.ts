/**
 * Ledger sign conventions and the derived balance.
 *
 * Getting debit and credit the wrong way round is the classic ledger bug and
 * it is silent — the arithmetic still works, the meaning inverts. Every
 * direction is asserted explicitly for both party kinds.
 */
import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, closeDatabase, type Db } from '../electron/core/db.js';
import { migrate } from '../electron/core/migrate.js';
import { post, balanceOf, statement, receivables } from '../electron/ledgers/ledger.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let dir: string;

function setup(): { db: Db; customer: number; supplier: number } {
  dir = mkdtempSync(join(tmpdir(), 'zz-l-'));
  const db = openDatabase(join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO branches (id, code, name, created_at) VALUES (1,'B1','Lahore','n')").run();
  const mk = (kind: string, name: string) =>
    Number(
      db
        .prepare("INSERT INTO parties (uid, kind, name, created_at, updated_at) VALUES (?,?,?,'n','n')")
        .run(name.replace(/\W/g, '').padEnd(26, '0').slice(0, 26), kind, name).lastInsertRowid,
    );
  return { db, customer: mk('customer', 'Ahmed Traders'), supplier: mk('supplier', 'Karachi Electronics') };
}

afterEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('sign conventions', () => {
  it('a credit sale makes the customer owe us', () => {
    const { db, customer } = setup();
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 9200 });
    const balance = balanceOf(db, customer);
    expect(balance.balance).toBe(9200);
    expect(balance.direction).toBe('owes_us');
  });

  it('a payment received reduces what the customer owes', () => {
    const { db, customer } = setup();
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 9200 });
    post(db, { partyId: customer, branchId: 1, refType: 'payment', credit: 10000 });
    // Overpaid by 800, so we now owe them.
    const balance = balanceOf(db, customer);
    expect(balance.balance).toBe(-800);
    expect(balance.direction).toBe('we_owe');
  });

  it('a purchase makes us owe the supplier', () => {
    const { db, supplier } = setup();
    post(db, { partyId: supplier, branchId: 1, refType: 'purchase', credit: 45000 });
    const balance = balanceOf(db, supplier);
    expect(balance.balance).toBe(-45000);
    expect(balance.direction).toBe('we_owe');
  });

  it('paying a supplier and returning goods both reduce what we owe', () => {
    const { db, supplier } = setup();
    post(db, { partyId: supplier, branchId: 1, refType: 'purchase', credit: 45000 });
    post(db, { partyId: supplier, branchId: 1, refType: 'payment', debit: 30000 });
    post(db, { partyId: supplier, branchId: 1, refType: 'purchase_return', debit: 5000 });
    expect(balanceOf(db, supplier).balance).toBe(-10000);
  });

  it('uses one formula for both party kinds', () => {
    const { db, customer, supplier } = setup();
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 5000 });
    post(db, { partyId: supplier, branchId: 1, refType: 'purchase', credit: 5000 });
    expect(balanceOf(db, customer).balance).toBe(5000);
    expect(balanceOf(db, supplier).balance).toBe(-5000);
  });
});

describe('entry integrity', () => {
  it('refuses an entry that moves both sides', () => {
    const { db, customer } = setup();
    expect(() => post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 100, credit: 50 })).toThrow(
      /exactly one side/,
    );
  });

  it('refuses an empty entry', () => {
    const { db, customer } = setup();
    expect(() => post(db, { partyId: customer, branchId: 1, refType: 'sale' })).toThrow(/exactly one side/);
  });

  it('refuses a negative amount rather than flipping it', () => {
    const { db, customer } = setup();
    expect(() => post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: -100 })).toThrow();
  });
});

describe('statement', () => {
  it('carries a running balance that agrees with the closing figure', () => {
    const { db, customer } = setup();
    post(db, { partyId: customer, branchId: 1, refType: 'opening', debit: 5000, narration: 'Opening' });
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 9200 });
    post(db, { partyId: customer, branchId: 1, refType: 'payment', credit: 10000 });
    post(db, { partyId: customer, branchId: 1, refType: 'sale_return', credit: 1200 });

    const result = statement(db, customer);
    expect(result.rows).toHaveLength(4);
    expect(result.rows[result.rows.length - 1].running).toBe(3000);
    expect(result.closing).toBe(balanceOf(db, customer).balance);
  });

  it('orders by sequence, not by id — the running column must never scramble', () => {
    const { db, customer } = setup();
    // All four land in the same second; ordering must still be insertion order.
    const at = '2026-07-22T10:00:00.000Z';
    post(db, { partyId: customer, branchId: 1, refType: 'opening', debit: 1000, at });
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 500, at });
    post(db, { partyId: customer, branchId: 1, refType: 'payment', credit: 300, at });

    const result = statement(db, customer);
    expect(result.rows.map((r) => r.running)).toEqual([1000, 1500, 1200]);
  });
});

describe('outstanding accounts', () => {
  it('lists only parties with a non-zero balance', () => {
    const { db, customer, supplier } = setup();
    post(db, { partyId: customer, branchId: 1, refType: 'sale', debit: 5000 });
    post(db, { partyId: customer, branchId: 1, refType: 'payment', credit: 5000 });
    post(db, { partyId: supplier, branchId: 1, refType: 'purchase', credit: 2000 });

    expect(receivables(db, 'customer')).toHaveLength(0); // settled
    expect(receivables(db, 'supplier')).toHaveLength(1);
  });
});
