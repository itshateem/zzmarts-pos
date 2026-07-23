/**
 * Import validation. Pure functions, no database, no I/O — which is why
 * these rules can be tested directly against the real legacy export.
 *
 * Errors block a row. Warnings never do: the shop needs its 741 items in the
 * till, and a missing description is a task for later, not a reason to fail
 * the migration. The Admin exports the warning list, fixes it in their own
 * time, and re-imports — importing is idempotent on code.
 */
import type {
  ImportReport,
  RowNote,
  SkipCode,
  StagedProduct,
  WarningCode,
  ErrorCodeRow,
} from './types.js';

/** Retalix truncated item codes at 20 characters. Anything longer is new. */
export const LEGACY_CODE_MAX = 20;

/**
 * Threshold for calling a price a leftover default rather than a real one.
 *
 * Set at 50 deliberately. At 20 this fired on 268 of 739 rows in the Lahore
 * export — 36%, which teaches staff to scroll past warnings. At 50 it catches
 * the two genuine defaults (PKR 10 on 127 items, 900/850 on 97) and leaves
 * legitimately common price points like PKR 20 accessories alone.
 */
const FLAT_PRICE_MIN_REPEATS = 50;

export interface ValidationOutcome {
  rows: StagedProduct[];
  report: ImportReport;
}

function blank(row: StagedProduct): boolean {
  return (
    row.code === '' &&
    row.name === '' &&
    row.cost === null &&
    row.priceRetail === null &&
    row.priceWholesale === null
  );
}

/**
 * The final row of the Retalix export carries a grand total in the derived
 * column and nothing else. Imported naively it becomes a phantom product
 * worth PKR 3.4M, so it is detected explicitly rather than hoped away.
 */
function totalsRow(row: StagedProduct, isLast: boolean): boolean {
  const noIdentity = row.code === '' && row.name === '';
  const hasNumbers = row.cost !== null || row.priceRetail !== null || row.qty !== 0;
  return noIdentity && (hasNumbers || isLast);
}

/**
 * Trailing separator rows sit between the data and the totals line. They are
 * blank in every mapped column and carry no total, so they are ordinary
 * blank rows — but only the LAST blank row is the totals line.
 */

function countRepeats(rows: StagedProduct[], get: (r: StagedProduct) => number | null) {
  const counts = new Map<number, number>();
  for (const row of rows) {
    const value = get(row);
    if (value === null || value === 0) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

export function validate(staged: StagedProduct[], sourceName: string): ValidationOutcome {
  const skipped: RowNote<SkipCode>[] = [];
  const errors: RowNote<ErrorCodeRow>[] = [];
  const warnings: RowNote<WarningCode>[] = [];
  const kept: StagedProduct[] = [];
  const seen = new Map<string, number>();

  const retailRepeats = countRepeats(staged, (r) => r.priceRetail);

  staged.forEach((row, index) => {
    const isLast = index === staged.length - 1;

    // Order matters. A totals row looks blank once the derived column it
    // lives in has been mapped to 'ignore', so it must be tested first or it
    // is silently misreported as an empty row.
    if (totalsRow(row, isLast)) {
      skipped.push({ rowNumber: row.rowNumber, code: '', reason: 'TOTALS_ROW', detail: '' });
      return;
    }
    if (blank(row)) {
      skipped.push({ rowNumber: row.rowNumber, code: '', reason: 'BLANK_ROW', detail: '' });
      return;
    }
    if (row.code === '') {
      skipped.push({ rowNumber: row.rowNumber, code: '', reason: 'NO_CODE', detail: row.name });
      return;
    }

    const key = row.code.toLowerCase();
    const firstSeen = seen.get(key);
    if (firstSeen !== undefined) {
      errors.push({
        rowNumber: row.rowNumber,
        code: row.code,
        reason: 'DUPLICATE_CODE',
        detail: `Already used on row ${firstSeen}`,
      });
      return;
    }
    seen.set(key, row.rowNumber);

    const warn = (reason: WarningCode, detail = '') =>
      warnings.push({ rowNumber: row.rowNumber, code: row.code, reason, detail });

    if (row.name === row.code) warn('NO_DESCRIPTION');
    if (row.priceRetail === null || row.priceRetail === 0) warn('RETAIL_MISSING');
    if (row.cost === null || row.cost === 0) warn('COST_MISSING');

    if (row.priceWholesale === null || row.priceWholesale === 0) {
      warn('NO_WHOLESALE_PRICE');
    } else if (row.cost !== null && row.cost > 0 && row.priceWholesale < row.cost) {
      warn('WHOLESALE_BELOW_COST', `${row.priceWholesale} vs cost ${row.cost}`);
    }

    if (
      row.priceRetail !== null &&
      row.priceRetail > 0 &&
      row.cost !== null &&
      row.cost > 0 &&
      row.priceRetail < row.cost
    ) {
      warn('RETAIL_BELOW_COST', `${row.priceRetail} vs cost ${row.cost}`);
    }

    if (row.qty < 0) {
      warn('NEGATIVE_QTY', `${row.qty}`);
      row.qty = 0;
    }

    if (
      row.priceRetail !== null &&
      (retailRepeats.get(row.priceRetail) ?? 0) >= FLAT_PRICE_MIN_REPEATS
    ) {
      warn('SUSPICIOUS_FLAT_PRICE', `${row.priceRetail} appears on ${retailRepeats.get(row.priceRetail)} items`);
    }

    // Longer codes are allowed; the legacy value is kept only when it is a
    // genuine Retalix code, so old codes stay searchable after a rename.
    if (row.code.length > LEGACY_CODE_MAX) row.legacyCode = '';

    kept.push(row);
  });

  const warningCounts: Record<string, number> = {};
  for (const w of warnings) warningCounts[w.reason] = (warningCounts[w.reason] ?? 0) + 1;

  const totalCostValue = kept.reduce((sum, r) => sum + (r.cost ?? 0) * r.qty, 0);

  return {
    rows: kept,
    report: {
      sourceName,
      rowsRead: staged.length,
      importable: kept.length,
      skipped,
      errors,
      warnings,
      warningCounts,
      totalCostValue: Math.round(totalCostValue * 100) / 100,
    },
  };
}
