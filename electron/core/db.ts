/** SQLite connection. Main process only — the renderer never sees this. */
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

let handle: Db | null = null;

export function openDatabase(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);

  // WAL keeps reads from blocking the till while a sale commits.
  db.pragma('journal_mode = WAL');
  // NORMAL trades a fsync per commit for throughput. Safe under WAL:
  // a crash can lose the last transaction, never the database.
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  // Never surface SQLITE_BUSY to a cashier mid-sale.
  db.pragma('busy_timeout = 5000');

  handle = db;
  return db;
}

export function getDatabase(): Db {
  if (!handle) throw new Error('Database not opened. Call openDatabase() first.');
  return handle;
}

export function closeDatabase(): void {
  if (!handle) return;
  // Fold the WAL back into the main file so a backup taken now is complete.
  handle.pragma('wal_checkpoint(TRUNCATE)');
  handle.close();
  handle = null;
}

/** Run work in a transaction. Rolls back on any throw. */
export function transact<T>(db: Db, work: () => T): T {
  return db.transaction(work)();
}
