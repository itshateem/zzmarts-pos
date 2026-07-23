/** Keeps the last 30 local backups. Drive copies are left alone. */
import { readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../core/db.js';

export const KEEP_LOCAL = 30;

export interface PruneResult {
  deleted: string[];
  kept: number;
}

/**
 * Prunes by modification time, newest first.
 *
 * Pre-restore backups are never pruned: they are the only record of what the
 * database looked like before somebody restored over it, which is precisely
 * the state you want back when a restore turns out to have been a mistake.
 */
export function pruneBackups(db: Db, dataDir: string, keep = KEEP_LOCAL): PruneResult {
  const dir = join(dataDir, 'backups');
  if (!existsSync(dir)) return { deleted: [], kept: 0 };

  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.zip') && !f.includes('pre-restore'))
    .map((f) => ({ name: f, path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at);

  const doomed = files.slice(keep);
  for (const file of doomed) {
    rmSync(file.path, { force: true });
    db.prepare('UPDATE backup_runs SET local_path = ? WHERE file_name = ?').run('(pruned)', file.name);
  }

  return { deleted: doomed.map((f) => f.name), kept: Math.min(files.length, keep) };
}

export interface BackupListing {
  id: string;
  file_name: string;
  local_path: string;
  drive_path: string | null;
  bytes: number;
  verified: number;
  verify_note: string;
  kind: string;
  created_at: string;
  present: boolean;
}

export function listBackups(db: Db, limit = 40): BackupListing[] {
  const rows = db
    .prepare('SELECT * FROM backup_runs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Omit<BackupListing, 'present'>[];
  return rows.map((r) => ({ ...r, present: r.local_path !== '(pruned)' && existsSync(r.local_path) }));
}
