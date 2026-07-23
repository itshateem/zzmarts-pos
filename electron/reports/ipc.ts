/**
 * Reports, dashboard and expenses IPC.
 *
 * Reads go through `readDb()`, which returns the imported branch's database
 * when one is being viewed and this laptop's own otherwise. Writes — recording
 * an expense, approving one — always use `getDatabase()`, so it is impossible
 * to write into another branch's data or to record something against the wrong
 * branch because somebody forgot to switch back.
 *
 * Access levels here are the enforcement, not a formality. Anything that
 * exposes cost, margin or profit is 'admin'. Field redaction is a backstop,
 * not the control — a profit report with its profit stripped is useless
 * rather than safe.
 */
import { dialog } from 'electron';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import { readDb, isViewing, activeView } from '../branchview/view.js';
import * as reports from './reports.js';
import * as expenses from '../expenses/expenses.js';
import { writeGrid } from '../importexport/exportGrid.js';

function period(raw: unknown): reports.Period {
  const r = (raw ?? {}) as Record<string, unknown>;
  const today = new Date().toISOString().slice(0, 10);
  const from = typeof r.from === 'string' ? r.from : today;
  const to = typeof r.to === 'string' ? r.to : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new AppError('INVALID_INPUT', 'Use dates like 2026-07-22.');
  }
  if (from > to) throw new AppError('INVALID_INPUT', 'The start date is after the end date.');
  return { from, to };
}

/** null means every branch that has synced to this laptop. */
function branchScope(raw: unknown, fallback: number): number | null {
  const value = (raw as Record<string, unknown>)?.branch;
  if (value === null || value === 'all') return null;
  return typeof value === 'number' ? value : fallback;
}

