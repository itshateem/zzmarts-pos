/** Cart arithmetic and the ADR-004 price-tier guardrails. */
import { describe, expect, it } from 'vitest';
import {
  addLine, allocateBillDiscount, lineTotal, resolveTier, setLineDiscount, totals,
  type CatalogueItem,
} from '../electron/sales/cart.js';

const item = (over: Partial<CatalogueItem> = {}): CatalogueItem => ({
  uid: 'u', code: 'X', name: 'Item', priceRetail: 100, priceWholesale: 80, qty: 5, ...over,
});

describe('price tier guardrails', () => {
  // 58 items in the real Lahore import have no wholesale price.
  it('blocks the wholesale tier when no wholesale price exists', () => {
    const gate = item({ code: 'GATE BARRIER', priceRetail: 110000, priceWholesale: 0 });
    const result = resolveTier(gate, 'wholesale', 'salesperson');
    expect(result.allowed).toBe(false);
  });

  it('blocks it for an admin too — a zero price is never a sale', () => {
    expect(resolveTier(item({ priceWholesale: null }), 'wholesale', 'admin').allowed).toBe(false);
  });

  // 20 items sit below cost, worst being MOTION SENSOR BRACKET at 40 vs 1150.
  it('blocks a salesperson from selling below cost at wholesale', () => {
    const bracket = item({ priceWholesale: 40, cost: 1150 });
    expect(resolveTier(bracket, 'wholesale', 'salesperson').allowed).toBe(false);
  });

  it('lets an admin override the same item', () => {
    const bracket = item({ priceWholesale: 40, cost: 1150 });
    expect(resolveTier(bracket, 'wholesale', 'admin').allowed).toBe(true);
  });

  it('does not block a salesperson when cost is hidden from them', () => {
    // A salesperson session never receives `cost`. The check must not
    // misfire into blocking every wholesale sale.
    expect(resolveTier(item({ cost: undefined }), 'wholesale', 'salesperson').allowed).toBe(true);
  });

  it('refuses an unpriced item at retail', () => {
    expect(resolveTier(item({ priceRetail: 0 }), 'retail', 'salesperson').allowed).toBe(false);
  });

  it('never leaks the cost figure in a refusal message', () => {
    const refusal = resolveTier(item({ priceWholesale: 40, cost: 1150 }), 'wholesale', 'salesperson');
    expect(refusal.allowed).toBe(false);
    if (!refusal.allowed) expect(refusal.reason).not.toContain('1150');
  });
});

describe('cart arithmetic', () => {
  it('stacks the same item at the same tier instead of repeating it', () => {
    let lines = addLine([], item({ uid: 'a' }), 2, 'retail', 'salesperson').lines;
    lines = addLine(lines, item({ uid: 'a' }), 3, 'retail', 'salesperson').lines;
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(5);
  });

  it('keeps the same item on separate lines when the tier differs', () => {
    let lines = addLine([], item({ uid: 'a' }), 1, 'retail', 'salesperson').lines;
    lines = addLine(lines, item({ uid: 'a' }), 1, 'wholesale', 'salesperson').lines;
    expect(lines).toHaveLength(2);
  });

  it('rejects a zero or negative quantity', () => {
    expect(addLine([], item(), 0, 'retail', 'salesperson').error).toBeDefined();
  });

  it('caps a line discount at the line value so a sale cannot become a refund', () => {
    let lines = addLine([], item({ uid: 'a', priceRetail: 100 }), 2, 'retail', 'salesperson').lines;
    lines = setLineDiscount(lines, 'a', 'retail', 999999);
    expect(lineTotal(lines[0])).toBe(0);
  });

  it('makes the printed total equal the sum of the printed lines', () => {
    const lines = [
      { uid: '1', code: '1', name: '1', qty: 1, tier: 'retail' as const, unitPrice: 333.33, discount: 0 },
      { uid: '2', code: '2', name: '2', qty: 1, tier: 'retail' as const, unitPrice: 666.67, discount: 0 },
    ];
    const t = totals(lines);
    expect(t.subtotal).toBe(1000);
    expect(t.total).toBe(1000);
  });

  it('allocates a bill discount with no rounding gap', () => {
    const lines = [
      { uid: '1', code: '1', name: '1', qty: 1, tier: 'retail' as const, unitPrice: 1000, discount: 0 },
      { uid: '2', code: '2', name: '2', qty: 1, tier: 'retail' as const, unitPrice: 333.33, discount: 0 },
      { uid: '3', code: '3', name: '3', qty: 1, tier: 'retail' as const, unitPrice: 666.67, discount: 0 },
    ];
    const shares = allocateBillDiscount(lines, 100);
    expect(Math.round(shares.reduce((a, b) => a + b, 0) * 100) / 100).toBe(100);
  });
});

/**
 * Oversell handling is asserted in the bills module rather than here, but the
 * rule it encodes belongs with the cart contract: a sale is never refused for
 * want of stock — the goods are already in the customer's hand — but going
 * negative must always be reported, never silent.
 */
