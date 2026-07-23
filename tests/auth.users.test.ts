import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, closeDatabase, type Db } from '../electron/core/db.js';
import { migrate } from '../electron/core/migrate.js';
import { createUser, login, countUsers, setActive } from '../electron/auth/users.js';
import { validatePassword } from '../electron/auth/hash.js';

const MIGRATIONS = join(process.cwd(), 'electron', 'migrations');
let dir: string;

function setup(): Db {
  dir = mkdtempSync(join(tmpdir(), 'zz-u-'));
  const db = openDatabase(join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO branches (id, code, name, created_at) VALUES (1,'B1','Lahore','2026-01-01')").run();
  return db;
}

afterEach(() => {
  closeDatabase();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('passwords', () => {
  it('rejects anything under eight characters', () => {
    expect(validatePassword('short1')).toMatch(/at least 8/);
    expect(validatePassword('longenough1')).toBeNull();
  });
});

describe('users', () => {
  it('creates a user and signs them in', async () => {
    const db = setup();
    expect(countUsers(db)).toBe(0);

    await createUser(
      db,
      { username: 'nasir', displayName: 'Nasir Latif', password: 'correct-horse', role: 'admin', branchId: 1 },
      null,
    );
    expect(countUsers(db)).toBe(1);

    const session = await login(db, 'nasir', 'correct-horse');
    expect(session.role).toBe('admin');
    expect(session.token).toHaveLength(43);
  });

  it('never stores the password in readable form', async () => {
    const db = setup();
    await createUser(
      db,
      { username: 'ali', displayName: 'Ali', password: 'super-secret-1', role: 'salesperson', branchId: 1 },
      null,
    );
    const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('ali') as {
      password_hash: string;
    };
    expect(row.password_hash).not.toContain('super-secret-1');
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
  });

  it('gives the same message for a wrong password and an unknown user', async () => {
    const db = setup();
    await createUser(
      db,
      { username: 'ali', displayName: 'Ali', password: 'super-secret-1', role: 'salesperson', branchId: 1 },
      null,
    );
    const wrongPassword = await login(db, 'ali', 'nope').catch((e: Error) => e.message);
    const noSuchUser = await login(db, 'ghost', 'nope').catch((e: Error) => e.message);
    expect(wrongPassword).toBe(noSuchUser);
  });

  it('locks an account after five failures', async () => {
    const db = setup();
    await createUser(
      db,
      { username: 'ali', displayName: 'Ali', password: 'super-secret-1', role: 'salesperson', branchId: 1 },
      null,
    );
    for (let i = 0; i < 5; i++) await login(db, 'ali', 'wrong').catch(() => undefined);
    // Correct password, but the account is now locked out.
    await expect(login(db, 'ali', 'super-secret-1')).rejects.toThrow(/Too many failed attempts/);
  });

  it('refuses to deactivate the last remaining admin', async () => {
    const db = setup();
    await createUser(
      db,
      { username: 'boss', displayName: 'Boss', password: 'admin-password', role: 'admin', branchId: 1 },
      null,
    );
    const session = await login(db, 'boss', 'admin-password');
    const uid = (db.prepare('SELECT uid FROM users WHERE username = ?').get('boss') as { uid: string }).uid;
    expect(() => setActive(db, uid, false, session)).toThrow(/last active admin/);
  });

  it('writes an audit row for every login', async () => {
    const db = setup();
    await createUser(
      db,
      { username: 'ali', displayName: 'Ali', password: 'super-secret-1', role: 'salesperson', branchId: 1 },
      null,
    );
    await login(db, 'ali', 'super-secret-1');
    const n = db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'login'").get() as { n: number };
    expect(n.n).toBe(1);
  });
});
