/** Ledgers, parties, purchases and payments IPC. */
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import * as parties from './parties.js';
import { statement, receivables, balanceOf } from './ledger.js';
import { recordPurchase, recordPurchaseReturn } from '../purchases/purchases.js';
import { recordPayment, cashPosition, closeDay } from '../payments/payments.js';

function kindOf(value: unknown): parties.Kind {
  if (value !== 'customer' && value !== 'supplier') {
    throw new AppError('INVALID_INPUT', 'Choose customer or supplier.');
  }
  return value;
}

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('INVALID_INPUT', `${field} is required.`);
  }
  return value.trim();
}

function amount(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new AppError('INVALID_INPUT', `${field} must be more than zero.`);
  return n;
}

export function registerLedgerHandlers(branch: number): void {
  defineHandler<{ kind: parties.Kind; query?: string }, parties.PartyView[]>('parties:list', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return { kind: kindOf(r.kind), query: typeof r.query === 'string' ? r.query : '' };
    },
    handle: (input) => parties.listParties(getDatabase(), input.kind, input.query),
  });

  defineHandler<parties.PartyInput, parties.PartyView>('parties:create', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return {
        kind: kindOf(r.kind),
        name: str(r.name, 'Name'),
        phone: typeof r.phone === 'string' ? r.phone : '',
        address: typeof r.address === 'string' ? r.address : '',
        defaultTier: r.defaultTier === 'wholesale' ? 'wholesale' : 'retail',
        openingBalance: Number(r.openingBalance) || 0,
      };
    },
    handle: (input, ctx) => parties.createParty(getDatabase(), input, branch, ctx.session!),
  });

  defineHandler<{ uid: string; from?: string; to?: string }, ReturnType<typeof statement> & { party: parties.PartyView }>(
    'ledger:statement',
    {
      access: 'session',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        return {
          uid: str(r.uid, 'Account'),
          from: typeof r.from === 'string' ? r.from : undefined,
          to: typeof r.to === 'string' ? r.to : undefined,
        };
      },
      handle: (input) => {
        const db = getDatabase();
        const party = parties.findByUid(db, input.uid);
        return { party, ...statement(db, party.id, input.from, input.to) };
      },
    },
  );

  defineHandler<{ kind: parties.Kind }, ReturnType<typeof receivables>>('ledger:outstanding', {
    access: 'session',
    parse: (raw) => ({ kind: kindOf((raw as Record<string, unknown>)?.kind) }),
    handle: (input) => receivables(getDatabase(), input.kind),
  });

  defineHandler<
    { partyUid: string; direction: 'in' | 'out'; method: 'cash' | 'bank'; amount: number; reference?: string },
    { id: string; balance: number }
  >('payments:record', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (r.direction !== 'in' && r.direction !== 'out') {
        throw new AppError('INVALID_INPUT', 'Is this money in or money out?');
      }
      if (r.method !== 'cash' && r.method !== 'bank') {
        throw new AppError('INVALID_INPUT', 'Choose cash or bank transfer.');
      }
      return {
        partyUid: str(r.partyUid, 'Account'),
        direction: r.direction,
        method: r.method,
        amount: amount(r.amount, 'Amount'),
        reference: typeof r.reference === 'string' ? r.reference : '',
      };
    },
    handle: (input, ctx) => recordPayment(getDatabase(), input, ctx.session!, branch),
  });

  defineHandler<Parameters<typeof recordPurchase>[1], ReturnType<typeof recordPurchase>>('purchases:record', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const lines = Array.isArray(r.lines) ? r.lines : [];
      if (lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');
      return {
        partyUid: str(r.partyUid, 'Supplier'),
        invoiceNo: typeof r.invoiceNo === 'string' ? r.invoiceNo : '',
        lines: lines.map((l) => {
          const line = (l ?? {}) as Record<string, unknown>;
          return {
            productUid: str(line.productUid, 'Item'),
            qty: amount(line.qty, 'Quantity'),
            unitCost: Number(line.unitCost) || 0,
          };
        }),
        paidNow: Number(r.paidNow) || 0,
        paidMethod: r.paidMethod === 'bank' ? 'bank' : 'cash',
      };
    },
    handle: (input, ctx) => recordPurchase(getDatabase(), input, ctx.session!, branch),
  });

  defineHandler<Parameters<typeof recordPurchaseReturn>[1], { id: string; total: number }>(
    'purchases:return',
    {
      access: 'admin',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const lines = Array.isArray(r.lines) ? r.lines : [];
        return {
          purchaseId: typeof r.purchaseId === 'string' ? r.purchaseId : undefined,
          partyUid: str(r.partyUid, 'Supplier'),
          reason: str(r.reason, 'Reason'),
          lines: lines.map((l) => {
            const line = (l ?? {}) as Record<string, unknown>;
            return {
              productUid: str(line.productUid, 'Item'),
              qty: amount(line.qty, 'Quantity'),
              unitCost: Number(line.unitCost) || 0,
            };
          }),
        };
      },
      handle: (input, ctx) => recordPurchaseReturn(getDatabase(), input, ctx.session!, branch),
    },
  );

  defineHandler<{ day?: string }, ReturnType<typeof cashPosition>>('cash:position', {
    access: 'session',
    parse: (raw) => ({ day: typeof (raw as Record<string, unknown>)?.day === 'string' ? String((raw as Record<string, unknown>).day) : undefined }),
    handle: (input) => cashPosition(getDatabase(), branch, input.day),
  });

  defineHandler<{ countedCash: number; openingFloat?: number; note?: string }, ReturnType<typeof cashPosition>>(
    'cash:close',
    {
      access: 'session',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const counted = Number(r.countedCash);
        if (!Number.isFinite(counted) || counted < 0) {
          throw new AppError('INVALID_INPUT', 'Enter the cash counted in the drawer.');
        }
        return {
          countedCash: counted,
          openingFloat: Number(r.openingFloat) || 0,
          note: typeof r.note === 'string' ? r.note : '',
        };
      },
      handle: (input, ctx) => closeDay(getDatabase(), branch, input, ctx.session!),
    },
  );

  defineHandler<{ uid: string }, ReturnType<typeof balanceOf>>('ledger:balance', {
    access: 'session',
    parse: (raw) => ({ uid: str((raw as Record<string, unknown>)?.uid, 'Account') }),
    handle: (input) => {
      const db = getDatabase();
      return balanceOf(db, parties.findByUid(db, input.uid).id);
    },
  });
}
