import { call } from './api.js';

export type Kind = 'customer' | 'supplier';

export interface Party {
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

export interface StatementRow {
  id: string;
  created_at: string;
  ref_type: string;
  narration: string;
  debit: number;
  credit: number;
  running: number;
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
  warnings: string[];
}

export const ledgers = {
  list: (kind: Kind, query = '') => call<Party[]>('parties:list', { kind, query }),
  create: (input: { kind: Kind; name: string; phone?: string; openingBalance?: number }) =>
    call<Party>('parties:create', input),
  statement: (uid: string) =>
    call<{ party: Party; opening: number; rows: StatementRow[]; closing: number }>('ledger:statement', { uid }),
  outstanding: (kind: Kind) =>
    call<Array<{ partyId: number; name: string; balance: number; oldestDays: number }>>('ledger:outstanding', { kind }),
  pay: (partyUid: string, direction: 'in' | 'out', method: 'cash' | 'bank', amount: number, reference = '') =>
    call<{ id: string; balance: number }>('payments:record', { partyUid, direction, method, amount, reference }),
  cash: () => call<CashPosition>('cash:position'),
  closeDay: (countedCash: number, openingFloat = 0, note = '') =>
    call<CashPosition>('cash:close', { countedCash, openingFloat, note }),
};

/** Plain wording, not accounting jargon. A shopkeeper reads "owes you". */
export function balanceLabel(balance: number, kind: Kind): string {
  if (Math.abs(balance) < 0.005) return 'Settled';
  const amount = Math.abs(balance).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (balance > 0) return `${amount} — ${kind === 'customer' ? 'owes you' : 'owes you'}`;
  return `${amount} — you owe`;
}
