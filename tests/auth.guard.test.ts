import { describe, expect, it } from 'vitest';
import { redactCosts, requireAdmin, requireRole, REDACTED_FIELDS } from '../electron/auth/guard.js';
import type { Session } from '../electron/auth/session.js';

function session(role: 'admin' | 'salesperson'): Session {
  return {
    token: 't',
    userId: 1,
    userUid: 'u1',
    username: 'test',
    displayName: 'Test',
    role,
    branchId: 1,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
  };
}

describe('role guards', () => {
  it('rejects an absent session', () => {
    expect(() => requireAdmin(null)).toThrow(/Sign in/);
  });

  it('rejects a salesperson from admin-only work', () => {
    expect(() => requireAdmin(session('salesperson'))).toThrow(/does not have access/);
  });

  it('admits an admin', () => {
    expect(requireRole(session('admin'), 'admin').role).toBe('admin');
  });
});

describe('cost redaction', () => {
  const product = { code: 'A1055', name: '5MP AHD CAMERA', price_retail: 4500, cost: 3100 };

  it('leaves admin data untouched', () => {
    expect(redactCosts(session('admin'), product)).toEqual(product);
  });

  it('strips cost for a salesperson', () => {
    const out = redactCosts(session('salesperson'), product) as Record<string, unknown>;
    expect(out.cost).toBeUndefined();
    expect(out.price_retail).toBe(4500);
  });

  it('strips cost nested inside arrays and joined rows', () => {
    const report = {
      branch: 'Lahore',
      lines: [{ name: 'X', qty: 2, cost_snapshot: 900, profit: 400 }],
      totals: { stock_value: 3_435_185, units: 741 },
    };
    const out = JSON.stringify(redactCosts(session('salesperson'), report));
    for (const field of REDACTED_FIELDS) {
      expect(out).not.toContain(field);
    }
    expect(out).toContain('Lahore');
    expect(out).toContain('741');
  });

  it('never redacts for an admin even deep in a structure', () => {
    const out = redactCosts(session('admin'), { a: { b: [{ cost: 5 }] } }) as never;
    expect(JSON.stringify(out)).toContain('cost');
  });
});
