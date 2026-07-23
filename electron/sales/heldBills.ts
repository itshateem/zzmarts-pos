/** Parking a bill mid-sale and picking it up again. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';
import type { Session } from '../auth/session.js';

export function holdBill(db: Db, branch: number, session: Session, label: string, payload: unknown): string {
  const id = ulid();
  db.prepare(
    'INSERT INTO held_bills (id, branch_id, user_uid, label, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, branch, session.userUid, label || 'Held bill', JSON.stringify(payload), nowIso());
  return id;
}

export function listHeld(db: Db, branch: number): Array<{ id: string; label: string; created_at: string }> {
  return db
    .prepare('SELECT id, label, created_at FROM held_bills WHERE branch_id = ? ORDER BY created_at DESC')
    .all(branch) as Array<{ id: string; label: string; created_at: string }>;
}

export function resumeBill(db: Db, id: string): unknown {
  const row = db.prepare('SELECT payload_json FROM held_bills WHERE id = ?').get(id) as
    | { payload_json: string }
    | undefined;
  if (!row) throw new AppError('NOT_FOUND', 'That held bill is gone.');
  db.prepare('DELETE FROM held_bills WHERE id = ?').run(id);
  return JSON.parse(row.payload_json);
}
