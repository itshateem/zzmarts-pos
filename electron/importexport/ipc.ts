/** Import wizard IPC: preview -> map -> validate -> confirm. */
import { dialog } from 'electron';
import { basename } from 'node:path';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import { nowIso } from '../core/ids.js';
import { readSheet, listSheets } from './readSheet.js';
import { readRetalixBackup, type BackupSummary } from './retalixBackup.js';
import { guessMapping, stageSheet, RETALIX_STOCK_V1 } from './mapping.js';
import { validate } from './validate.js';
import { commitImport } from './importStock.js';
import { writeValidationReport } from './exportGrid.js';
import type { Mapping, Sheet, StagedProduct, ImportReport, Target } from './types.js';

/**
 * The chosen file and its validated rows live here between wizard steps.
 * Deliberately not sent to the renderer: 741 staged rows crossing IPC twice
 * per keystroke would make the mapping screen crawl on a 4GB laptop.
 */
interface Staging {
  path: string;
  sheet: Sheet;
  rows: StagedProduct[];
  report: ImportReport;
  mapping: Mapping;
}
let staging: Staging | null = null;

const TARGETS: Target[] = [
  'code', 'name', 'category', 'brand', 'cost',
  'price_retail', 'price_wholesale', 'qty', 'ignore',
];

function readMapping(raw: unknown): Mapping {
  const r = (raw ?? {}) as Record<string, unknown>;
  const columns = (r.columns ?? {}) as Record<string, unknown>;
  const out: Record<number, Target> = {};
  for (const [index, target] of Object.entries(columns)) {
    if (!TARGETS.includes(target as Target)) {
      throw new AppError('INVALID_INPUT', `Unknown column type: ${String(target)}`);
    }
    out[Number(index)] = target as Target;
  }
  if (!Object.values(out).includes('code')) {
    throw new AppError('INVALID_INPUT', 'Choose which column holds the item code.');
  }
  return { name: typeof r.name === 'string' ? r.name : 'custom', columns: out };
}

export function registerImportHandlers(branchId: number): void {
  defineHandler<void, { path: string; sheets: string[]; header: string[]; preview: unknown[][]; suggested: Mapping } | null>(
    'import:choose',
    {
      access: 'admin',
      handle: async () => {
        const picked = await dialog.showOpenDialog({
          title: 'Choose a stock file',
          filters: [{ name: 'Spreadsheets', extensions: ['xls', 'xlsx', 'csv'] }],
          properties: ['openFile'],
        });
        if (picked.canceled || !picked.filePaths[0]) return null;

        const path = picked.filePaths[0];
        const sheet = readSheet(path);
        const guessed = guessMapping(sheet.header);
        // If the guess covers the essentials, prefer it; otherwise fall back
        // to the known Retalix layout so the wizard is never blank.
        const covered = Object.values(guessed.columns).filter((t) => t !== 'ignore').length;
        staging = {
          path,
          sheet,
          rows: [],
          mapping: covered >= 4 ? guessed : RETALIX_STOCK_V1,
          report: { sourceName: basename(path), rowsRead: 0, importable: 0, skipped: [], errors: [], warnings: [], warningCounts: {}, totalCostValue: 0 },
        };
        return {
          path,
          sheets: listSheets(path),
          header: sheet.header,
          preview: sheet.rows.slice(0, 12),
          suggested: staging.mapping,
        };
      },
    },
  );

  /**
   * A Retalix backup needs no column mapping — the table layout is fixed —
   * so this goes straight from choosing the file to the validation report.
   */
  defineHandler<{ shop?: number }, { summary: BackupSummary; report: ImportReport } | null>(
    'import:chooseBackup',
    {
      access: 'admin',
      parse: (raw) => ({ shop: Number((raw as Record<string, unknown>)?.shop) || 1 }),
      handle: async (input) => {
        const picked = await dialog.showOpenDialog({
          title: 'Choose a Retalix backup',
          filters: [{ name: 'Retalix backup', extensions: ['zip'] }],
          properties: ['openFile'],
        });
        if (picked.canceled || !picked.filePaths[0]) return null;

        const path = picked.filePaths[0];
        const { summary, rows } = await readRetalixBackup(path, input.shop ?? 1);
        const { rows: kept, report } = validate(rows, basename(path));

        staging = {
          path,
          sheet: { name: 'retalix-backup', header: [], rows: [] },
          rows: kept,
          report,
          mapping: { name: 'retalix-backup', columns: {} },
        };
        return { summary, report };
      },
    },
  );

  defineHandler<Mapping, ImportReport>('import:validate', {
    access: 'admin',
    parse: readMapping,
    handle: (mapping) => {
      if (!staging) throw new AppError('CONFLICT', 'Choose a file first.');
      const staged = stageSheet(staging.sheet, mapping);
      const { rows, report } = validate(staged, basename(staging.path));
      staging = { ...staging, rows, report, mapping };
      return report;
    },
  });

  defineHandler<{ overwritePrices?: boolean }, unknown>('import:commit', {
    access: 'admin',
    parse: (raw) => ({ overwritePrices: (raw as Record<string, unknown>)?.overwritePrices !== false }),
    handle: (input, ctx) => {
      if (!staging || staging.rows.length === 0) {
        throw new AppError('CONFLICT', 'Validate the file before importing.');
      }
      const outcome = commitImport(
        getDatabase(),
        staging.rows,
        staging.report,
        { branchId, overwritePrices: input.overwritePrices !== false, profileName: staging.mapping.name },
        ctx.session,
      );
      staging = null;
      return outcome;
    },
  });

  defineHandler<void, { saved: string } | null>('import:saveReport', {
    access: 'admin',
    handle: async () => {
      if (!staging) throw new AppError('CONFLICT', 'Nothing to save.');
      const picked = await dialog.showSaveDialog({
        title: 'Save validation report',
        defaultPath: `import-warnings-${nowIso().slice(0, 10)}.xlsx`,
        filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      });
      if (picked.canceled || !picked.filePath) return null;
      await writeValidationReport(picked.filePath, staging.report);
      return { saved: picked.filePath };
    },
  });

  defineHandler<{ name: string }, { name: string }>('import:saveProfile', {
    access: 'admin',
    parse: (raw) => {
      const name = (raw as Record<string, unknown>)?.name;
      if (typeof name !== 'string' || name.trim() === '') {
        throw new AppError('INVALID_INPUT', 'Give the profile a name.');
      }
      return { name: name.trim() };
    },
    handle: (input) => {
      if (!staging) throw new AppError('CONFLICT', 'Choose a file first.');
      getDatabase()
        .prepare(
          `INSERT INTO import_profiles (name, mapping_json, created_at) VALUES (?, ?, ?)
           ON CONFLICT(name) DO UPDATE SET mapping_json = excluded.mapping_json`,
        )
        .run(input.name, JSON.stringify(staging.mapping), nowIso());
      return { name: input.name };
    },
  });

  defineHandler<void, Array<{ name: string; mapping: Mapping }>>('import:profiles', {
    access: 'admin',
    handle: () =>
      (getDatabase().prepare('SELECT name, mapping_json FROM import_profiles ORDER BY name').all() as Array<{
        name: string;
        mapping_json: string;
      }>).map((r) => ({ name: r.name, mapping: JSON.parse(r.mapping_json) as Mapping })),
  });
}
