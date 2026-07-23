/**
 * Role enforcement and cost redaction.
 *
 * This is the security boundary named in the spec: a Salesperson must never
 * see cost or profit. Enforcement happens HERE, in the main process, before
 * data is serialised across IPC — not in React, where hiding a column is a
 * stylesheet, not a control.
 */
import { AppError } from '../core/result.js';
import type { Role, Session } from './session.js';

/** Fields a salesperson must never receive. Extend as modules land. */
const COST_FIELDS = [
  'cost',
  'cost_snapshot',
  'costSnapshot',
  'avg_cost',
  'profit',
  'margin',
  'stock_value',
  'total_cost',
] as const;

export function requireSession(session: Session | null): Session {
  if (!session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return session;
}

export function requireRole(session: Session | null, ...roles: Role[]): Session {
  const s = requireSession(session);
  if (!roles.includes(s.role)) {
    throw new AppError('FORBIDDEN', 'Your account does not have access to this.');
  }
  return s;
}

export function requireAdmin(session: Session | null): Session {
  return requireRole(session, 'admin');
}

export function isAdmin(session: Session | null): boolean {
  return session?.role === 'admin';
}

/**
 * Strips cost-bearing fields for non-admins. Recurses through arrays and
 * nested objects so a joined row or a report block cannot leak a cost
 * that a top-level check would miss.
 */
export function redactCosts<T>(session: Session | null, value: T): T {
  if (isAdmin(session)) return value;
  return strip(value) as T;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;

  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if ((COST_FIELDS as readonly string[]).includes(key)) continue;
    out[key] = strip(v);
  }
  return out;
}

/** Exposed for tests so the field list cannot drift silently. */
export const REDACTED_FIELDS: readonly string[] = COST_FIELDS;
