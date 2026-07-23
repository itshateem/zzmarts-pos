/** Forward-only migrations applied at startup. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.js';

export interface AppliedMigration {
  name: string;
  applied_at: string;
}

function ensureTable(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
}

export function listMigrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort(); // 001_, 002_, ... lexicographic order is the apply order
}

/**
 * Applies every migration not yet recorded. Each runs inside its own
 * transaction, so a failure leaves the database on the last good migration
 * rather than half-way through a broken one.
 */
export function migrate(db: Db, dir: string): string[] {
  ensureTable(db);

  const done = new Set(
    db.prepare('SELECT name FROM schema_migrations').all().map((r) => (r as { name: string }).name),
  );

  const applied: string[] = [];
  for (const file of listMigrationFiles(dir)) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(
        file,
        new Date().toISOString(),
      );
    })();
    applied.push(file);
  }
  return applied;
}

export function appliedMigrations(db: Db): AppliedMigration[] {
  ensureTable(db);
  return db
    .prepare('SELECT name, applied_at FROM schema_migrations ORDER BY name')
    .all() as AppliedMigration[];
}
