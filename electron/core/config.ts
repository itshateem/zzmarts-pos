/** Runtime configuration. Env overrides, sane defaults, no secrets. */
import { join } from 'node:path';

export interface AppConfig {
  branchId: number;
  branchName: string;
  dataDir: string;
  syncFolder: string | null;
  printerName: string | null;
  receiptCols: number;
}

function intFromEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(userDataDir: string): AppConfig {
  const branch = intFromEnv('ZZ_BRANCH_ID', 1);
  if (branch < 1 || branch > 99) {
    throw new Error(`ZZ_BRANCH_ID must be 1-99, got ${branch}`);
  }

  const dataDir = process.env.ZZ_DATA_DIR?.trim() || userDataDir;
  const syncFolder = process.env.ZZ_SYNC_FOLDER?.trim() || null;

  // The single most damaging misconfiguration available: an open SQLite
  // database inside a Drive-mirrored folder gets conflict-copied or corrupted.
  // Refuse to start rather than lose the shop's data.
  if (syncFolder && isInside(dataDir, syncFolder)) {
    throw new Error(
      'ZZ_DATA_DIR is inside ZZ_SYNC_FOLDER. Google Drive will corrupt an open ' +
        'database. Move the data directory outside the synced folder.',
    );
  }

  return {
    branchId: branch,
    branchName: process.env.ZZ_BRANCH_NAME?.trim() || `Branch ${branch}`,
    dataDir,
    syncFolder,
    printerName: process.env.ZZ_PRINTER_NAME?.trim() || null,
    receiptCols: intFromEnv('ZZ_RECEIPT_COLS', 48),
  };
}

function normalise(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function isInside(child: string, parent: string): boolean {
  const c = normalise(child);
  const p = normalise(parent);
  return c === p || c.startsWith(p + '/');
}

export function databasePath(config: AppConfig): string {
  return join(config.dataDir, 'zzmarts.db');
}
