/**
 * Commits validated rows to the catalogue.
 *
 * Idempotent on code: re-importing a corrected file updates in place rather
 * than duplicating, which is what makes "export the warnings, fix them,
 * import again" a safe loop rather than a destructive one.
 */
import type { Db } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import { ensureCategory } from '../inventory/products.js';
import { reindex, type ReindexReport } from '../inventory/reindex.js';
import * as audit from '../auth/audit.js';
import type { Session } from '../auth/session.js';
import type { ImportReport, StagedProduct } from './types.js';

export interface ImportOutcome {
  report: ImportReport;
  created: number;
  updated: number;
  reindexed: ReindexReport;
  runId: string;
}

export interface ImportOptions {
  branchId: number;
  /** When false, prices and costs of existing products are left alone. */
  overwritePrices: boolean;
  profileName?: string;
}

export function commitImport(
  db: Db,
  rows: StagedProduct[],
  report: ImportReport,
  options: ImportOptions,
  actor: Session | null,
): ImportOutcome {
  const now = nowIso();
  const runId = ulid();
  let created = 0;
  let updated = 0;

  db.transaction(() => {
    const findByCode = db.prepare('SELECT id, uid FROM products WHERE code = ? COLLATE NOCASE');

    const insert = db.prepare(
      `INSERT INTO products
         (uid, code, legacy_code, name, category_id, brand, cost,
          price_retail, price_wholesale, needs_description,
          created_at, updated_at, updated_by, updated_branch)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const updateAll = db.prepare(
      `UPDATE products SET name = ?, legacy_code = ?, category_id = ?, brand = ?,
              cost = ?, price_retail = ?, price_wholesale = ?, needs_description = ?,
              updated_at = ?, updated_by = ?, updated_branch = ?, rev = rev + 1
        WHERE id = ?`,
    );

    const updateNamesOnly = db.prepare(
      `UPDATE products SET name = ?, legacy_code = ?, needs_description = ?,
              updated_at = ?, updated_by = ?, updated_branch = ?, rev = rev + 1
        WHERE id = ?`,
    );

    const upsertStock = db.prepare(
      `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(product_id, branch_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at`,
    );

    const categoryCache = new Map<string, number>();
    const categoryFor = (name: string | null): number => {
      const key = (name ?? 'Uncategorized').trim() || 'Uncategorized';
      let id = categoryCache.get(key.toLowerCase());
      if (id === undefined) {
        id = ensureCategory(db, key);
        categoryCache.set(key.toLowerCase(), id);
      }
      return id;
    };

    for (const row of rows) {
      const needsDescription = row.name === row.code ? 1 : 0;
      const existing = findByCode.get(row.code) as { id: number; uid: string } | undefined;
      let productId: number;

      if (existing) {
        productId = existing.id;
        if (options.overwritePrices) {
          updateAll.run(
            row.name,
            row.legacyCode || null,
            categoryFor(row.category),
            row.brand,
            row.cost,
            row.priceRetail,
            row.priceWholesale,
            needsDescription,
            now,
            actor?.userUid ?? null,
            options.branchId,
            productId,
          );
        } else {
          updateNamesOnly.run(
            row.name,
            row.legacyCode || null,
            needsDescription,
            now,
            actor?.userUid ?? null,
            options.branchId,
            productId,
          );
        }
        updated++;
      } else {
        const info = insert.run(
          ulid(),
          row.code,
          row.legacyCode || null,
          row.name,
          categoryFor(row.category),
          row.brand,
          row.cost,
          row.priceRetail,
          row.priceWholesale,
          needsDescription,
          now,
          now,
          actor?.userUid ?? null,
          options.branchId,
        );
        productId = Number(info.lastInsertRowid);
        created++;
      }

      // Quantities are per branch: this file describes one branch's shelves.
      upsertStock.run(productId, options.branchId, row.qty, now);
    }

    db.prepare(
      `INSERT INTO import_runs
         (id, branch_id, source_name, profile_name, rows_read, imported, updated,
          skipped, warnings, report_json, user_uid, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      runId,
      options.branchId,
      report.sourceName,
      options.profileName ?? null,
      report.rowsRead,
      created,
      updated,
      report.skipped.length,
      report.warnings.length,
      JSON.stringify(report),
      actor?.userUid ?? null,
      now,
    );

    audit.record(db, actor, {
      entity: 'import',
      entityId: runId,
      action: 'stock_import',
      after: {
        source: report.sourceName,
        created,
        updated,
        skipped: report.skipped.length,
        warnings: report.warnings.length,
      },
    });
  })();

  return { report, created, updated, reindexed: reindex(db, options.branchId), runId };
}
