/** Customers and suppliers. One table, one shape, one balance each. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';
import { post, balanceOf, round2 } from './ledger.js';
import type { Session } from '../auth/session.js';
import * as audit from '../auth/audit.js';

export type Kind = 'customer' | 'supplier';

export interface PartyInput {
  kind: Kind;
  name: string;
  phone?: string;
  address?: string;
  defaultTier?: 'retail' | 'wholesale';
  /** Positive = they owe us. Negative = we owe them. Posted as a ledger
   *  entry, not stored as a column, so it appears on the statement. */
  openingBalance?: number;
}

export interface PartyView {
  id: number;
  uid: string;
  kind: Kind;
  name: string;
  phone: string;
  address: string;
  defaultTier: 'retail' | 'wholesale';
  balance: number;
  direction: 'owes_us' | 'we_owe' | 'settled';
}

export function createParty(db: Db, input: PartyInput, branchId: number, actor: Session): PartyView {
  const name = input.name.trim();
  if (name.length < 2) throw new AppError('INVALID_INPUT', 'Enter a name.');

  const clash = db
    .prepare('SELECT id FROM parties WHERE kind = ? AND name = ? COLLATE NOCASE')
    .get(input.kind, name);
  if (clash) throw new AppError('CONFLICT', `A ${input.kind} called "${name}" already exists.`);

  const now = nowIso();
  const uid = ulid();
  const info = db
    .prepare(
      `INSERT INTO parties (uid, kind, name, phone, address, default_tier, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(uid, input.kind, name, input.phone?.trim() ?? '', input.address?.trim() ?? '',
         input.defaultTier ?? 'retail', now, now, actor.userUid);

  const id = Number(info.lastInsertRowid);
  const opening = round2(input.openingBalance ?? 0);
  if (opening !== 0) {
    post(db, {
      partyId: id, branchId, refType: 'opening', narration: 'Opening balance',
      debit: opening > 0 ? opening : undefined,
      credit: opening < 0 ? -opening : undefined,
      userUid: actor.userUid, at: now,
    });
  }

  audit.record(db, actor, { entity: 'party', entityId: uid, action: 'create', after: { kind: input.kind, name, opening } });
  return getParty(db, id);
}

export function getParty(db: Db, id: number): PartyView {
  const row = db.prepare('SELECT * FROM parties WHERE id = ?').get(id) as
    | Record<string, string | number>
    | undefined;
  if (!row) throw new AppError('NOT_FOUND', 'That account no longer exists.');

  const balance = balanceOf(db, id);
  return {
    id, uid: String(row.uid), kind: row.kind as Kind, name: String(row.name),
    phone: String(row.phone), address: String(row.address),
    defaultTier: row.default_tier as 'retail' | 'wholesale',
    balance: balance.balance, direction: balance.direction,
  };
}

export function findByUid(db: Db, uid: string): PartyView {
  const row = db.prepare('SELECT id FROM parties WHERE uid = ?').get(uid) as { id: number } | undefined;
  if (!row) throw new AppError('NOT_FOUND', 'That account no longer exists.');
  return getParty(db, row.id);
}

export function listParties(db: Db, kind: Kind, query = ''): PartyView[] {
  const like = `%${query.trim()}%`;
  const rows = db
    .prepare(
      `SELECT p.id,
              COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS balance
         FROM parties p LEFT JOIN ledger_entries l ON l.party_id = p.id
        WHERE p.kind = ? AND p.active = 1 AND (? = '%%' OR p.name LIKE ? OR p.phone LIKE ?)
        GROUP BY p.id ORDER BY p.name LIMIT 200`,
    )
    .all(kind, like, like, like) as Array<{ id: number }>;
  return rows.map((r) => getParty(db, r.id));
}
