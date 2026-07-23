/**
 * Read-only viewing of another branch's backup.
 *
 * Replaces the merge engine. Branches are fully independent: nothing from
 * another branch is ever written into this laptop's database. To look at
 * Karachi's numbers you import Karachi's backup, read it, and switch back.
 *
 * Three guarantees, in order of importance:
 *
 *  1. The imported database is opened `readonly`. Even a bug cannot write to
 *     it, and it cannot write to yours.
 *  2. Only REPORTS read from a view. Billing, inventory, ledgers and every
 *     other write path always use this laptop's own database. It must be
 *     impossible to sell against another branch's stock because somebody
 *     forgot to switch back.
 *  3. The view is obvious on screen while it is active.
 */
import { existsSync, mkdirSync, rmSync, readdirSync, statSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import unzipper from 'unzipper';
import Database from 'better-sqlite3';
import { AppError } from '../core/result.js';
import { getDatabase, type Db } from '../core/db.js';

export interface BranchView {
  branchId: number;
  branchName: string;
  label: string;
  path: string;
  importedAt: string;
  sales: number;
  products: number;
  lastSaleAt: string | null;
}

let active: { view: BranchView; db: Database.Database } | null = null;

export function viewsDir(dataDir: string): string {
  const dir = join(dataDir, 'branch-views');
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function extract(zipPath: string, target: string): Promise<void> {
  if (!existsSync(zipPath)) throw new AppError('NOT_FOUND', 'That backup file is missing.');
  const directory = await unzipper.Open.file(zipPath);
  const entry = directory.files.find((f) => f.path === 'zzmarts.db' || f.path.endsWith('/zzmarts.db'));
  if (!entry) throw new AppError('INVALID_INPUT', 'That zip is not a ZZ Marts backup.');
  rmSync(target, { force: true });
  await pipeline(entry.stream(), createWriteStream(target));
}

function describe(path: string): Omit<BranchView, 'path' | 'importedAt' | 'label'> {
  const probe = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const integrity = probe.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new AppError('INVALID_INPUT', `That backup is damaged: ${String(integrity)}`);

    const row = probe
      .prepare(
        `SELECT (SELECT id FROM branches ORDER BY id LIMIT 1)   AS branchId,
                (SELECT name FROM branches ORDER BY id LIMIT 1) AS branchName,
                (SELECT COUNT(*) FROM sales)                    AS sales,
                (SELECT COUNT(*) FROM products)                 AS products,
                (SELECT MAX(created_at) FROM sales)             AS lastSaleAt`,
      )
      .get() as { branchId: number; branchName: string; sales: number; products: number; lastSaleAt: string | null };

    if (!row.branchId) throw new AppError('INVALID_INPUT', 'That backup has no branch recorded.');
    return row;
  } finally {
    probe.close();
  }
}

/** Imports a backup and keeps it, so switching between branches is instant. */
export async function importBackup(zipPath: string, dataDir: string, ownBranch: number): Promise<BranchView> {
  const dir = viewsDir(dataDir);
  const staging = join(dir, `.incoming-${Date.now()}.db`);
  await extract(zipPath, staging);

  let info: ReturnType<typeof describe>;
  try {
    info = describe(staging);
  } catch (error) {
    rmSync(staging, { force: true });
    throw error;
  }

  if (info.branchId === ownBranch) {
    rmSync(staging, { force: true });
    throw new AppError('CONFLICT', 'That is a backup of this branch. Import another branch\'s backup instead.');
  }

  const target = join(dir, `branch-${info.branchId}.db`);
  if (active?.view.branchId === info.branchId) closeView();
  rmSync(target, { force: true });
  (await import('node:fs')).renameSync(staging, target);

  return {
    ...info,
    path: target,
    label: `${info.branchName} (branch ${info.branchId})`,
    importedAt: new Date().toISOString(),
  };
}

export function listViews(dataDir: string): BranchView[] {
  const dir = viewsDir(dataDir);
  const out: BranchView[] = [];
  for (const name of readdirSync(dir)) {
    const match = /^branch-(\d+)\.db$/.exec(name);
    if (!match) continue;
    const path = join(dir, name);
    try {
      const info = describe(path);
      out.push({
        ...info,
        path,
        label: `${info.branchName} (branch ${info.branchId})`,
        importedAt: new Date(statSync(path).mtimeMs).toISOString(),
      });
    } catch {
      // A damaged import should not stop the others from listing.
    }
  }
  return out.sort((a, b) => a.branchId - b.branchId);
}

export function activateView(branchId: number, dataDir: string): BranchView {
  const found = listViews(dataDir).find((v) => v.branchId === branchId);
  if (!found) throw new AppError('NOT_FOUND', 'That branch has not been imported yet.');

  closeView();
  active = { view: found, db: new Database(found.path, { readonly: true, fileMustExist: true }) };
  return found;
}

export function closeView(): void {
  active?.db.close();
  active = null;
}

export function activeView(): BranchView | null {
  return active?.view ?? null;
}

/**
 * The database reports should read from.
 *
 * Reports call this. Everything that writes calls `getDatabase()` directly
 * and always gets this laptop's own database, whatever is being viewed.
 */
export function readDb(): Db {
  return (active?.db as unknown as Db) ?? getDatabase();
}

export function isViewing(): boolean {
  return active !== null;
}

export function removeView(branchId: number, dataDir: string): void {
  if (active?.view.branchId === branchId) closeView();
  rmSync(join(viewsDir(dataDir), `branch-${branchId}.db`), { force: true });
}
