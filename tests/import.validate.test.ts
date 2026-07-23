/**
 * Validation rules, tested against a fixture that reproduces every quirk
 * found in the real Lahore export (`lhe stock r.xls`, 741 rows).
 */
import { describe, expect, it } from 'vitest';
import { RETALIX_STOCK_V1, stageSheet, guessMapping, stageRow } from '../electron/importexport/mapping.js';
import { validate } from '../electron/importexport/validate.js';
import type { Cell, Sheet } from '../electron/importexport/types.js';

const HEADER = ['part_no', 'desc', 'price1', 'price3', 'cost', 'qty', ''];

function sheet(rows: Cell[][]): Sheet {
  return { name: 'lhe stock r', header: HEADER, rows };
}

// [code, name, retail, wholesale, cost, qty, derived]
const GOOD: Cell[] = ['A1055', '5MP AHD CAMERA', 4500, 3900, 3100, 4, 12400];
const NO_DESC: Cell[] = ['154-121G', '154-121G', 900, 850, 180, 2, 360];
const NO_WHOLESALE: Cell[] = ['GATE BARRIER', 'Gate Barrier With Rod', 110000, 0, 95000, 0, 0];
const BELOW_COST: Cell[] = ['MOTION BRACKET', 'MOTION SENSOR BRACKET ONLY', 1400, 40, 1150, 1, 1150];
const NEGATIVE: Cell[] = ['LED CONTROLER SENSOR', 'LED STAIRS CONTROLLER', 750, 0, 500, -2, -1000];
const BLANK: Cell[] = [null, null, null, null, null, null, null];
const TOTALS: Cell[] = [null, null, null, null, null, null, 3435185.24];

describe('column mapping', () => {
  it('recognises the real Retalix header without help', () => {
    const guessed = guessMapping(HEADER);
    expect(guessed.columns[0]).toBe('code');
    expect(guessed.columns[1]).toBe('name');
    expect(guessed.columns[2]).toBe('price_retail');
    expect(guessed.columns[3]).toBe('price_wholesale');
    expect(guessed.columns[4]).toBe('cost');
    expect(guessed.columns[5]).toBe('qty');
    expect(guessed.columns[6]).toBe('ignore'); // the derived stock-value column
  });

  it('never imports the derived stock-value column', () => {
    const staged = stageRow(GOOD, RETALIX_STOCK_V1, 2);
    expect(staged.cost).toBe(3100);
    expect(Object.values(staged)).not.toContain(12400);
  });
});

describe('row filters', () => {
  it('skips the blank row and the totals row, and imports nothing phantom', () => {
    const { rows, report } = validate(
      stageSheet(sheet([GOOD, NO_DESC, BLANK, TOTALS]), RETALIX_STOCK_V1),
      'lhe stock r.xls',
    );
    expect(rows).toHaveLength(2);
    expect(report.skipped.map((s) => s.reason)).toEqual(['BLANK_ROW', 'TOTALS_ROW']);
    // The totals row carries PKR 3.4M. Importing it would create a phantom product.
    expect(rows.some((r) => r.cost === 3435185.24)).toBe(false);
  });

  it('rejects a duplicate code instead of silently overwriting', () => {
    const { rows, report } = validate(
      stageSheet(sheet([GOOD, GOOD]), RETALIX_STOCK_V1),
      'dupes.xls',
    );
    expect(rows).toHaveLength(1);
    expect(report.errors[0].reason).toBe('DUPLICATE_CODE');
  });
});

describe('warnings', () => {
  function reasonsFor(row: Cell[]): string[] {
    const { report } = validate(stageSheet(sheet([row]), RETALIX_STOCK_V1), 'x.xls');
    return report.warnings.map((w) => w.reason);
  }

  it('flags an item using its code as its name', () => {
    expect(reasonsFor(NO_DESC)).toContain('NO_DESCRIPTION');
  });

  it('flags a missing wholesale price, which disables that tier', () => {
    expect(reasonsFor(NO_WHOLESALE)).toContain('NO_WHOLESALE_PRICE');
  });

  it('flags wholesale below cost separately from wholesale missing', () => {
    const reasons = reasonsFor(BELOW_COST);
    expect(reasons).toContain('WHOLESALE_BELOW_COST');
    expect(reasons).not.toContain('NO_WHOLESALE_PRICE');
  });

  it('repairs a negative quantity to zero rather than importing it', () => {
    const { rows, report } = validate(stageSheet(sheet([NEGATIVE]), RETALIX_STOCK_V1), 'x.xls');
    expect(report.warnings.map((w) => w.reason)).toContain('NEGATIVE_QTY');
    expect(rows[0].qty).toBe(0);
  });

  it('leaves a healthy row completely unflagged', () => {
    expect(reasonsFor(GOOD)).toEqual([]);
  });

  it('only calls a price a default when it repeats across many items', () => {
    const many = Array.from({ length: 60 }, (_, i) => ['C' + i, 'Item ' + i, 10, 8, 5, 1, 5] as Cell[]);
    const { report } = validate(stageSheet(sheet(many), RETALIX_STOCK_V1), 'x.xls');
    expect(report.warningCounts.SUSPICIOUS_FLAT_PRICE).toBe(60);

    const few = Array.from({ length: 10 }, (_, i) => ['D' + i, 'Item ' + i, 10, 8, 5, 1, 5] as Cell[]);
    const quiet = validate(stageSheet(sheet(few), RETALIX_STOCK_V1), 'x.xls');
    // A threshold that fires on every common price point trains staff to ignore warnings.
    expect(quiet.report.warningCounts.SUSPICIOUS_FLAT_PRICE).toBeUndefined();
  });
});

describe('report totals', () => {
  it('values stock at cost, after negative quantities are repaired', () => {
    const { report } = validate(
      stageSheet(sheet([GOOD, NEGATIVE, BLANK, TOTALS]), RETALIX_STOCK_V1),
      'lhe stock r.xls',
    );
    expect(report.rowsRead).toBe(4);
    expect(report.importable).toBe(2);
    // 3100 x 4, plus the repaired row contributing 0 rather than -1000.
    expect(report.totalCostValue).toBe(12400);
  });
});
