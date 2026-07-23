/** Shared types for the import pipeline. Deliberately dependency-free. */

/** A worksheet reduced to a header row plus data rows of primitive cells. */
export type Cell = string | number | null;
export interface Sheet {
  name: string;
  header: string[];
  rows: Cell[][];
}

export type Target =
  | 'code'
  | 'name'
  | 'category'
  | 'brand'
  | 'cost'
  | 'price_retail'
  | 'price_wholesale'
  | 'qty'
  | 'ignore';

/** Column index in the sheet -> field in the product record. */
export interface Mapping {
  name: string;
  columns: Record<number, Target>;
}

export interface StagedProduct {
  rowNumber: number;
  code: string;
  legacyCode: string;
  name: string;
  category: string | null;
  brand: string | null;
  cost: number | null;
  priceRetail: number | null;
  priceWholesale: number | null;
  qty: number;
}

export type WarningCode =
  | 'NO_DESCRIPTION'
  | 'NO_WHOLESALE_PRICE'
  | 'WHOLESALE_BELOW_COST'
  | 'RETAIL_BELOW_COST'
  | 'COST_MISSING'
  | 'RETAIL_MISSING'
  | 'NEGATIVE_QTY'
  | 'SUSPICIOUS_FLAT_PRICE';

export type SkipCode = 'BLANK_ROW' | 'TOTALS_ROW' | 'NO_CODE';
export type ErrorCodeRow = 'DUPLICATE_CODE' | 'CODE_TOO_LONG';

export interface RowNote<C> {
  rowNumber: number;
  code: string;
  reason: C;
  detail: string;
}

export interface ImportReport {
  sourceName: string;
  rowsRead: number;
  importable: number;
  skipped: RowNote<SkipCode>[];
  errors: RowNote<ErrorCodeRow>[];
  warnings: RowNote<WarningCode>[];
  totalCostValue: number;
  /** Counts by warning code, for the summary panel. */
  warningCounts: Record<string, number>;
}

/** Human wording for the validation report. One place, so the UI and the
 *  exported warning list never drift apart. */
export const WARNING_TEXT: Record<WarningCode, string> = {
  NO_DESCRIPTION: 'No description — the code is being used as the name',
  NO_WHOLESALE_PRICE: 'No wholesale price — wholesale tier disabled for this item',
  WHOLESALE_BELOW_COST: 'Wholesale price is below cost',
  RETAIL_BELOW_COST: 'Retail price is below cost',
  COST_MISSING: 'No cost — profit cannot be calculated for this item',
  RETAIL_MISSING: 'No retail price — cannot be sold until priced',
  NEGATIVE_QTY: 'Negative quantity — imported as 0, needs a stock-take',
  SUSPICIOUS_FLAT_PRICE: 'Price looks like an untouched default, not a real price',
};

export const SKIP_TEXT: Record<SkipCode, string> = {
  BLANK_ROW: 'Blank row',
  TOTALS_ROW: 'Totals row at the end of the sheet',
  NO_CODE: 'No item code',
};
