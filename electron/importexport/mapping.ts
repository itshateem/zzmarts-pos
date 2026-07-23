/** Column mappings. Ships with a profile for the real Retalix stock export. */
import type { Cell, Mapping, Sheet, StagedProduct, Target } from './types.js';

/**
 * Matches `lhe stock r.xls`: part_no, desc, price1, price3, cost, qty, and a
 * seventh derived column (cost x qty) that must not be imported.
 */
export const RETALIX_STOCK_V1: Mapping = {
  name: 'retalix-stock-v1',
  columns: {
    0: 'code',
    1: 'name',
    2: 'price_retail',
    3: 'price_wholesale',
    4: 'cost',
    5: 'qty',
    6: 'ignore',
  },
};

const HEADER_HINTS: Array<[RegExp, Target]> = [
  [/^(part[_ ]?no|item[_ ]?code|code|sku)$/i, 'code'],
  [/^(desc|description|name|item[_ ]?name)$/i, 'name'],
  [/^(price1|retail|sale[_ ]?price|price)$/i, 'price_retail'],
  [/^(price3|price2|wholesale|dealer)$/i, 'price_wholesale'],
  [/^(cost|purchase[_ ]?price|buy)$/i, 'cost'],
  [/^(qty|quantity|stock|on[_ ]?hand)$/i, 'qty'],
  [/^(category|cat|group)$/i, 'category'],
  [/^(brand|make|manufacturer)$/i, 'brand'],
];

/** Best-effort guess so the wizard opens pre-filled rather than blank. */
export function guessMapping(header: string[]): Mapping {
  const columns: Record<number, Target> = {};
  header.forEach((raw, index) => {
    const cell = (raw ?? '').toString().trim();
    const hit = HEADER_HINTS.find(([pattern]) => pattern.test(cell));
    columns[index] = hit ? hit[1] : 'ignore';
  });
  return { name: 'guessed', columns };
}

function text(cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  return String(cell).trim().replace(/\s+/g, ' ');
}

function num(cell: Cell): number | null {
  if (cell === null || cell === undefined || cell === '') return null;
  const n = typeof cell === 'number' ? cell : Number(String(cell).replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function pick(row: Cell[], mapping: Mapping, target: Target): Cell {
  for (const [index, t] of Object.entries(mapping.columns)) {
    if (t === target) return row[Number(index)] ?? null;
  }
  return null;
}

/** Turns one sheet row into a staged product. No validation here. */
export function stageRow(row: Cell[], mapping: Mapping, rowNumber: number): StagedProduct {
  const code = text(pick(row, mapping, 'code'));
  const name = text(pick(row, mapping, 'name'));
  const category = text(pick(row, mapping, 'category'));
  const brand = text(pick(row, mapping, 'brand'));

  return {
    rowNumber,
    code,
    legacyCode: code,
    name: name || code,
    category: category || null,
    brand: brand || null,
    cost: num(pick(row, mapping, 'cost')),
    priceRetail: num(pick(row, mapping, 'price_retail')),
    priceWholesale: num(pick(row, mapping, 'price_wholesale')),
    qty: num(pick(row, mapping, 'qty')) ?? 0,
  };
}

export function stageSheet(sheet: Sheet, mapping: Mapping): StagedProduct[] {
  // Row 1 is the header, so data starts at spreadsheet row 2.
  return sheet.rows.map((row, i) => stageRow(row, mapping, i + 2));
}
