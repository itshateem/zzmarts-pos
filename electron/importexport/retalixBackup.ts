/**
 * Reads a Retalix backup (BUyyyymmdd.zip) directly.
 *
 * Retalix is a Visual FoxPro application, so a backup is a folder of .dbf
 * tables rather than a spreadsheet. Three of the ninety-odd tables matter:
 *
 *   stock.dbf    the product master — code, description, group, prices, cost
 *   sgroup.dbf   the group names, which is where CATEGORIES live
 *   stk_qty.dbf  quantity per product per shop
 *
 * The categories are the point. They exist nowhere in the .xls stock export,
 * which is why every imported item was landing as "Uncategorized".
 *
 * The two sources are complementary and both are worth importing:
 *   backup      -> categories, full product master, prices
 *   .xls export -> current quantities per branch
 * Import the backup first, then the spreadsheet. Matching is on item code,
 * so the second pass updates rather than duplicates.
 */
import unzipper from 'unzipper';
import { readDbf, looksLikeDbf, type DbfRecord } from './dbf.js';
import type { StagedProduct } from './types.js';

export interface BackupSummary {
  path: string;
  tables: number;
  products: number;
  categories: number;
  withCategory: number;
  shops: number[];
  quantitiesPresent: boolean;
  takenOn: string | null;
}

export interface BackupContents {
  summary: BackupSummary;
  rows: StagedProduct[];
}

const WANTED = ['stock.dbf', 'sgroup.dbf', 'stk_qty.dbf'];

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** BU20260218.zip -> 2026-02-18. Useful context when choosing between backups. */
export function dateFromName(path: string): string | null {
  const match = /BU(\d{4})(\d{2})(\d{2})/i.exec(path.replace(/\\/g, '/').split('/').pop() ?? '');
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

async function loadTables(zipPath: string): Promise<{ tables: Map<string, DbfRecord[]>; total: number }> {
  const directory = await unzipper.Open.file(zipPath);
  const tables = new Map<string, DbfRecord[]>();
  let total = 0;

  for (const entry of directory.files) {
    const name = (entry.path.split('/').pop() ?? '').toLowerCase();
    if (!name.endsWith('.dbf')) continue;
    total++;
    if (!WANTED.includes(name)) continue;

    const buffer = await entry.buffer();
    if (!looksLikeDbf(buffer)) continue;
    tables.set(name, readDbf(buffer).records);
  }
  return { tables, total };
}

/**
 * Turns a backup into rows the existing validate/commit pipeline understands,
 * so a backup import goes through exactly the same checks and warnings as a
 * spreadsheet import.
 */
export async function readRetalixBackup(zipPath: string, shop: number): Promise<BackupContents> {
  const { tables, total } = await loadTables(zipPath);

  const stock = tables.get('stock.dbf');
  if (!stock) {
    throw new Error('This zip has no stock.dbf, so it is not a Retalix backup.');
  }

  // GROUP on a product is the INTERNAL id of a row in sgroup.
  const groups = new Map<string, string>();
  for (const g of tables.get('sgroup.dbf') ?? []) {
    const id = text(g.INTERNAL);
    const name = text(g.NAME);
    if (id && name) groups.set(id, name);
  }

  // Quantity is held per shop, keyed on the product's INTERNAL id.
  const quantities = new Map<string, number>();
  const shops = new Set<number>();
  for (const q of tables.get('stk_qty.dbf') ?? []) {
    const shopId = num(q.SHOP);
    if (shopId !== null) shops.add(shopId);
    if (shopId !== shop) continue;
    const qty = num(q.QTY);
    if (qty !== null && qty !== 0) quantities.set(text(q.INTERNAL), qty);
  }

  const rows: StagedProduct[] = [];
  let withCategory = 0;

  stock.forEach((s, index) => {
    const code = text(s.PART_NO);
    // Retalix keeps a header-ish first row whose PART_NO is literally "part_no".
    if (code === '' || code.toLowerCase() === 'part_no') return;
    if (s.INACTIVE === true) return;

    const category = groups.get(text(s.GROUP)) || null;
    if (category) withCategory++;

    const description = text(s.DESC);
    const extra = text(s.DESC1);

    rows.push({
      rowNumber: index + 1,
      code,
      legacyCode: code,
      name: [description, extra].filter(Boolean).join(' ') || code,
      category,
      brand: null,
      cost: num(s.COST),
      priceRetail: num(s.PRICE1),
      // PRICE3 is the wholesale tier, matching the .xls export. See ADR-004.
      priceWholesale: num(s.PRICE3),
      qty: quantities.get(text(s.INTERNAL)) ?? 0,
    });
  });

  return {
    summary: {
      path: zipPath,
      tables: total,
      products: rows.length,
      categories: groups.size,
      withCategory,
      shops: [...shops].sort((a, b) => a - b),
      quantitiesPresent: quantities.size > 0,
      takenOn: dateFromName(zipPath),
    },
    rows,
  };
}
