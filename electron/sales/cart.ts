/**
 * Cart arithmetic and price-tier rules.
 *
 * Pure — no database, no session store. Every guardrail from ADR-004 lives
 * here and is unit-tested, because this is where a salesperson could
 * otherwise hand over a PKR 110,000 gate barrier for nothing.
 */

export type Tier = 'retail' | 'wholesale';
export type Role = 'admin' | 'salesperson';

export interface CatalogueItem {
  uid: string;
  code: string;
  name: string;
  priceRetail: number | null;
  priceWholesale: number | null;
  /** Never sent to a salesperson; present only for an admin session. */
  cost?: number | null;
  qty: number;
}

export interface CartLine {
  uid: string;
  code: string;
  name: string;
  qty: number;
  tier: Tier;
  unitPrice: number;
  discount: number;
}

export interface Totals {
  itemCount: number;
  subtotal: number;
  lineDiscounts: number;
  billDiscount: number;
  discountTotal: number;
  total: number;
}

export type TierRefusal =
  | { allowed: true; price: number }
  | { allowed: false; reason: string };

/** Money is rounded to 2dp at every step so the printed total always equals
 *  the sum of the printed lines. Accumulated float error on a 60-line bill
 *  is the kind of defect a shopkeeper notices and never forgets. */
export function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * ADR-004 guardrails. Enforced here and again in the main process before a
 * sale commits — the renderer is never the only thing standing between a
 * salesperson and a zero-priced item.
 */
export function resolveTier(item: CatalogueItem, tier: Tier, role: Role): TierRefusal {
  if (tier === 'retail') {
    const price = item.priceRetail;
    if (price === null || price <= 0) {
      return { allowed: false, reason: `${item.code} has no retail price. An admin must price it first.` };
    }
    return { allowed: true, price };
  }

  const wholesale = item.priceWholesale;

  // 58 items in the Lahore import have no wholesale price. Billing them at
  // the tier would hand them over free.
  if (wholesale === null || wholesale <= 0) {
    return { allowed: false, reason: `${item.code} has no wholesale price. Sell at retail, or ask an admin to set one.` };
  }

  // 20 items sit below cost. An admin may override; a salesperson may not,
  // and is not told the cost, which they are not permitted to see.
  if (role !== 'admin' && item.cost != null && item.cost > 0 && wholesale < item.cost) {
    return { allowed: false, reason: `${item.code} cannot be sold at wholesale. Ask an admin.` };
  }

  return { allowed: true, price: wholesale };
}

export function addLine(
  lines: CartLine[],
  item: CatalogueItem,
  qty: number,
  tier: Tier,
  role: Role,
): { lines: CartLine[]; error?: string } {
  if (!Number.isFinite(qty) || qty <= 0) {
    return { lines, error: 'Enter a quantity greater than zero.' };
  }

  const resolved = resolveTier(item, tier, role);
  if (!resolved.allowed) return { lines, error: resolved.reason };

  // Same item at the same tier stacks rather than repeating on the receipt.
  const existing = lines.findIndex((l) => l.uid === item.uid && l.tier === tier);
  if (existing >= 0) {
    const next = [...lines];
    next[existing] = { ...next[existing], qty: money(next[existing].qty + qty) };
    return { lines: next };
  }

  return {
    lines: [
      ...lines,
      {
        uid: item.uid,
        code: item.code,
        name: item.name,
        qty,
        tier,
        unitPrice: resolved.price,
        discount: 0,
      },
    ],
  };
}

export function setQty(lines: CartLine[], uid: string, tier: Tier, qty: number): CartLine[] {
  if (qty <= 0) return lines.filter((l) => !(l.uid === uid && l.tier === tier));
  return lines.map((l) => (l.uid === uid && l.tier === tier ? { ...l, qty } : l));
}

export function setLineDiscount(lines: CartLine[], uid: string, tier: Tier, discount: number): CartLine[] {
  return lines.map((l) => {
    if (l.uid !== uid || l.tier !== tier) return l;
    const gross = money(l.qty * l.unitPrice);
    // A discount larger than the line turns a sale into a refund by accident.
    const capped = Math.min(Math.max(discount, 0), gross);
    return { ...l, discount: money(capped) };
  });
}

export function lineTotal(line: CartLine): number {
  return money(line.qty * line.unitPrice - line.discount);
}

export function totals(lines: CartLine[], billDiscount = 0): Totals {
  const subtotal = money(lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0));
  const lineDiscounts = money(lines.reduce((sum, l) => sum + l.discount, 0));
  const afterLines = money(subtotal - lineDiscounts);
  const bill = money(Math.min(Math.max(billDiscount, 0), afterLines));

  return {
    itemCount: money(lines.reduce((sum, l) => sum + l.qty, 0)),
    subtotal,
    lineDiscounts,
    billDiscount: bill,
    discountTotal: money(lineDiscounts + bill),
    total: money(afterLines - bill),
  };
}

/** Bill-level discount spread across lines so each stored line total is
 *  self-consistent. Remainder lands on the largest line, never as a rounding
 *  gap between the receipt and the ledger. */
export function allocateBillDiscount(lines: CartLine[], billDiscount: number): number[] {
  const gross = lines.map(lineTotal);
  const sum = money(gross.reduce((a, b) => a + b, 0));
  if (sum <= 0 || billDiscount <= 0) return lines.map(() => 0);

  const shares = gross.map((g) => money((g / sum) * billDiscount));
  const drift = money(billDiscount - shares.reduce((a, b) => a + b, 0));
  if (drift !== 0) {
    const biggest = gross.indexOf(Math.max(...gross));
    shares[biggest] = money(shares[biggest] + drift);
  }
  return shares;
}
