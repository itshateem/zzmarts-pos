/**
 * Snapshot compaction.
 *
 * Naive replay gets slower every month. At ~200 sales/day across four
 * branches that is roughly 290,000 sale records a year before purchases,
 * ledgers and expenses. A laptop restored from backup would replay all of
 * it (ADR-003).
 *
 * Once a month the snapshot owner writes the consolidated state as of month
 * end. Batches older than the newest snapshot move to archive/ and drop out
 * of routine merge. The archive is never deleted, so a rebuild from genesis
 * is always possible.
 */
import { mkdirSync, readdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../core/db.js';
import { nowIso } from '../core/ids.js';

/** Branch 1 owns snapshots. One writer means no coordination problem. */
export const SNAPSHOT_OWNER = 1;

export interface SnapshotResult {
  month: string;
  file: string | null;
  records: number;
  archived: number;
}

export function previousMonth(today = new Date()): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function masterRows(db: Db): string[] {
  const lines: string[] = [];

  const products = db
    .prepare(
      `SELECT uid, code, legacy_code, name, brand, cost, price_retail, price_wholesale,
              active, rev, updated_at, updated_by, updated_branch
         FROM products`,
    )
    .all() as Array<Record<string, unknown>>;
  for (const p of products) {
    lines.push(JSON.stringify({ entity: 'product', op: 'update', payload: p }));
  }

  const parties = db
    .prepare('SELECT uid, kind, name, phone, address, default_tier, active, rev, updated_at FROM parties')
    .all() as Array<Record<string, unknown>>;
  for (const p of parties) {
    lines.push(JSON.stringify({ entity: 'party', op: 'update', payload: p }));
  }

  return lines;
}

/**
 * Writes a snapshot of master data as of now. Transactions are NOT included:
 * they are immutable facts already carried by their own batches, and copying
 * them would double the archive for no gain.
 */
export function writeSnapshot(db: Db, root: string, month: string, branchId: number): SnapshotResult {
  if (branchId !== SNAPSHOT_OWNER) return { month, file: null, records: 0, archived: 0 };

  const dir = join(root, 'snapshots');
  mkdirSync(dir, { recursive: true });

  const lines = masterRows(db);
  const file = join(dir, `${month}.snapshot.jsonl`);
  const temp = `${file}.writing`;
  writeFileSync(temp, lines.join('\n') + '\n', 'utf8');
  renameSync(temp, file);

  return { month, file, records: lines.length, archived: archiveBefore(root, month) };
}

/**
 * Moves batches older than the snapshot into archive/. They are never
 * deleted — a full rebuild from the beginning must always be possible.
 */
export function archiveBefore(root: string, month: string): number {
  const syncDir = join(root, 'sync');
  if (!existsSync(syncDir)) return 0;

  const archive = join(root, 'archive');
  mkdirSync(archive, { recursive: true });

  const cutoff = new Date(`${month}-01T00:00:00Z`).getTime();
  let moved = 0;

  for (const branchDir of readdirSync(syncDir)) {
    if (!/^branch-\d+$/.test(branchDir)) continue;
    const from = join(syncDir, branchDir);
    const to = join(archive, branchDir);
    mkdirSync(to, { recursive: true });

    for (const name of readdirSync(from)) {
      if (!name.endsWith('.jsonl')) continue;
      // ULID filenames carry their own timestamp in the first 10 characters.
      const stamp = ulidTime(name.slice(0, 26));
      if (stamp === null || stamp >= cutoff) continue;
      renameSync(join(from, name), join(to, name));
      moved++;
    }
  }
  return moved;
}

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Milliseconds encoded in a ULID's first 10 characters. */
export function ulidTime(id: string): number | null {
  if (id.length < 10) return null;
  let time = 0;
  for (const char of id.slice(0, 10)) {
    const index = ENCODING.indexOf(char);
    if (index === -1) return null;
    time = time * 32 + index;
  }
  return time;
}

export function shouldSnapshot(db: Db, month: string): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'sync.lastSnapshot'").get() as
    | { value: string }
    | undefined;
  return row?.value !== month;
}

export function recordSnapshot(db: Db, month: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('sync.lastSnapshot', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(month, nowIso());
}
