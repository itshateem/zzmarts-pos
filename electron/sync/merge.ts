/**
 * Merging other branches' batches into this laptop.
 *
 * Three rules, from ADR-002 and ADR-003:
 *
 *  1. IDEMPOTENT. Every record carries branch + id; `seen_records` makes a
 *     replay a no-op. Batches will be read twice — Drive re-syncs, a laptop
 *     is restored from backup — and that must be harmless.
 *
 *  2. TRANSACTIONS ARE FACTS. Sales, payments, ledger entries and expenses
 *     are inserted, never updated. A branch's history is not editable from
 *     another branch.
 *
 *  3. MASTER DATA IS HIGHEST-REV-WINS, not last-write-wins on a clock. Four
 *     Windows laptops drift, and some will have the wrong timezone. A device
 *     offline for a week comes back with a low `rev` and correctly loses.
 */
import type { Db } from '../core/db.js';
import { nowIso } from '../core/ids.js';
import type { SyncTransport } from './transport.js';
import { parseBatch, type SyncRecord } from './batch.js';

export interface MergeReport {
  filesRead: number;
  recordsSeen: number;
  applied: number;
  skippedDuplicate: number;
  skippedStale: number;
  errors: string[];
}

type Row = Record<string, unknown>;

function alreadySeen(db: Db, recordId: string): boolean {
  return db.prepare('SELECT 1 FROM seen_records WHERE record_id = ?').get(recordId) !== undefined;
}

function markSeen(db: Db, record: SyncRecord): void {
  db.prepare(
    'INSERT OR IGNORE INTO seen_records (record_id, branch_id, entity, merged_at) VALUES (?, ?, ?, ?)',
  ).run(record.recordId, record.branchId, record.entity, nowIso());
}

/** Insert-only. A conflict means we already had it, which is fine. */
function insertIgnore(db: Db, table: string, payload: Row): void {
  const keys = Object.keys(payload);
  if (keys.length === 0) return;
  const columns = keys.join(', ');
  const marks = keys.map(() => '?').join(', ');
  db.prepare(`INSERT OR IGNORE INTO ${table} (${columns}) VALUES (${marks})`).run(
    ...keys.map((k) => payload[k] as never),
  );
}

/**
 * Master data. Higher `rev` wins; ties break on updated_at, then on branch id
 * so that all four laptops reach the same answer from the same inputs.
 */
function upsertByRev(db: Db, table: string, payload: Row, branchId: number): 'applied' | 'stale' {
  const uid = String(payload.uid);
  const incomingRev = Number(payload.rev ?? 1);
  const incomingAt = String(payload.updated_at ?? '');

  const current = db
    .prepare(`SELECT rev, updated_at, updated_branch FROM ${table} WHERE uid = ?`)
    .get(uid) as { rev: number; updated_at: string; updated_branch?: number } | undefined;

  if (current) {
    const currentBranch = current.updated_branch ?? 0;
    const wins =
      incomingRev > current.rev ||
      (incomingRev === current.rev && incomingAt > current.updated_at) ||
      (incomingRev === current.rev && incomingAt === current.updated_at && branchId > currentBranch);
    if (!wins) return 'stale';

    const assignable = Object.keys(payload).filter((k) => k !== 'uid');
    db.prepare(
      `UPDATE ${table} SET ${assignable.map((k) => `${k} = ?`).join(', ')} WHERE uid = ?`,
    ).run(...assignable.map((k) => payload[k] as never), uid);
    return 'applied';
  }

  insertIgnore(db, table, payload);
  return 'applied';
}

/**
 * Per-branch stock is deliberately NOT merged as a value.
 *
 * Each branch owns its own row in `branch_stock`. Copying another branch's
 * quantity, or applying last-write-wins to it, would let a stale merge from
 * Branch 3 overwrite Branch 1's shelf count. Movements are recorded; the
 * owning branch's quantity is only ever changed by that branch.
 */
function applyBranchStock(db: Db, payload: Row): void {
  const branchId = Number(payload.branch_id);
  const productUid = String(payload.product_uid ?? '');
  const qty = Number(payload.qty ?? 0);
  if (!productUid) return;

  const product = db.prepare('SELECT id FROM products WHERE uid = ?').get(productUid) as
    | { id: number }
    | undefined;
  // The product may not have merged yet. Its stock arrives again next pass.
  if (!product) return;

  db.prepare(
    `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(product_id, branch_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at`,
  ).run(product.id, branchId, qty, String(payload.updated_at ?? nowIso()));
}

