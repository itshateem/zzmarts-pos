/** Append-only audit trail. No update or delete path exists here by design. */
import type { Db } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import type { Session } from './session.js';

export interface AuditEntry {
  entity: string;
  entityId?: string | null;
  action: string;
  before?: unknown;
  after?: unknown;
}

export function record(db: Db, session: Session | null, entry: AuditEntry): void {
  db.prepare(
    `INSERT INTO audit_log
       (id, user_uid, username, branch_id, entity, entity_id, action, before_json, after_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    ulid(),
    session?.userUid ?? null,
    session?.username ?? null,
    session?.branchId ?? null,
    entry.entity,
    entry.entityId ?? null,
    entry.action,
    entry.before === undefined ? null : JSON.stringify(entry.before),
    entry.after === undefined ? null : JSON.stringify(entry.after),
    nowIso(),
  );
}

export interface AuditRow {
  id: string;
  username: string | null;
  branch_id: number | null;
  entity: string;
  entity_id: string | null;
  action: string;
  created_at: string;
}

export function recent(db: Db, limit = 100): AuditRow[] {
  return db
    .prepare(
      `SELECT id, username, branch_id, entity, entity_id, action, created_at
         FROM audit_log ORDER BY created_at DESC LIMIT ?`,
    )
    .all(Math.min(limit, 500)) as AuditRow[];
}
