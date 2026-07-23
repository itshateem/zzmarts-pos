/**
 * Restore from a backup.
 *
 * The dangerous operation in this application. Three protections:
 *
 *  1. A SAFETY BACKUP of the current state is taken first, always. A restore
 *     that turns out to be a mistake must be reversible; without this, the
 *     recovery tool is the thing that destroys the data.
 *  2. The archive is EXTRACTED AND CHECKED before anything is replaced. A
 *     corrupt zip must fail while the live database is still untouched.
 *  3. The swap happens with the database CLOSED, then the app restarts.
 *     Replacing a file under a live connection corrupts both.
 */
import { existsSync, mkdirSync, rmSync, copyFileSync, createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import unzipper from 'unzipper';
import Database from 'better-sqlite3';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';
import type { Db } from '../core/db.js';
import type { AppConfig } from '../core/config.js';

export interface RestoreCheck {
  ok: boolean;
  note: string;
  users: number;
  products: number;
  sales: number;
  branchId: number | null;
  takenAt: string | null;
}

async function extractDatabase(zipPath: string, target: string): Promise<void> {
  if (!existsSync(zipPath)) throw new AppError('NOT_FOUND', 'That backup file is missing.');
  mkdirSync(dirname(target), { recursive: true });
  rmSync(target, { force: true });

  const directory = await unzipper.Open.file(zipPath);
  const entry = directory.files.find((f) => f.path === 'zzmarts.db' || f.path.endsWith('/zzmarts.db'));
  if (!entry) throw new AppError('INVALID_INPUT', 'That zip does not contain a ZZ Marts database.');

  await pipeline(entry.stream(), createWriteStream(target));
}

/** Dry run. Opens the archive, checks it, and reports what is inside. */
export async function inspectBackup(zipPath: string, workDir: string): Promise<RestoreCheck> {
  const staged = join(workDir, `.restore-${ulid()}.db`);
  let probe: Database.Database | null = null;
  try {
    await extractDatabase(zipPath, staged);
    probe = new Database(staged, { readonly: true, fileMustExist: true });

    const integrity = probe.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      return { ok: false, note: `The backup is damaged: ${String(integrity)}`, users: 0, products: 0, sales: 0, branchId: null, takenAt: null };
    }

    const counts = probe
      .prepare(
        `SELECT (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM products) AS products,
                (SELECT COUNT(*) FROM sales) AS sales,
                (SELECT MIN(id) FROM branches) AS branchId,
                (SELECT MAX(created_at) FROM sales) AS takenAt`,
      )
      .get() as { users: number; products: number; sales: number; branchId: number | null; takenAt: string | null };

    if (counts.users === 0) {
      return { ok: false, note: 'The backup has no user accounts — nobody could sign in.', ...counts };
    }
    return {
      ok: true,
      note: `${counts.products} products, ${counts.sales} sales, ${counts.users} users.`,
      ...counts,
    };
  } catch (error) {
    return { ok: false, note: `Could not read the backup: ${String(error)}`, users: 0, products: 0, sales: 0, branchId: null, takenAt: null };
  } finally {
    probe?.close();
    rmSync(staged, { force: true });
  }
}

export interface RestorePlan {
  stagedPath: string;
  safetyBackup: string;
  check: RestoreCheck;
}

/**
 * Prepares a restore without applying it: safety backup taken, archive
 * extracted and checked, nothing replaced yet. `applyRestore` finishes the
 * job after the database is closed.
 */
export async function prepareRestore(
  db: Db,
  config: AppConfig,
  zipPath: string,
  safetyBackupPath: string,
  userUid: string,
): Promise<RestorePlan> {
  const workDir = join(config.dataDir, 'restore');
  mkdirSync(workDir, { recursive: true });

  const check = await inspectBackup(zipPath, workDir);
  if (!check.ok) throw new AppError('INVALID_INPUT', check.note);

  const staged = join(workDir, 'incoming.db');
  await extractDatabase(zipPath, staged);

  db.prepare(
    'INSERT INTO restore_runs (id, branch_id, from_file, safety_backup, user_uid, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(ulid(), config.branchId, zipPath, safetyBackupPath, userUid, nowIso());

  return { stagedPath: staged, safetyBackup: safetyBackupPath, check };
}

/**
 * Swaps the database file. MUST be called with the database closed — the
 * caller closes it, calls this, then quits so the app reopens clean.
 */
export function applyRestore(stagedPath: string, livePath: string): void {
  if (!existsSync(stagedPath)) throw new AppError('NOT_FOUND', 'The prepared restore is missing.');

  // WAL and shm belong to the outgoing database. Left behind, SQLite would
  // try to replay them against the incoming file and corrupt it.
  rmSync(`${livePath}-wal`, { force: true });
  rmSync(`${livePath}-shm`, { force: true });

  copyFileSync(stagedPath, livePath);
  rmSync(stagedPath, { force: true });
}
