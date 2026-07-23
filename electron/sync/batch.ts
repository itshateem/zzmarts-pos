/**
 * Draining the outbox into immutable batch files.
 *
 * Files are written once and never touched again. Appending to one growing
 * log would make Drive re-upload the whole file on every sale — unusable on
 * an intermittent connection (ADR-002).
 */
import type { Db } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import type { SyncTransport } from './transport.js';

export interface SyncRecord {
  recordId: string;
  branchId: number;
  entity: string;
  entityId: string;
  op: 'insert' | 'update';
  payload: unknown;
  at: string;
}

export interface FlushResult {
  file: string | null;
  records: number;
}

/** Kept small so a weak connection is never asked to move much at once. */
export const MAX_BATCH = 500;

export function pendingCount(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM outbox WHERE batched_at IS NULL').get() as { n: number }).n;
}

export function flush(db: Db, transport: SyncTransport, branchId: number): FlushResult {
  if (!transport.ready()) return { file: null, records: 0 };

  const rows = db
    .prepare(
      `SELECT id, seq, entity, entity_id, op, payload, created_at
         FROM outbox WHERE batched_at IS NULL ORDER BY seq LIMIT ?`,
    )
    .all(MAX_BATCH) as Array<{
    id: string; seq: number; entity: string; entity_id: string;
    op: 'insert' | 'update'; payload: string; created_at: string;
  }>;

  if (rows.length === 0) return { file: null, records: 0 };

  const lines = rows.map((r) =>
    JSON.stringify({
      // Branch + record id is the identity across all four laptops.
      recordId: `B${branchId}-${r.id}`,
      branchId,
      entity: r.entity,
      entityId: r.entity_id,
      op: r.op,
      payload: JSON.parse(r.payload) as unknown,
      at: r.created_at,
    } satisfies SyncRecord),
  );

  const name = `${ulid()}.jsonl`;
  const path = transport.push(branchId, name, lines.join('\n') + '\n');

  const stamp = nowIso();
  const mark = db.prepare('UPDATE outbox SET batched_at = ?, batch_file = ? WHERE id = ?');
  db.transaction(() => {
    for (const row of rows) mark.run(stamp, name, row.id);
  })();

  return { file: path, records: rows.length };
}

/** Outbox rows are kept a month for forensics, then pruned. */
export function pruneOutbox(db: Db, days = 30): number {
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  return db.prepare('DELETE FROM outbox WHERE batched_at IS NOT NULL AND batched_at < ?').run(cutoff).changes;
}

export function parseBatch(body: string): SyncRecord[] {
  const out: SyncRecord[] = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    try {
      out.push(JSON.parse(trimmed) as SyncRecord);
    } catch {
      // A truncated final line means Drive was mid-upload. Skip it; the
      // record arrives whole on the next pass. Never abort the whole merge
      // over one bad line — that would block every other branch's data.
      console.warn('[sync] skipping unreadable line in batch');
    }
  }
  return out;
}
