/** User records, login, and first-run admin creation. */
import type { Db } from '../core/db.js';
import { AppError } from '../core/result.js';
import { ulid, nowIso } from '../core/ids.js';
import { hashPassword, verifyPassword, validatePassword } from './hash.js';
import { createSession, destroySessionsForUser, type Role, type Session } from './session.js';
import * as audit from './audit.js';

export interface UserRow {
  id: number;
  uid: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  branch_id: number;
  active: number;
}

/** Safe projection — never carries password_hash. */
export interface UserView {
  uid: string;
  username: string;
  displayName: string;
  role: Role;
  branchId: number;
  active: boolean;
}

const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

function view(row: UserRow): UserView {
  return {
    uid: row.uid,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    branchId: row.branch_id,
    active: row.active === 1,
  };
}

export function countUsers(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
}

export function listUsers(db: Db): UserView[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY username').all() as UserRow[];
  return rows.map(view);
}

function findByUsername(db: Db, username: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as
    | UserRow
    | undefined;
}

function recentFailures(db: Db, username: string): number {
  const since = new Date(Date.now() - LOCKOUT_WINDOW_MS).toISOString();
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE username = ? AND ok = 0 AND created_at > ?')
    .get(username, since) as { n: number };
  return row.n;
}

function logAttempt(db: Db, username: string, ok: boolean): void {
  db.prepare('INSERT INTO login_attempts (username, ok, created_at) VALUES (?, ?, ?)').run(
    username,
    ok ? 1 : 0,
    nowIso(),
  );
}

export interface CreateUserInput {
  username: string;
  displayName: string;
  password: string;
  role: Role;
  branchId: number;
}

export async function createUser(
  db: Db,
  input: CreateUserInput,
  actor: Session | null,
): Promise<UserView> {
  const username = input.username.trim();
  if (username.length < 3) throw new AppError('INVALID_INPUT', 'Username must be at least 3 characters.');
  if (findByUsername(db, username)) throw new AppError('CONFLICT', 'That username is already taken.');

  const problem = validatePassword(input.password);
  if (problem) throw new AppError('INVALID_INPUT', problem);

  const hash = await hashPassword(input.password);
  const now = nowIso();
  const uid = ulid();

  const info = db
    .prepare(
      `INSERT INTO users (uid, username, display_name, password_hash, role, branch_id, active, created_at, updated_at, updated_by, rev)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1)`,
    )
    .run(uid, username, input.displayName.trim() || username, hash, input.role, input.branchId, now, now, actor?.userUid ?? null);

  audit.record(db, actor, {
    entity: 'user',
    entityId: uid,
    action: 'create',
    after: { username, role: input.role, branchId: input.branchId },
  });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
  return view(row);
}

export async function login(db: Db, username: string, password: string): Promise<Session> {
  const name = username.trim();

  if (recentFailures(db, name) >= LOCKOUT_THRESHOLD) {
    throw new AppError('LOCKED', 'Too many failed attempts. Wait 15 minutes or ask an admin.');
  }

  const row = findByUsername(db, name);

  // Verify even when the user is missing, against a throwaway hash, so a
  // wrong username and a wrong password take the same time to fail.
  const stored = row?.password_hash ?? '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const passwordOk = await verifyPassword(stored, password);

  if (!row || !passwordOk || row.active !== 1) {
    logAttempt(db, name, false);
    // One message for every failure mode. Never reveal which part was wrong.
    throw new AppError('UNAUTHENTICATED', 'Incorrect username or password.');
  }

  logAttempt(db, name, true);
  const session = createSession({
    userId: row.id,
    userUid: row.uid,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    branchId: row.branch_id,
  });

  audit.record(db, session, { entity: 'session', entityId: row.uid, action: 'login' });
  return session;
}

export async function changePassword(
  db: Db,
  targetUid: string,
  newPassword: string,
  actor: Session,
): Promise<void> {
  const problem = validatePassword(newPassword);
  if (problem) throw new AppError('INVALID_INPUT', problem);

  const row = db.prepare('SELECT * FROM users WHERE uid = ?').get(targetUid) as UserRow | undefined;
  if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.');

  const hash = await hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ?, updated_by = ?, rev = rev + 1 WHERE uid = ?').run(
    hash,
    nowIso(),
    actor.userUid,
    targetUid,
  );

  // Force a fresh sign-in everywhere that account was open.
  destroySessionsForUser(row.id);
  audit.record(db, actor, { entity: 'user', entityId: targetUid, action: 'password_change' });
}

export function setActive(db: Db, targetUid: string, active: boolean, actor: Session): void {
  const row = db.prepare('SELECT * FROM users WHERE uid = ?').get(targetUid) as UserRow | undefined;
  if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.');

  if (!active && row.role === 'admin') {
    const admins = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1")
      .get() as { n: number };
    if (admins.n <= 1) {
      throw new AppError('CONFLICT', 'This is the last active admin. Create another before deactivating this one.');
    }
  }

  db.prepare('UPDATE users SET active = ?, updated_at = ?, updated_by = ?, rev = rev + 1 WHERE uid = ?').run(
    active ? 1 : 0,
    nowIso(),
    actor.userUid,
    targetUid,
  );
  if (!active) destroySessionsForUser(row.id);

  audit.record(db, actor, {
    entity: 'user',
    entityId: targetUid,
    action: active ? 'activate' : 'deactivate',
  });
}
