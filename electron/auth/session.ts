/**
 * Sessions live in main-process memory only.
 *
 * The renderer holds an opaque token and nothing else — no role, no branch,
 * no user id it could tamper with. Every IPC call re-resolves the session
 * here, so a modified renderer cannot promote itself to admin.
 */
import { randomBytes } from 'node:crypto';

export type Role = 'admin' | 'salesperson';

export interface Session {
  token: string;
  userId: number;
  userUid: string;
  username: string;
  displayName: string;
  role: Role;
  branchId: number;
  createdAt: number;
  lastSeenAt: number;
}

/** Public shape sent to the renderer. Deliberately excludes the token. */
export interface SessionView {
  username: string;
  displayName: string;
  role: Role;
  branchId: number;
}

const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // a long shop day

const sessions = new Map<string, Session>();

export function createSession(
  user: Omit<Session, 'token' | 'createdAt' | 'lastSeenAt'>,
): Session {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const session: Session = { ...user, token, createdAt: now, lastSeenAt: now };
  sessions.set(token, session);
  return session;
}

export function resolveSession(token: unknown): Session | null {
  if (typeof token !== 'string' || token.length === 0) return null;
  const session = sessions.get(token);
  if (!session) return null;

  if (Date.now() - session.lastSeenAt > IDLE_TIMEOUT_MS) {
    sessions.delete(token);
    return null;
  }
  session.lastSeenAt = Date.now();
  return session;
}

export function destroySession(token: string): void {
  sessions.delete(token);
}

/** Used when a user is deactivated or their role changes mid-shift. */
export function destroySessionsForUser(userId: number): void {
  for (const [token, s] of sessions) {
    if (s.userId === userId) sessions.delete(token);
  }
}

export function toView(session: Session): SessionView {
  return {
    username: session.username,
    displayName: session.displayName,
    role: session.role,
    branchId: session.branchId,
  };
}

export function activeCount(): number {
  return sessions.size;
}