function applyStockMovement(db: Db, payload: Row): void {
  const branchId = Number(payload.branch_id);
  const productId = Number(payload.product_id);
  const delta = Number(payload.delta ?? 0);
  if (!Number.isFinite(delta) || delta === 0) return;

  db.prepare(
    `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(product_id, branch_id) DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at`,
  ).run(productId, branchId, delta, nowIso());
}

/**
 * Applies one record. Callers that invoke this outside `merge` must set
 * `sync_control.applying` themselves, or the record echoes into the outbox.
 */
export function applyRecord(db: Db, record: SyncRecord, localBranch: number): 'applied' | 'stale' | 'skipped' {
  // Our own records came from this database in the first place.
  if (record.branchId === localBranch) return 'skipped';
  if (alreadySeen(db, record.recordId)) return 'skipped';

  const payload = record.payload as Row;
  let outcome: 'applied' | 'stale' = 'applied';

  switch (record.entity) {
    case 'sale':          insertIgnore(db, 'sales', payload); break;
    case 'sale_line':     insertIgnore(db, 'sale_lines', payload); break;
    case 'payment':       insertIgnore(db, 'payments', payload); break;
    case 'ledger_entry':  insertLedger(db, payload); break;
    case 'expense':       insertIgnore(db, 'expenses', payload); break;
    case 'stock_adjustment':
      insertIgnore(db, 'stock_adjustments', payload);
      applyStockMovement(db, payload);
      break;
    case 'branch_stock':  applyBranchStock(db, payload); break;
    case 'product':       outcome = upsertByRev(db, 'products', payload, record.branchId); break;
    case 'party':         outcome = upsertByRev(db, 'parties', payload, record.branchId); break;
    default:
      // An unknown entity is a newer version of the app on another branch.
      // Record it as seen so it is not retried forever, and carry on.
      break;
  }

  markSeen(db, record);
  return outcome;
}

/** Ledger entries need a local `seq`, which is per-database, not synced. */
function insertLedger(db: Db, payload: Row): void {
  db.prepare('UPDATE ledger_seq SET n = n + 1').run();
  const seq = (db.prepare('SELECT n FROM ledger_seq').get() as { n: number }).n;
  insertIgnore(db, 'ledger_entries', { ...payload, seq });
}

export function merge(db: Db, transport: SyncTransport, localBranch: number): MergeReport {
  const report: MergeReport = {
    filesRead: 0, recordsSeen: 0, applied: 0,
    skippedDuplicate: 0, skippedStale: 0, errors: [],
  };
  if (!transport.ready()) {
    report.errors.push('Sync folder not reachable.');
    return report;
  }

  for (const file of transport.list()) {
    if (file.branchId === localBranch) continue;

    const done = db.prepare('SELECT 1 FROM sync_files WHERE path = ?').get(file.path);
    if (done) continue;

    let records: SyncRecord[];
    try {
      records = parseBatch(transport.pull(file));
    } catch (error) {
      report.errors.push(`Could not read ${file.name}: ${String(error)}`);
      continue;
    }

    db.transaction(() => {
      // Suppress the outbox triggers while merging. Without this, another
      // branch's records re-enter this laptop's outbox and get re-broadcast
      // as if they originated here — four branches ping-ponging one sale.
      db.prepare('UPDATE sync_control SET applying = 1').run();
      for (const record of records) {
        report.recordsSeen++;
        const outcome = applyRecord(db, record, localBranch);
        if (outcome === 'applied') report.applied++;
        else if (outcome === 'stale') report.skippedStale++;
        else report.skippedDuplicate++;
      }
      db.prepare('UPDATE sync_control SET applying = 0').run();
      db.prepare('INSERT OR REPLACE INTO sync_files (path, branch_id, read_at, records) VALUES (?, ?, ?, ?)')
        .run(file.path, file.branchId, nowIso(), records.length);
      db.prepare(
        `INSERT INTO sync_state (branch_id, last_batch_read, last_seen_at)
         VALUES (?, ?, ?)
         ON CONFLICT(branch_id) DO UPDATE SET last_batch_read = excluded.last_batch_read,
                                              last_seen_at = excluded.last_seen_at`,
      ).run(file.branchId, file.name, nowIso());
    })();

    report.filesRead++;
  }

  return report;
}
