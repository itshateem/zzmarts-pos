/** Inventory IPC surface. */
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import * as products from './products.js';
import { reindex, findDuplicateCodes } from './reindex.js';
import * as audit from '../auth/audit.js';

export function registerInventoryHandlers(branchId: number): void {
  defineHandler<{ query?: string; limit?: number }, products.ProductRow[]>('inventory:search', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return {
        query: typeof r.query === 'string' ? r.query : '',
        limit: typeof r.limit === 'number' ? r.limit : 50,
      };
    },
    handle: (input) =>
      products.searchProducts(getDatabase(), branchId, input.query ?? '', input.limit),
  });

  defineHandler<void, { products: number; categories: number }>('inventory:summary', {
    access: 'session',
    handle: () => {
      const db = getDatabase();
      return {
        products: products.countProducts(db),
        categories: products.listCategories(db).length,
      };
    },
  });

  defineHandler<void, Array<{ id: number; name: string; products: number }>>('inventory:categories', {
    access: 'session',
    handle: () => products.listCategories(getDatabase()),
  });

  defineHandler<{ uid: string; category: string }, { uid: string }>('inventory:setCategory', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.uid !== 'string' || typeof r.category !== 'string') {
        throw new AppError('INVALID_INPUT', 'Product and category are required.');
      }
      return { uid: r.uid, category: r.category };
    },
    handle: (input, ctx) => {
      const db = getDatabase();
      const categoryId = products.ensureCategory(db, input.category);
      products.setCategory(db, input.uid, categoryId, ctx.session!.userUid);
      return { uid: input.uid };
    },
  });

  defineHandler<{ uid: string; delta: number; reason: string }, { qty: number }>(
    'inventory:adjust',
    {
      access: 'session',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        if (typeof r.uid !== 'string') throw new AppError('INVALID_INPUT', 'Product is required.');
        if (typeof r.delta !== 'number' || !Number.isFinite(r.delta)) {
          throw new AppError('INVALID_INPUT', 'Enter how many units to add or remove.');
        }
        const reason = typeof r.reason === 'string' ? r.reason.trim() : '';
        // A stock change with no reason is an unexplained loss six months later.
        if (reason.length < 3) throw new AppError('INVALID_INPUT', 'Give a reason for this adjustment.');
        return { uid: r.uid, delta: r.delta, reason };
      },
      handle: (input, ctx) => {
        const db = getDatabase();
        return db.transaction(() => {
          const product = db.prepare('SELECT id FROM products WHERE uid = ?').get(input.uid) as
            | { id: number }
            | undefined;
          if (!product) throw new AppError('NOT_FOUND', 'That product no longer exists.');

          db.prepare(
            `INSERT INTO branch_stock (product_id, branch_id, qty, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(product_id, branch_id)
             DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at`,
          ).run(product.id, branchId, input.delta, nowIso());

          db.prepare(
            `INSERT INTO stock_adjustments (id, product_id, branch_id, delta, reason, user_uid, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ).run(ulid(), product.id, branchId, input.delta, input.reason, ctx.session!.userUid, nowIso());

          audit.record(db, ctx.session, {
            entity: 'stock',
            entityId: input.uid,
            action: 'adjust',
            after: { delta: input.delta, reason: input.reason, branchId },
          });

          const row = db
            .prepare('SELECT qty FROM branch_stock WHERE product_id = ? AND branch_id = ?')
            .get(product.id, branchId) as { qty: number };
          return { qty: row.qty };
        })();
      },
    },
  );

  defineHandler<void, ReturnType<typeof reindex> & { duplicates: number }>('inventory:reindex', {
    access: 'admin',
    handle: (_p, ctx) => {
      const db = getDatabase();
      const result = reindex(db, branchId);
      audit.record(db, ctx.session, { entity: 'inventory', action: 'reindex', after: result });
      return { ...result, duplicates: findDuplicateCodes(db).length };
    },
  });
}
