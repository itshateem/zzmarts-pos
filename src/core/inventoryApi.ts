import { call } from './api.js';

export interface Product {
  uid: string;
  code: string;
  legacy_code: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  price_retail: number | null;
  price_wholesale: number | null;
  cost?: number | null; // absent for salespeople — redacted in the main process
  qty: number;
  needs_description: number;
}

export interface ImportReport {
  sourceName: string;
  rowsRead: number;
  importable: number;
  skipped: Array<{ rowNumber: number; reason: string }>;
  errors: Array<{ rowNumber: number; code: string; detail: string }>;
  warnings: Array<{ rowNumber: number; code: string; reason: string; detail: string }>;
  warningCounts: Record<string, number>;
  totalCostValue: number;
}

export interface FileChoice {
  path: string;
  sheets: string[];
  header: string[];
  preview: Array<Array<string | number | null>>;
  suggested: { name: string; columns: Record<string, string> };
}

export const inventory = {
  search: (query: string, limit = 60) => call<Product[]>('inventory:search', { query, limit }),
  summary: () => call<{ products: number; categories: number }>('inventory:summary'),
  reindex: () =>
    call<{ products: number; indexed: number; stockRowsCreated: number; durationMs: number; duplicates: number }>(
      'inventory:reindex',
    ),
  adjust: (uid: string, delta: number, reason: string) =>
    call<{ qty: number }>('inventory:adjust', { uid, delta, reason }),
};

export interface BackupSummary {
  path: string; tables: number; products: number; categories: number;
  withCategory: number; shops: number[]; quantitiesPresent: boolean; takenOn: string | null;
}

export const importer = {
  choose: () => call<FileChoice | null>('import:choose'),
  chooseBackup: (shop = 1) =>
    call<{ summary: BackupSummary; report: ImportReport } | null>('import:chooseBackup', { shop }),
  validate: (mapping: { name: string; columns: Record<string, string> }) =>
    call<ImportReport>('import:validate', mapping),
  commit: (overwritePrices: boolean) =>
    call<{ created: number; updated: number; reindexed: { indexed: number } }>('import:commit', {
      overwritePrices,
    }),
  saveReport: () => call<{ saved: string } | null>('import:saveReport'),
};

export const WARNING_LABEL: Record<string, string> = {
  NO_DESCRIPTION: 'No description',
  NO_WHOLESALE_PRICE: 'No wholesale price — tier disabled',
  WHOLESALE_BELOW_COST: 'Wholesale below cost',
  RETAIL_BELOW_COST: 'Retail below cost',
  COST_MISSING: 'No cost recorded',
  RETAIL_MISSING: 'No retail price — cannot be sold',
  NEGATIVE_QTY: 'Negative quantity — set to 0',
  SUSPICIOUS_FLAT_PRICE: 'Price looks like a default',
};

export function pkr(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
