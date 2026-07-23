/**
 * Backup, restore, and read-only branch viewing.
 *
 * The governing idea: a corrupt backup is worse than no backup, because it
 * buys false confidence for months. Verification is the feature, not a
 * precaution around it.
 */
import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from '../electron/core/migrate.js';
import { databasePath, type AppConfig } from '../electron/core/config.js';
import { createBackup, backupFileName } from '../electron/backup/archive.js';
import { pruneBackups, listBackups } from '../electron/backup/prune.js';
import { inspectBackup, prepareRestore, applyRestore } from '../electron/backup/restore.js';
import { importBackup, activateView, closeView, readDb, isViewing } from '../electron/branchview/view.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let dir: string;
let db: Database.Database | null = null;

function config(branchId = 1): AppConfig {
  return { branchId, branchName: 'Lahore', dataDir: dir, syncFolder: null, printerName: null, receiptCols: 48 };
}

function build(branchId = 1, bills = 5): Database.Database {
  const handle = new Database(databasePath(config(branchId)));
  handle.pragma('journal_mode = WAL');
  migrate(handle, MIGRATIONS);
  handle.prepare("INSERT INTO branches (id,code,name,created_at) VALUES (?,?,?,'n')").run(branchId, `B${branchId}`, 'Lahore');
  handle.prepare("INSERT INTO users (uid,username,display_name,password_hash,role,branch_id,created_at,updated_at) VALUES ('U1','nasir','Nasir','h','admin',?,'n','n')").run(branchId);
  handle.prepare("INSERT INTO products (uid,code,name,cost,price_retail,created_at,updated_at) VALUES ('X1','A1055','CAM',2765,4000,'n','n')").run();
  for (let i = 0; i < bills; i++) {
    handle.prepare(
      `INSERT INTO sales (id,branch_id,bill_no,user_uid,cashier_name,subtotal,discount_total,grand_total,payment_method,created_at)
       VALUES (?,?,?,'U1','Nasir',4000,0,4000,'cash',datetime('now'))`,
    ).run(`S${branchId}-${i}`, branchId, `B${branchId}-${i}`);
  }
  return handle;
}

function setup(branchId = 1, bills = 5) {
  dir = mkdtempSync(join(tmpdir(), 'zz-bk-'));
  mkdirSync(join(dir, 'templates'), { recursive: true });
  db = build(branchId, bills);
  return db;
}

