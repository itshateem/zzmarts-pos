/** Product reads and searches. Writes that come from import live in importStock. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';

export interface ProductRow {
  id: number;
  uid: string;
  code: string;
  legacy_code: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  cost: number | null;
  price_retail: number | null;
  price_wholesale: number | null;
  qty: number;
  needs_description: number;
}

const SELECT = `
  SELECT p.id, p.uid, p.code, p.legacy_code, p.name, p.brand,
         c.name AS category, p.cost, p.price_retail, p.price_wholesale,
         COALESCE(bs.qty, 0) AS qty, p.needs_description
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN branch_stock bs ON bs.product_id = p.id AND bs.branch_id = ?
   WHERE p.active = 1`;

export function listProducts(db: Db, branchId: number, limit = 200, offset = 0): ProductRow[] {
  return db
    .prepare(`${SELECT} ORDER BY p.name LIMIT ? OFFSET ?`)
    .all(branchId, Math.min(limit, 500), offset) as ProductRow[];
}

export function countProducts(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM products WHERE active = 1').get() as { n: number }).n;
}

/**
 * Keyboard-first search over code, legacy code, name and brand.
 *
 * Falls back to a LIKE scan when FTS rejects the query — a cashier typing
 * "8-598-834" or a bare quote must never see a syntax error mid-sale.
 */
export function searchProducts(db: Db, branchId: number, query: string, limit = 50): ProductRow[] {
  const trimmed = query.trim();
  if (trimmed === '') return listProducts(db, branchId, limit);

  const prefix = trimmed.replace(/["*]/g, ' ').trim();
  if (prefix !== '') {
    try {
      return db
        .prepare(
          `${SELECT} AND p.id IN (
             SELECT rowid FROM products_fts WHERE products_fts MATCH ?
           ) ORDER BY p.name LIMIT ?`,
        )
        .all(branchId, `"${prefix}"*`, limit) as ProductRow[];
    } catch {
      // fall through to LIKE
    }
  }

  const like = `%${trimmed}%`;
  return db
    .prepare(
      `${SELECT} AND (p.code LIKE ? OR p.legacy_code LIKE ? OR p.name LIKE ?)
       ORDER BY p.name LIMIT ?`,
    )
    .all(branchId, like, like, like, limit) as ProductRow[];
}

export function getByCode(db: Db, branchId: number, code: string): ProductRow | undefined {
  return db.prepare(`${SELECT} AND p.code = ? COLLATE NOCASE`).get(branchId, code) as
    | ProductRow
    | undefined;
}

export function ensureCategory(db: Db, name: string): number {
  const clean = name.trim() || 'Uncategorized';
  const found = db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').get(clean) as
    | { id: number }
    | undefined;
  if (found) return found.id;

  const info = db
    .prepare('INSERT INTO categories (uid, name, updated_at) VALUES (?, ?, ?)')
    .run(ulid(), clean, nowIso());
  return Number(info.lastInsertRowid);
}

export function listCategories(db: Db): Array<{ id: number; name: string; products: number }> {
  return db
    .prepare(
      `SELECT c.id, c.name, COUNT(p.id) AS products
         FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.active = 1
        GROUP BY c.id ORDER BY c.name`,
    )
    .all() as Array<{ id: number; name: string; products: number }>;
}

export function setCategory(db: Db, productUid: string, categoryId: number, actorUid: string): void {
  const info = db
    .prepare(
      `UPDATE products SET category_id = ?, updated_at = ?, updated_by = ?, rev = rev + 1
        WHERE uid = ?`,
    )
    .run(categoryId, nowIso(), actorUid, productUid);
  if (info.changes === 0) throw new AppError('NOT_FOUND', 'That product no longer exists.');
}
