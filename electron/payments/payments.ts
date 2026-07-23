/** Payments in and out, and the day-end cash count. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { branchId as makeId, ulid, nowIso } from '../core/ids.js';
import { post, round2 } from '../ledgers/ledger.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';

export interface PaymentInput {
  partyUid: string;
  direction: 'in' | 'out';
  method: 'cash' | 'bank';
  amount: number;
  reference?: string;
}

export function recordPayment(
  db: Db,
  input: PaymentInput,
  session: Session,
  branch: number,
): { id: string; balance: number } {
  const amount = round2(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('INVALID_INPUT', 'Enter an amount greater than zero.');
  }

  return db.transaction(() => {
    const party = db.prepare('SELECT id, name, kind FROM parties WHERE uid = ? AND active = 1').get(input.partyUid) as
      | { id: number; name: string; kind: string }
      | undefined;
    if (!party) throw new AppError('NOT_FOUND', 'That account no longer exists.');

    const id = makeId(branch);
    const now = nowIso();

    db.prepare(
      `INSERT INTO payments (id, branch_id, party_id, direction, method, amount, reference, user_uid, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, branch, party.id, input.direction, input.method, amount, input.reference?.trim() ?? '', session.userUid, now);

    // Money in reduces what they owe us -> credit.
    // Money out reduces what we owe them -> debit.
    post(db, {
      partyId: party.id, branchId: branch, refType: 'payment', refId: id,
      narration: `${input.direction === 'in' ? 'Received' : 'Paid'} by ${input.method}${
        input.reference?.trim() ? ` — ${input.reference.trim()}` : ''
      }`,
      credit: input.direction === 'in' ? amount : undefined,
      debit: input.direction === 'out' ? amount : undefined,
      userUid: session.userUid, at: now,
    });

    audit.record(db, session, {
      entity: 'payment', entityId: id, action: 'create',
      after: { party: party.name, direction: input.direction, method: input.method, amount },
    });

    const balance = db
      .prepare(
        'SELECT COALESCE(SUM(debit),0) - COALESCE(SUM(credit),0) AS b FROM ledger_entries WHERE party_id = ?',
      )
      .get(party.id) as { b: number };

    return { id, balance: round2(balance.b) };
  })();
}

export interface CashPosition {
  businessDay: string;
  openingFloat: number;
  cashSales: number;
  cashIn: number;
  cashOut: number;
  cashExpenses: number;
  expected: number;
  counted: number | null;
  variance: number | null;
  /** Plain-language problems with the day's cash record. */
  warnings: string[];
}

/**
 * Expected cash is always recomputed from the underlying rows, never read
 * back from a stored figure. If a sale is corrected after the count, the
 * variance corrects itself instead of quietly disagreeing.
 */
export function cashPosition(db: Db, branch: number, day?: string): CashPosition {
  const businessDay = day ?? new Date().toISOString().slice(0, 10);

  const sales = db
    .prepare(
      `SELECT COALESCE(SUM(grand_total), 0) AS total FROM sales
        WHERE branch_id = ? AND payment_method = 'cash' AND status != 'void'
          AND DATE(created_at) = ?`,
    )
    .get(branch, businessDay) as { total: number };

  const flows = db
    .prepare(
      `SELECT direction, COALESCE(SUM(amount), 0) AS total FROM payments
        WHERE branch_id = ? AND method = 'cash' AND DATE(created_at) = ?
        GROUP BY direction`,
    )
    .all(branch, businessDay) as Array<{ direction: 'in' | 'out'; total: number }>;

  const cashIn = flows.find((f) => f.direction === 'in')?.total ?? 0;
  const cashOut = flows.find((f) => f.direction === 'out')?.total ?? 0;

  // Cash expenses physically leave the drawer. Omitting them makes every
  // day-end look short by exactly the day's petty cash, and the cashier
  // gets blamed for a gap the software created.
  const spent = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
        WHERE branch_id = ? AND method = 'cash' AND spent_on = ?`,
    )
    .get(branch, businessDay) as { total: number };

  const closed = db
    .prepare('SELECT opening_float, counted_cash FROM day_ends WHERE branch_id = ? AND business_day = ?')
    .get(branch, businessDay) as { opening_float: number; counted_cash: number } | undefined;

  const openingFloat = closed?.opening_float ?? 0;
  const cashExpenses = round2(spent.total);
  const expected = round2(openingFloat + sales.total + cashIn - cashOut - cashExpenses);
  const counted = closed?.counted_cash ?? null;

  const warnings: string[] = [];

  // More cash left the drawer than ever entered it. Either the opening float
  // is understated or a supplier was paid from the safe rather than the till.
  // Physically impossible to reconcile, so say so rather than printing a
  // negative expected figure and letting someone chase it for an hour.
  if (expected < 0) {
    warnings.push(
      `Cash paid out (${round2(cashOut + cashExpenses)}) is more than the float plus takings. ` +
        'Check the opening float, or record payments made from the safe separately.',
    );
  }

  if (counted !== null && Math.abs(round2(counted - expected)) > 0.005) {
    const gap = round2(counted - expected);
    warnings.push(
      gap > 0
        ? `Drawer is over by ${gap}. Check for a sale rung up short or a payment not recorded.`
        : `Drawer is short by ${Math.abs(gap)}. Check for cash paid out without a record.`,
    );
  }

  return {
    businessDay,
    openingFloat,
    cashSales: round2(sales.total),
    cashIn: round2(cashIn),
    cashOut: round2(cashOut),
    cashExpenses,
    expected,
    counted,
    variance: counted === null ? null : round2(counted - expected),
    warnings,
  };
}

export function closeDay(
  db: Db,
  branch: number,
  input: { countedCash: number; openingFloat?: number; note?: string; day?: string },
  session: Session,
): CashPosition {
  const businessDay = input.day ?? new Date().toISOString().slice(0, 10);
  if (!Number.isFinite(input.countedCash) || input.countedCash < 0) {
    throw new AppError('INVALID_INPUT', 'Enter the cash counted in the drawer.');
  }

  return db.transaction(() => {
    const openingFloat = round2(input.openingFloat ?? 0);
    const before = cashPosition(db, branch, businessDay);
    const expected = round2(
      openingFloat + before.cashSales + before.cashIn - before.cashOut - before.cashExpenses,
    );
    const variance = round2(input.countedCash - expected);

    db.prepare(
      `INSERT INTO day_ends (id, branch_id, business_day, opening_float, counted_cash,
                             expected_cash, variance, note, user_uid, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(branch_id, business_day) DO UPDATE SET
         opening_float = excluded.opening_float, counted_cash = excluded.counted_cash,
         expected_cash = excluded.expected_cash, variance = excluded.variance,
         note = excluded.note, user_uid = excluded.user_uid, created_at = excluded.created_at`,
    ).run(ulid(), branch, businessDay, openingFloat, round2(input.countedCash),
          expected, variance, input.note?.trim() ?? '', session.userUid, nowIso());

    audit.record(db, session, {
      entity: 'day_end', entityId: businessDay, action: 'close',
      after: { branch, expected, counted: round2(input.countedCash), variance },
    });

    return cashPosition(db, branch, businessDay);
  })();
}
