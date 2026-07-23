/**
 * Rebuilds the search index and repairs derived state.
 *
 * Run after every import and on demand from Settings. The acceptance test is
 * blunt: after reindex, every imported item must be findable by its old code,
 * its new code, or its name.
 */
import type { Db } from '../core/db.js';

export interface ReindexReport {
  products: number;
  indexed: number;
  stockRowsCreated: number;
  durationMs: number;
}

export function reindex(db: Db, branchId: number): ReindexReport {
  const started = Date.now();

  const result = db.transaction(() => {
    // FTS5 external-content tables are rebuilt wholesale rather than patched;
    // a partial index is worse than none because it fails silently.
    db.exec("INSERT INTO products_fts(products_fts) VALUES('delete-all')");
    db.exec(`
      INSERT INTO products_fts(rowid, code, legacy_code, name, brand)
      SELECT id, code, COALESCE(legacy_code, ''), name, COALESCE(brand, '')
      FROM products WHERE active = 1
    `);

    // Every active product needs a stock row for this branch, or it cannot
    // be sold here — it would simply not appear in a stock-joined query.
    const created = db
      .prepare(
        `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at)
         SELECT p.id, ?, 0, datetime('now') FROM products p
         WHERE p.active = 1
           AND NOT EXISTS (
             SELECT 1 FROM branch_stock bs WHERE bs.product_id = p.id AND bs.branch_id = ?
           )`,
      )
      .run(branchId, branchId).changes;

    const products = (db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number }).n;
    const indexed = (db.prepare('SELECT COUNT(*) AS n FROM products_fts').get() as { n: number }).n;
    return { products, indexed, stockRowsCreated: created };
  })();

  db.exec('ANALYZE');
  return { ...result, durationMs: Date.now() - started };
}

/** Codes that collide once case is ignored. Should be empty after an import. */
export function findDuplicateCodes(db: Db): Array<{ code: string; n: number }> {
  return db
    .prepare(
      `SELECT LOWER(code) AS code, COUNT(*) AS n FROM products
       GROUP BY LOWER(code) HAVING COUNT(*) > 1 ORDER BY n DESC`,
    )
    .all() as Array<{ code: string; n: number }>;
}