export function registerReportHandlers(branch: number): void {
  defineHandler<reports.Period, reports.SalesSummary>('reports:sales', {
    access: 'session',
    parse: period,
    handle: (input, ctx) =>
      reports.salesSummary(readDb(), ctx.session!.role === 'admin' ? null : branch, input),
  });

  defineHandler<reports.Period & { branch: number | null }, reports.ProfitReport>('reports:profit', {
    access: 'admin',
    parse: (raw) => ({ ...period(raw), branch: branchScope(raw, branch) }),
    handle: (input) => reports.profit(readDb(), input.branch, input),
  });

  defineHandler<reports.Period, reports.TrendPoint[]>('reports:trend', {
    access: 'session',
    parse: period,
    handle: (input, ctx) =>
      reports.salesTrend(readDb(), ctx.session!.role === 'admin' ? null : branch, input),
  });

  defineHandler<reports.Period, reports.TopProduct[]>('reports:topProducts', {
    access: 'session',
    parse: period,
    handle: (input, ctx) =>
      reports.topProducts(readDb(), ctx.session!.role === 'admin' ? null : branch, input),
  });

  defineHandler<reports.Period, reports.CategorySlice[]>('reports:byCategory', {
    access: 'session',
    parse: period,
    handle: (input, ctx) =>
      reports.salesByCategory(readDb(), ctx.session!.role === 'admin' ? null : branch, input),
  });

  defineHandler<reports.Period, reports.BranchRow[]>('reports:branches', {
    access: 'admin',
    parse: period,
    handle: (input) => reports.branchComparison(readDb(), input),
  });

  defineHandler<{ combined?: boolean }, reports.StockRow[]>('reports:stock', {
    access: 'session',
    parse: (raw) => ({ combined: (raw as Record<string, unknown>)?.combined === true }),
    handle: (input, ctx) =>
      reports.stockReport(
        readDb(),
        input.combined ? null : branch,
        // Stock VALUE is a cost figure. Salespeople get quantities only.
        ctx.session!.role === 'admin',
      ),
  });

  defineHandler<{ from: string; to: string }, expenses.ExpenseRow[]>('expenses:list', {
    access: 'session',
    parse: period,
    handle: (input) => expenses.listExpenses(readDb(), branch, input.from, input.to),
  });

  defineHandler<reports.Period, ReturnType<typeof expenses.expensesByCategory>>('expenses:byCategory', {
    access: 'session',
    parse: period,
    handle: (input) => expenses.expensesByCategory(readDb(), branch, input.from, input.to),
  });

  defineHandler<void, Array<{ id: number; name: string }>>('expenses:categories', {
    access: 'session',
    handle: () => expenses.listCategories(getDatabase()),
  });

  defineHandler<expenses.ExpenseInput, { id: string }>('expenses:record', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const amount = Number(r.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new AppError('INVALID_INPUT', 'Enter an amount greater than zero.');
      }
      if (r.method !== 'cash' && r.method !== 'bank') {
        throw new AppError('INVALID_INPUT', 'Was this paid in cash or by bank transfer?');
      }
      return {
        categoryId: Number(r.categoryId),
        amount,
        method: r.method,
        note: typeof r.note === 'string' ? r.note : '',
        spentOn: typeof r.spentOn === 'string' ? r.spentOn : undefined,
      };
    },
    handle: (input, ctx) => {
      // Guard, not a convention: refusing here is cheaper than explaining an
      // expense that was recorded against the wrong branch.
      if (isViewing()) {
        throw new AppError('CONFLICT', 'You are viewing another branch. Switch back before recording an expense.');
      }
      return expenses.recordExpense(getDatabase(), input, ctx.session!, branch);
    },
  });

  defineHandler<{ id: string }, { approved: true }>('expenses:approve', {
    access: 'admin',
    parse: (raw) => {
      const id = (raw as Record<string, unknown>)?.id;
      if (typeof id !== 'string') throw new AppError('INVALID_INPUT', 'Which expense?');
      return { id };
    },
    handle: (input, ctx) => {
      expenses.approveExpense(getDatabase(), input.id, ctx.session!);
      return { approved: true } as const;
    },
  });

  defineHandler<{ name: string }, { id: number }>('expenses:addCategory', {
    access: 'admin',
    parse: (raw) => {
      const name = (raw as Record<string, unknown>)?.name;
      if (typeof name !== 'string') throw new AppError('INVALID_INPUT', 'Give the category a name.');
      return { name };
    },
    handle: (input, ctx) => expenses.addCategory(getDatabase(), input.name, ctx.session!),
  });

  defineHandler<
    { kind: 'sales' | 'stock' | 'expenses'; from: string; to: string },
    { saved: string } | null
  >('reports:export', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (r.kind !== 'sales' && r.kind !== 'stock' && r.kind !== 'expenses') {
        throw new AppError('INVALID_INPUT', 'Choose a report to export.');
      }
      return { kind: r.kind, ...period(raw) };
    },
    handle: async (input, ctx) => {
      // Exporting while viewing another branch exports THEIR figures, which
      // is the point — the filename carries the branch so the two are never
      // confused on disk.
      const db = readDb();
      const isAdmin = ctx.session!.role === 'admin';
      const picked = await dialog.showSaveDialog({
        title: 'Save report',
        defaultPath: `${activeView()?.branchName ?? 'branch' + branch}-${input.kind}-${input.from}-to-${input.to}.xlsx`,
        filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      });
      if (picked.canceled || !picked.filePath) return null;

      if (input.kind === 'stock') {
        const rows = reports.stockReport(db, branch, isAdmin);
        const columns = [
          { header: 'Code', key: 'code', width: 24 },
          { header: 'Name', key: 'name', width: 40 },
          { header: 'Category', key: 'category', width: 20 },
          { header: 'Quantity', key: 'qty', width: 12 },
          ...(isAdmin ? [{ header: 'Value (PKR)', key: 'value', width: 16 }] : []),
        ];
        await writeGrid(picked.filePath, 'Stock', columns, rows as unknown as Array<Record<string, unknown>>);
      } else if (input.kind === 'expenses') {
        const rows = expenses.listExpenses(db, branch, input.from, input.to);
        await writeGrid(
          picked.filePath,
          'Expenses',
          [
            { header: 'Date', key: 'spent_on', width: 14 },
            { header: 'Category', key: 'category', width: 22 },
            { header: 'Amount', key: 'amount', width: 14 },
            { header: 'Paid by', key: 'method', width: 12 },
            { header: 'Note', key: 'note', width: 40 },
            { header: 'Recorded by', key: 'cashier', width: 22 },
          ],
          rows as unknown as Array<Record<string, unknown>>,
        );
      } else {
        const rows = reports.salesTrend(db, isAdmin ? null : branch, input);
        await writeGrid(
          picked.filePath,
          'Sales',
          [
            { header: 'Date', key: 'day', width: 14 },
            { header: 'Bills', key: 'bills', width: 10 },
            { header: 'Net (PKR)', key: 'net', width: 16 },
          ],
          rows as unknown as Array<Record<string, unknown>>,
        );
      }
      return { saved: picked.filePath };
    },
  });
}
