/**
 * Sync engine.
 *
 * Two of these assertions exist because a real two-branch run failed them,
 * not because the design review predicted them: the echo loop and the
 * invisible per-branch stock.
 */
import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from '../electron/core/migrate.js';
import { FolderTransport, CONFLICT_COPY } from '../electron/sync/transport.js';
import { flush, pendingCount, parseBatch } from '../electron/sync/batch.js';
import { merge, applyRecord } from '../electron/sync/merge.js';
import { ulidTime, previousMonth } from '../electron/sync/snapshot.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let root: string;
const dbs: Database.Database[] = [];

function branch(n: number): Database.Database {
  const db = new Database(join(root, `b${n}.db`));
  db.pragma('foreign_keys = ON');
  migrate(db, MIGRATIONS);
  db.prepare("INSERT OR IGNORE INTO branches (id,code,name,created_at) VALUES (1,'B1','Lahore','n')").run();
  db.prepare("INSERT OR IGNORE INTO branches (id,code,name,created_at) VALUES (2,'B2','Karachi','n')").run();
  db.prepare(
    "INSERT OR IGNORE INTO products (uid,code,name,cost,price_retail,created_at,updated_at,updated_branch) VALUES ('X1','A1055','CAM',2765,4000,'n','n',?)",
  ).run(n);
  db.prepare("INSERT OR IGNORE INTO branch_stock (product_id,branch_id,qty,updated_at) VALUES (1,?,20,'n')").run(n);
  dbs.push(db);
  return db;
}

function sell(db: Database.Database, b: number, id: string, total: number, qty: number) {
  db.prepare(
    `INSERT INTO sales (id,branch_id,bill_no,user_uid,cashier_name,subtotal,discount_total,grand_total,payment_method,created_at)
     VALUES (?,?,?,'U1','Cashier',?,0,?,'cash',datetime('now'))`,
  ).run(id, b, id, total, total);
  db.prepare(
    `INSERT INTO sale_lines (sale_id,product_id,code_snapshot,name_snapshot,qty,unit_price,price_tier,cost_snapshot,line_discount,line_total)
     VALUES (?,1,'A1055','CAM',?,4000,'retail',2765,0,?)`,
  ).run(id, qty, total);
  db.prepare('UPDATE branch_stock SET qty = qty - ? WHERE product_id=1 AND branch_id=?').run(qty, b);
}

function setup() {
  root = mkdtempSync(join(tmpdir(), 'zz-sync-'));
  mkdirSync(join(root, 'sync'), { recursive: true });
  return new FolderTransport(root);
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('the acceptance criterion', () => {
  it('a sale made offline at Branch 2 appears in Branch 1 after both sync', () => {
    const transport = setup();
    const b2 = branch(2);
    sell(b2, 2, 'B2-AAA', 8000, 2);
    sell(b2, 2, 'B2-BBB', 12000, 3);
    flush(b2, transport, 2);

    const b1 = branch(1);
    expect(b1.prepare('SELECT COUNT(*) n FROM sales').get()).toEqual({ n: 0 });

    merge(b1, transport, 1);
    const total = b1.prepare("SELECT COUNT(*) n, SUM(grand_total) t FROM sales WHERE branch_id=2").get() as {
      n: number; t: number;
    };
    expect(total.n).toBe(2);
    expect(total.t).toBe(20000);
  });
});

describe('the three rules', () => {
  it('is idempotent — replaying the same batch changes nothing', () => {
    const transport = setup();
    const b2 = branch(2);
    sell(b2, 2, 'B2-AAA', 8000, 2);
    flush(b2, transport, 2);

    const b1 = branch(1);
    merge(b1, transport, 1);
    const first = b1.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number };
    merge(b1, transport, 1);
    const second = b1.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number };
    expect(second.n).toBe(first.n);
  });

  it('resolves master data by rev, so a stale clock cannot win', () => {
    setup();
    const b1 = branch(1);
    b1.prepare("UPDATE products SET price_retail=4500, rev=2, updated_at='2026-07-22T12:00:00Z' WHERE uid='X1'").run();

    // A laptop offline for a week: lower rev, but a clock set to 2099.
    const outcome = applyRecord(
      b1,
      {
        recordId: 'B3-stale', branchId: 3, entity: 'product', entityId: 'X1', op: 'update', at: 'n',
        payload: {
          uid: 'X1', code: 'A1055', name: 'CAM', price_retail: 3000, rev: 1,
          updated_at: '2099-01-01T00:00:00Z', updated_branch: 3,
        },
      },
      1,
    );
    expect(outcome).toBe('stale');
    expect((b1.prepare("SELECT price_retail FROM products WHERE uid='X1'").get() as { price_retail: number }).price_retail).toBe(4500);
  });

  it('never overwrites this branch\'s own stock with another branch\'s', () => {
    const transport = setup();
    const b2 = branch(2);
    sell(b2, 2, 'B2-AAA', 8000, 5); // Karachi down to 15
    flush(b2, transport, 2);

    const b1 = branch(1);
    merge(b1, transport, 1);

    const rows = b1.prepare('SELECT branch_id, qty FROM branch_stock ORDER BY branch_id').all() as Array<{
      branch_id: number; qty: number;
    }>;
    expect(rows.find((r) => r.branch_id === 1)?.qty).toBe(20); // untouched
    expect(rows.find((r) => r.branch_id === 2)?.qty).toBe(15); // now visible
  });
});

describe('failures found by running it', () => {
  it('does not echo merged records back into the local outbox', () => {
    const transport = setup();
    const b2 = branch(2);
    sell(b2, 2, 'B2-AAA', 8000, 2);
    flush(b2, transport, 2);

    const b1 = branch(1);
    flush(b1, transport, 1); // clear Branch 1's own seed records
    const before = pendingCount(b1);

    merge(b1, transport, 1);

    // Without the sync_control guard these re-enter the outbox and four
    // branches ping-pong the same sale forever.
    expect(pendingCount(b1)).toBe(before);
  });

  it('makes another branch\'s stock visible for a combined report', () => {
    const transport = setup();
    const b2 = branch(2);
    sell(b2, 2, 'B2-AAA', 8000, 2);
    flush(b2, transport, 2);

    const b1 = branch(1);
    merge(b1, transport, 1);
    const combined = b1.prepare('SELECT SUM(qty) total FROM branch_stock WHERE product_id=1').get() as { total: number };
    expect(combined.total).toBe(38); // 20 in Lahore + 18 left in Karachi
  });
});

describe('robustness', () => {
  it('skips a truncated final line without abandoning the batch', () => {
    const good = JSON.stringify({ recordId: 'a', branchId: 2, entity: 'sale', entityId: 'x', op: 'insert', payload: {}, at: 'n' });
    const records = parseBatch(`${good}\n{"recordId":"b","bran`);
    expect(records).toHaveLength(1);
  });

  it('recognises a Google Drive conflict copy', () => {
    expect(CONFLICT_COPY.test('01ABC (1).jsonl')).toBe(true);
    expect(CONFLICT_COPY.test('01ABC.jsonl')).toBe(false);
  });

  it('reads the timestamp back out of a ULID filename', () => {
    // ULID time is the first 10 Crockford characters.
    expect(ulidTime('0000000000ZZZZZZZZZZZZZZZZ')).toBe(0);
    expect(ulidTime('short')).toBeNull();
    expect(previousMonth(new Date('2026-01-15T00:00:00Z'))).toBe('2025-12');
  });
});
