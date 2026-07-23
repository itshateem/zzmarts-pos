/**
 * Reads .xls, .xlsx and .csv into a plain Sheet.
 *
 * SheetJS handles legacy BIFF8 .xls, which is what Retalix exports and what
 * exceljs cannot read. It MUST come from the vendor CDN — the npm `xlsx`
 * package is abandoned at 0.18.5 and carries CVE-2023-30533, prototype
 * pollution triggered when READING a crafted file. That is precisely this
 * code path. See package.json and ADR-005.
 */
import * as XLSX from 'xlsx';
import type { Cell, Sheet } from './types.js';

function toCell(value: unknown): Cell {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  const text = String(value).trim();
  return text === '' ? null : text;
}

export function readSheet(path: string, sheetName?: string): Sheet {
  // cellDates keeps dates out of the serial-number representation; raw values
  // otherwise, so numeric columns arrive as numbers rather than formatted text.
  const book = XLSX.readFile(path, { cellDates: true, raw: true });
  const name = sheetName ?? book.SheetNames[0];
  const worksheet = book.Sheets[name];
  if (!worksheet) throw new Error(`Sheet not found: ${name}`);

  const grid = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    blankrows: true,
    defval: null,
  });

  const [headerRow = [], ...dataRows] = grid;
  const header = headerRow.map((c) => (c === null || c === undefined ? '' : String(c).trim()));
  const width = Math.max(header.length, ...dataRows.map((r) => r.length), 1);

  return {
    name,
    header: Array.from({ length: width }, (_, i) => header[i] ?? ''),
    rows: dataRows.map((row) => Array.from({ length: width }, (_, i) => toCell(row[i]))),
  };
}

export function listSheets(path: string): string[] {
  return XLSX.readFile(path, { bookSheets: true }).SheetNames;
}
