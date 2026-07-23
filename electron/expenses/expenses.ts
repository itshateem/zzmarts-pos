/** Branch expenses. Categorised, dated, and counted against profit. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { branchId as makeId, ulid, nowIso } from '../core/ids.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';

export interface ExpenseInput {
  categoryId: number;
  amount: number;
  method: 'cash' | 'bank';
  note?: string;
  spentOn?: string;
}

export interface ExpenseRow {
  id: string;
  category: string;
  amount: number;
  method: 'cash' | 'bank';
  note: string;
  spent_on: string;
  cashier: string | null;
  approved_by: string | null;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function recordExpense(db: Db, input: ExpenseInput, session: Session, branch: number): { id: string } {
  const amount = Math.round((input.amount + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('INVALID_INPUT', 'Enter an amount greater than zero.');
  }

  const category = db
    .prepare('SELECT id, name FROM expense_categories WHERE id = ? AND active = 1')
    .get(input.categoryId) as { id: number; name: string } | undefined;
  if (!category) throw new AppError('INVALID_INPUT', 'Choose an expense category.');

  const spentOn = input.spentOn ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn)) throw new AppError('INVALID_INPUT', 'Use a date like 2026-07-22.');
  if (spentOn > today()) throw new AppError('INVALID_INPUT', 'An expense cannot be dated in the future.');

  const id = makeId(branch);
  db.prepare(
    `INSERT INTO expenses (id, branch_id, category_id, amount, method, note, spent_on, user_uid, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, branch, category.id, amount, input.method, input.note?.trim() ?? '', spentOn, session.userUid, nowIso());

  audit.record(db, session, {
    entity: 'expense', entityId: id, action: 'create',
    after: { category: category.name, amount, method: input.method, spentOn },
  });

  return { id };
}

export function approveExpense(db: Db, id: string, session: Session): void {
  const info = db
    .prepare('UPDATE expenses SET approved_by = ?, approved_at = ? WHERE id = ? AND approved_by IS NULL')
    .run(session.userUid, nowIso(), id);
  if (info.changes === 0) throw new AppError('NOT_FOUND', 'That expense is missing or already approved.');
  audit.record(db, session, { entity: 'expense', entityId: id, action: 'approve' });
}

export function listExpenses(db: Db, branch: number, from: string, to: string): ExpenseRow[] {
  return db
    .prepare(
      `SELECT e.id, c.name AS category, e.amount, e.method, e.note, e.spent_on,
              u.display_name AS cashier, e.approved_by
         FROM expenses e
         JOIN expense_categories c ON c.id = e.category_id
         LEFT JOIN users u ON u.uid = e.user_uid
        WHERE e.branch_id = ? AND e.spent_on BETWEEN ? AND ?
        ORDER BY e.spent_on DESC, e.created_at DESC`,
    )
    .all(branch, from, to) as ExpenseRow[];
}

export function expensesByCategory(
  db: Db,
  branch: number | null,
  from: string,
  to: string,
): Array<{ category: string; total: number; count: number }> {
  const scoped = branch !== null;
  return db
    .prepare(
      `SELECT c.name AS category, SUM(e.amount) AS total, COUNT(*) AS count
         FROM expenses e JOIN expense_categories c ON c.id = e.category_id
        WHERE e.spent_on BETWEEN ? AND ? ${scoped ? 'AND e.branch_id = ?' : ''}
        GROUP BY c.id ORDER BY total DESC`,
    )
    .all(...(scoped ? [from, to, branch] : [from, to])) as Array<{
    category: string;
    total: number;
    count: number;
  }>;
}

export function listCategories(db: Db): Array<{ id: number; name: string }> {
  return db
    .prepare('SELECT id, name FROM expense_categories WHERE active = 1 ORDER BY name')
    .all() as Array<{ id: number; name: string }>;
}

export function addCategory(db: Db, name: string, session: Session): { id: number } {
  const clean = name.trim();
  if (clean.length < 2) throw new AppError('INVALID_INPUT', 'Give the category a name.');
  const existing = db.prepare('SELECT id FROM expense_categories WHERE name = ? COLLATE NOCASE').get(clean) as
    | { id: number }
    | undefined;
  if (existing) return existing;

  const info = db
    .prepare('INSERT INTO expense_categories (uid, name, updated_at) VALUES (?, ?, ?)')
    .run(ulid(), clean, nowIso());
  audit.record(db, session, { entity: 'expense_category', action: 'create', after: { name: clean } });
  return { id: Number(info.lastInsertRowid) };
}
