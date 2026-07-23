/**
 * One ledger for customers and suppliers alike — the khata model.
 *
 * SIGN CONVENTION, identical for both party kinds:
 *   debit  = moves the balance in OUR favour (they owe us more)
 *   credit = moves it against us            (we owe them more)
 *
 *   balance = SUM(debit) - SUM(credit)
 *     positive -> the party owes us
 *     negative -> we owe the party
 *
 * A customer's credit sale debits them; their payment credits them.
 * A supplier's purchase credits them; our payment to them debits them.
 * Same arithmetic, both directions, one balance per party.
 *
 * Balance is never stored. A stored figure drifts out of step the first time
 * a sync merge replays entries out of order.
 */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';

export type RefType =
  | 'opening' | 'sale' | 'sale_return' | 'purchase'
  | 'purchase_return' | 'payment' | 'adjustment';

export interface PostInput {
  partyId: number;
  branchId: number;
  refType: RefType;
  refId?: string | null;
  narration?: string;
  /** Exactly one of these. The database enforces it too. */
  debit?: number;
  credit?: number;
  userUid?: string | null;
  at?: string;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function post(db: Db, input: PostInput): string {
  const debit = round2(input.debit ?? 0);
  const credit = round2(input.credit ?? 0);

  if (debit > 0 === credit > 0) {
    throw new AppError('INVALID_INPUT', 'A ledger entry moves exactly one side.');
  }
  if (debit < 0 || credit < 0) {
    throw new AppError('INVALID_INPUT', 'Ledger amounts are never negative — use the other side.');
  }

  const id = ulid();
  db.prepare('UPDATE ledger_seq SET n = n + 1').run();
  const seq = (db.prepare('SELECT n FROM ledger_seq').get() as { n: number }).n;

  db.prepare(
    `INSERT INTO ledger_entries
       (id, seq, party_id, branch_id, ref_type, ref_id, narration, debit, credit, user_uid, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id, seq, input.partyId, input.branchId, input.refType, input.refId ?? null,
    input.narration ?? '', debit, credit, input.userUid ?? null, input.at ?? nowIso(),
  );
  return id;
}

export interface Balance {
  partyId: number;
  balance: number;
  /** Plain wording for a shopkeeper, not accounting jargon. */
  direction: 'owes_us' | 'we_owe' | 'settled';
  entries: number;
}

export function balanceOf(db: Db, partyId: number): Balance {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(debit), 0) - COALESCE(SUM(credit), 0) AS balance,
              COUNT(*) AS entries
         FROM ledger_entries WHERE party_id = ?`,
    )
    .get(partyId) as { balance: number; entries: number };

  const balance = round2(row.balance);
  return {
    partyId,
    balance,
    direction: balance > 0 ? 'owes_us' : balance < 0 ? 'we_owe' : 'settled',
    entries: row.entries,
  };
}

export interface StatementRow {
  id: string;
  seq: number;
  created_at: string;
  ref_type: RefType;
  ref_id: string | null;
  narration: string;
  debit: number;
  credit: number;
  running: number;
}

/**
 * A statement is only useful with a running balance beside each line — that
 * is the column a customer actually reads when disputing a total.
 */
export function statement(
  db: Db,
  partyId: number,
  from?: string,
  to?: string,
): { opening: number; rows: StatementRow[]; closing: number } {
  const opening = from
    ? round2(
        (
          db
            .prepare(
              `SELECT COALESCE(SUM(debit), 0) - COALESCE(SUM(credit), 0) AS b
                 FROM ledger_entries WHERE party_id = ? AND created_at < ?`,
            )
            .get(partyId, from) as { b: number }
        ).b,
      )
    : 0;

  const clauses = ['party_id = ?'];
  const params: unknown[] = [partyId];
  if (from) { clauses.push('created_at >= ?'); params.push(from); }
  if (to) { clauses.push('created_at <= ?'); params.push(to); }

  const raw = db
    .prepare(
      `SELECT id, seq, created_at, ref_type, ref_id, narration, debit, credit
         FROM ledger_entries WHERE ${clauses.join(' AND ')}
        ORDER BY created_at, seq`,
    )
    .all(...params) as Omit<StatementRow, 'running'>[];

  let running = opening;
  const rows = raw.map((r) => {
    running = round2(running + r.debit - r.credit);
    return { ...r, running };
  });

  return { opening, rows, closing: running };
}

export interface AgeingBucket {
  partyId: number;
  name: string;
  balance: number;
  oldestDays: number;
}

/** Who owes us, longest outstanding first — the list a shop actually chases. */
export function receivables(db: Db, kind: 'customer' | 'supplier'): AgeingBucket[] {
  const rows = db
    .prepare(
      `SELECT p.id AS partyId, p.name,
              COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS balance,
              MIN(l.created_at) AS oldest
         FROM parties p JOIN ledger_entries l ON l.party_id = p.id
        WHERE p.kind = ? AND p.active = 1
        GROUP BY p.id
       HAVING ABS(balance) > 0.005
        ORDER BY ABS(balance) DESC`,
    )
    .all(kind) as Array<{ partyId: number; name: string; balance: number; oldest: string }>;

  const now = Date.now();
  return rows.map((r) => ({
    partyId: r.partyId,
    name: r.name,
    balance: round2(r.balance),
    oldestDays: Math.floor((now - new Date(r.oldest).getTime()) / 86_400_000),
  }));
}
