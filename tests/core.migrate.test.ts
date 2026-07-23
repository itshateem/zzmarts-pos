import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, closeDatabase } from '../electron/core/db.js';
import { migrate, appliedMigrations } from '../electron/core/migrate.js';
import { isInside } from '../electron/core/config.js';
import { ulid, branchId, isUlid } from '../electron/core/ids.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let dir: string;

function freshDb() {
  dir = mkdtempSync(join(tmpdir(), 'zz-'));
  return openDatabase(join(dir, 'test.db'));
}

afterEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('applies every migration once and is idempotent on re-run', () => {
    const db = freshDb();
    const first = migrate(db, MIGRATIONS);
    expect(first.length).toBeGreaterThan(0);

    const second = migrate(db, MIGRATIONS);
    expect(second).toEqual([]);
    expect(appliedMigrations(db)).toHaveLength(first.length);
  });

  it('creates the auth tables with the role constraint enforced', () => {
    const db = freshDb();
    migrate(db, MIGRATIONS);

    db.prepare("INSERT INTO branches (id, code, name, created_at) VALUES (1, 'B1', 'Lahore', '2026-01-01')").run();

    expect(() =>
      db
        .prepare(
          `INSERT INTO users (uid, username, display_name, password_hash, role, branch_id, created_at, updated_at)
           VALUES ('u1','bob','Bob','x','manager',1,'now','now')`,
        )
        .run(),
    ).toThrow(); // 'manager' is not a permitted role
  });
});

describe('config guards', () => {
  it('detects a data directory nested inside the sync folder', () => {
    expect(isInside('C:/Users/a/ZZMartsPOS/data', 'C:/Users/a/ZZMartsPOS')).toBe(true);
    expect(isInside('C:\\Users\\a\\ZZMartsPOS', 'C:/Users/a/ZZMartsPOS')).toBe(true);
    expect(isInside('C:/AppData/zz', 'C:/Users/a/ZZMartsPOS')).toBe(false);
  });
});

describe('ids', () => {
  it('produces sortable, well-formed ULIDs even within one millisecond', () => {
    const now = Date.now();
    const batch = Array.from({ length: 500 }, () => ulid(now));
    expect(batch.every(isUlid)).toBe(true);
    expect(new Set(batch).size).toBe(batch.length);
    expect([...batch].sort()).toEqual(batch); // monotonic
  });

  it('prefixes branch ids so two branches can never collide', () => {
    expect(branchId(2)).toMatch(/^B2-[0-9A-HJKMNP-TV-Z]{26}$/);
  });
});

describe('env loading', () => {
  it('parses the forms people actually write, including Windows paths', async () => {
    const { parseEnv } = await import('../electron/core/env.js');
    const out = parseEnv(
      [
        '# a comment',
        'ZZ_BRANCH_ID=2',
        'ZZ_BRANCH_NAME = Karachi',
        'ZZ_SYNC_FOLDER="C:\\Users\\Nasir\\My Drive\\ZZMartsPOS"',
        "ZZ_PRINTER_NAME='POS80'",
        'BLANK=',
        'not a pair',
      ].join('\n'),
    );
    expect(out.ZZ_BRANCH_ID).toBe('2');
    expect(out.ZZ_BRANCH_NAME).toBe('Karachi');
    expect(out.ZZ_SYNC_FOLDER).toBe('C:\\Users\\Nasir\\My Drive\\ZZMartsPOS');
    expect(out.ZZ_PRINTER_NAME).toBe('POS80');
    expect(out.BLANK).toBe('');
    expect(Object.keys(out)).toHaveLength(5);
  });
});