afterEach(() => {
  closeView();
  db?.close();
  db = null;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('creating a backup', () => {
  it('names it by branch and date', () => {
    expect(backupFileName(2, new Date('2026-07-22T09:00:00Z'))).toBe('ZZMarts-backup-branch2-2026-07-22.zip');
  });

  it('verifies the archive by opening it, not by assuming', async () => {
    const handle = setup(1, 7);
    const result = await createBackup(handle, config(), 'manual', 'U1');
    expect(result.verified).toBe(true);
    expect(result.note).toContain('7 sales');
    expect(result.bytes).toBeGreaterThan(0);
  });

  it('records every backup so the history is auditable', async () => {
    const handle = setup();
    await createBackup(handle, config(), 'manual', 'U1');
    const rows = listBackups(handle);
    expect(rows).toHaveLength(1);
    expect(rows[0].verified).toBe(1);
  });
});

describe('restore safety', () => {
  it('refuses a file that is not a backup, leaving the database untouched', async () => {
    const handle = setup(1, 12);
    const junk = join(dir, 'not-a-backup.zip');
    writeFileSync(junk, 'this is not a zip');

    const check = await inspectBackup(junk, join(dir, 'restore'));
    expect(check.ok).toBe(false);
    expect((handle.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(12);
  });

  it('reports what is inside before anything is replaced', async () => {
    const handle = setup(1, 7);
    const backup = await createBackup(handle, config(), 'manual', 'U1');
    const check = await inspectBackup(backup.localPath, join(dir, 'restore'));
    expect(check.ok).toBe(true);
    expect(check.sales).toBe(7);
  });

  it('restores an earlier state, and the safety backup can undo it', async () => {
    let handle = setup(1, 7);
    const monday = await createBackup(handle, config(), 'manual', 'U1');

    for (let i = 7; i < 12; i++) {
      handle.prepare(
        `INSERT INTO sales (id,branch_id,bill_no,user_uid,cashier_name,subtotal,discount_total,grand_total,payment_method,created_at)
         VALUES (?,1,?,'U1','Nasir',4000,0,4000,'cash',datetime('now'))`,
      ).run(`S1-${i}`, `B1-${i}`);
    }
    expect((handle.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(12);

    // A restore that cannot be undone would make the recovery tool the thing
    // that destroys the data.
    const safety = await createBackup(handle, config(), 'pre_restore', 'U1');
    const plan = await prepareRestore(handle, config(), monday.localPath, safety.localPath, 'U1');
    handle.close();
    applyRestore(plan.stagedPath, databasePath(config()));

    handle = new Database(databasePath(config()));
    expect((handle.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(7);

    const undo = await prepareRestore(handle, config(), safety.localPath, safety.localPath, 'U1');
    handle.close();
    applyRestore(undo.stagedPath, databasePath(config()));

    handle = new Database(databasePath(config()));
    expect((handle.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(12);
    db = handle;
  });
});

describe('pruning', () => {
  it('never prunes a pre-restore backup', async () => {
    const handle = setup();
    await createBackup(handle, config(), 'pre_restore', 'U1');
    const result = pruneBackups(handle, dir, 0); // keep nothing prunable
    expect(result.deleted).toHaveLength(0);
  });
});

describe('viewing another branch', () => {
  it('shows their data and leaves ours untouched, then switches back', async () => {
    // Karachi's laptop
    const karachiDir = mkdtempSync(join(tmpdir(), 'zz-k-'));
    const karachiConfig: AppConfig = { ...config(2), dataDir: karachiDir };
    mkdirSync(join(karachiDir, 'templates'), { recursive: true });
    const karachi = new Database(databasePath(karachiConfig));
    migrate(karachi, MIGRATIONS);
    karachi.prepare("INSERT INTO branches (id,code,name,created_at) VALUES (2,'B2','Karachi','n')").run();
    karachi.prepare("INSERT INTO users (uid,username,display_name,password_hash,role,branch_id,created_at,updated_at) VALUES ('U2','k','K','h','admin',2,'n','n')").run();
    for (let i = 0; i < 9; i++) {
      karachi.prepare(
        `INSERT INTO sales (id,branch_id,bill_no,user_uid,cashier_name,subtotal,discount_total,grand_total,payment_method,created_at)
         VALUES (?,2,?,'U2','K',4000,0,4000,'cash',datetime('now'))`,
      ).run(`S2-${i}`, `B2-${i}`);
    }
    const karachiBackup = await createBackup(karachi, karachiConfig, 'manual', 'U2');
    karachi.close();

    // Lahore's laptop
    const handle = setup(1, 3);
    const view = await importBackup(karachiBackup.localPath, dir, 1);
    expect(view.branchId).toBe(2);
    expect(view.sales).toBe(9);

    activateView(2, dir);
    expect(isViewing()).toBe(true);
    expect((readDb().prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(9);

    // The whole point: their data cannot be written to, nor ours from it.
    expect(() => readDb().prepare("UPDATE products SET price_retail = 1").run()).toThrow(/readonly/);

    closeView();
    expect((handle.prepare('SELECT COUNT(*) n FROM sales').get() as { n: number }).n).toBe(3);
    // Nothing merged: Karachi's sales never entered this database.
    expect((handle.prepare("SELECT COUNT(*) n FROM sales WHERE branch_id = 2").get() as { n: number }).n).toBe(0);

    rmSync(karachiDir, { recursive: true, force: true });
  });

  it('refuses a backup of this same branch', async () => {
    const handle = setup(1, 3);
    const own = await createBackup(handle, config(), 'manual', 'U1');
    await expect(importBackup(own.localPath, dir, 1)).rejects.toThrow(/backup of this branch/);
  });
});
