/**
 * Exports any data grid to .xlsx.
 *
 * exceljs is the WRITE path only — it cannot read legacy .xls, which is why
 * SheetJS handles reading. See readSheet.ts.
 */
import ExcelJS from 'exceljs';
import type { ImportReport } from './types.js';
import { SKIP_TEXT, WARNING_TEXT } from './types.js';

export interface Column {
  header: string;
  key: string;
  width?: number;
}

export async function writeGrid(
  path: string,
  sheetName: string,
  columns: Column[],
  rows: Array<Record<string, unknown>>,
): Promise<void> {
  const book = new ExcelJS.Workbook();
  book.creator = 'ZZ Marts POS';
  book.created = new Date();

  const sheet = book.addWorksheet(sheetName.slice(0, 31));
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((row) => sheet.addRow(row));

  await book.xlsx.writeFile(path);
}

/**
 * The warning list as a spreadsheet, so the Admin can work through 446 rows
 * on their own time and re-import the corrected file.
 */
export async function writeValidationReport(path: string, report: ImportReport): Promise<void> {
  const book = new ExcelJS.Workbook();
  book.creator = 'ZZ Marts POS';

  const summary = book.addWorksheet('Summary');
  summary.columns = [
    { header: 'Measure', key: 'k', width: 46 },
    { header: 'Value', key: 'v', width: 18 },
  ];
  summary.getRow(1).font = { bold: true };
  summary.addRows([
    { k: 'Source file', v: report.sourceName },
    { k: 'Rows read', v: report.rowsRead },
    { k: 'Importable', v: report.importable },
    { k: 'Skipped', v: report.skipped.length },
    { k: 'Errors', v: report.errors.length },
    { k: 'Warnings', v: report.warnings.length },
    { k: 'Total cost value (PKR)', v: report.totalCostValue },
  ]);
  summary.addRow({});
  for (const [code, n] of Object.entries(report.warningCounts).sort((a, b) => b[1] - a[1])) {
    summary.addRow({ k: WARNING_TEXT[code as keyof typeof WARNING_TEXT] ?? code, v: n });
  }

  const warnings = book.addWorksheet('Warnings');
  warnings.columns = [
    { header: 'Row', key: 'row', width: 8 },
    { header: 'Item code', key: 'code', width: 24 },
    { header: 'Issue', key: 'issue', width: 52 },
    { header: 'Detail', key: 'detail', width: 34 },
  ];
  warnings.getRow(1).font = { bold: true };
  warnings.views = [{ state: 'frozen', ySplit: 1 }];
  for (const w of report.warnings) {
    warnings.addRow({
      row: w.rowNumber,
      code: w.code,
      issue: WARNING_TEXT[w.reason] ?? w.reason,
      detail: w.detail,
    });
  }

  const skipped = book.addWorksheet('Skipped');
  skipped.columns = [
    { header: 'Row', key: 'row', width: 8 },
    { header: 'Reason', key: 'reason', width: 42 },
  ];
  skipped.getRow(1).font = { bold: true };
  for (const s of report.skipped) {
    skipped.addRow({ row: s.rowNumber, reason: SKIP_TEXT[s.reason] ?? s.reason });
  }

  await book.xlsx.writeFile(path);
}
