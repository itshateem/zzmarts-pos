/**
 * Daily zip backup.
 *
 * Two rules govern this module:
 *
 *  1. NEVER copy the live database file. An open SQLite database has a live
 *     WAL; a plain file copy captures a torn state that may not open. SQLite's
 *     `VACUUM INTO` writes a consistent, compacted snapshot from inside the
 *     engine while the till keeps trading.
 *
 *  2. VERIFY BEFORE TRUSTING. A corrupt backup is worse than none, because it
 *     buys false confidence for months. Every archive is re-opened and
 *     integrity-checked before it is recorded as a backup.
 */
import { createWriteStream, mkdirSync, statSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import archiver from 'archiver';
import Database from 'better-sqlite3';
import type { Db } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import type { AppConfig } from '../core/config.js';

export interface BackupResult {
  fileName: string;
  localPath: string;
  drivePath: string | null;
  bytes: number;
  verified: boolean;
  note: string;
}

export function backupFileName(branchId: number, at = new Date()): string {
  return `ZZMarts-backup-branch${branchId}-${at.toISOString().slice(0, 10)}.zip`;
}

/**
 * Consistent snapshot taken from inside SQLite, not a file copy.
 *
 * `VACUUM INTO` takes no bound parameter — SQLite requires a literal path —
 * so this is the one place in the codebase that interpolates into SQL. The
 * path is built by the application from `dataDir` plus a generated ULID and
 * never comes from user input, but it is validated and escaped regardless:
 * a Windows username containing an apostrophe would otherwise break it, and
 * defence in depth costs three lines.
 */
function snapshotDatabase(db: Db, target: string): void {
  if (!isAbsolute(target)) throw new Error('Backup path must be absolute.');
  if (/[\n\r\0]/.test(target)) throw new Error('Backup path contains an illegal character.');
  if (existsSync(target)) rmSync(target);
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
}

/**
 * Opens the snapshot and runs SQLite's own integrity check, then confirms a
 * few tables actually contain rows. A structurally valid but empty database
 * would pass integrity_check and still be useless.
 */
function verifySnapshot(path: string): { ok: boolean; note: string } {
  let probe: Database.Database | null = null;
  try {
    probe = new Database(path, { readonly: true, fileMustExist: true });
    const integrity = probe.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return { ok: false, note: `integrity_check said: ${String(integrity)}` };

    const counts = probe
      .prepare(
        `SELECT (SELECT COUNT(*) FROM users)              AS users,
                (SELECT COUNT(*) FROM products)           AS products,
                (SELECT COUNT(*) FROM sales)              AS sales,
                (SELECT COUNT(*) FROM schema_migrations)  AS migrations`,
      )
      .get() as { users: number; products: number; sales: number; migrations: number };

    // The schema is the thing that must be intact. A brand-new install has no
    // users yet, and reporting its first automatic backup as FAILED CHECK
    // would teach the shop to distrust the word on every backup after it.
    if (counts.migrations === 0) {
      return { ok: false, note: 'the snapshot has no schema — it is not a ZZ Marts database' };
    }

    const summary = `${counts.users} users, ${counts.products} products, ${counts.sales} sales`;
    if (counts.users === 0 && counts.sales === 0) {
      return { ok: true, note: `${summary} — a new install, nothing recorded yet` };
    }

    // Users but no schema, or sales with nobody who could have made them,
    // means something is genuinely wrong with the copy.
    if (counts.users === 0 && counts.sales > 0) {
      return { ok: false, note: `${summary} — sales exist but no user accounts` };
    }

    return { ok: true, note: summary };
  } catch (error) {
    return { ok: false, note: `could not open the snapshot: ${String(error)}` };
  } finally {
    probe?.close();
  }
}

async function zipTo(target: string, entries: Array<{ path: string; name: string }>): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(target);
    const zip = archiver('zip', { zlib: { level: 9 } });
    output.on('close', resolve);
    output.on('error', reject);
    zip.on('error', reject);
    zip.pipe(output);
    for (const entry of entries) {
      if (existsSync(entry.path)) zip.file(entry.path, { name: entry.name });
    }
    void zip.finalize();
  });
  return statSync(target).size;
}

export async function createBackup(
  db: Db,
  config: AppConfig,
  kind: 'scheduled' | 'manual' | 'pre_restore',
  userUid: string | null,
): Promise<BackupResult> {
  const backupDir = join(config.dataDir, 'backups');
  mkdirSync(backupDir, { recursive: true });

  const stamp = kind === 'pre_restore' ? `${nowIso().slice(0, 19).replace(/[:T]/g, '-')}-pre-restore` : null;
  const fileName = stamp
    ? `ZZMarts-backup-branch${config.branchId}-${stamp}.zip`
    : backupFileName(config.branchId);

  const snapshot = join(backupDir, `.snapshot-${ulid()}.db`);
  snapshotDatabase(db, snapshot);
  const verified = verifySnapshot(snapshot);

  const localPath = join(backupDir, fileName);
  const bytes = await zipTo(localPath, [
    { path: snapshot, name: 'zzmarts.db' },
    { path: join(config.dataDir, 'templates', 'Sale.txt'), name: 'templates/Sale.txt' },
    { path: join(config.dataDir, 'templates', 'SaleReturn.txt'), name: 'templates/SaleReturn.txt' },
  ]);
  rmSync(snapshot, { force: true });

  // The zip may go to Drive. The live database never may — Drive corrupts an
  // open WAL. A closed archive is exactly what Drive handles well.
  let drivePath: string | null = null;
  if (config.syncFolder) {
    try {
      const driveDir = join(config.syncFolder, 'backups');
      mkdirSync(driveDir, { recursive: true });
      drivePath = join(driveDir, fileName);
      copyFileSync(localPath, drivePath);
    } catch (error) {
      console.error('[backup] could not copy to the sync folder', error);
      drivePath = null;
    }
  }

  db.prepare(
    `INSERT INTO backup_runs (id, branch_id, kind, file_name, local_path, drive_path, bytes, verified, verify_note, user_uid, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(ulid(), config.branchId, kind, fileName, localPath, drivePath, bytes,
        verified.ok ? 1 : 0, verified.note, userUid, nowIso());

  return { fileName, localPath, drivePath, bytes, verified: verified.ok, note: verified.note };
}
