/**
 * Discount schemes.
 *
 * The resolution rules are pure functions so they can be tested without a
 * database. Discounts are the part of a POS most likely to be argued about
 * at the counter, so the arithmetic needs to be provably right.
 */

export type Kind = 'percent' | 'flat';
export type Scope = 'item' | 'bill';

export interface Scheme {
  uid: string;
  name: string;
  kind: Kind;
  scope: Scope;
  value: number;
  startsOn: string | null;
  endsOn: string | null;
  active: boolean;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A scheme applies if it is active and today falls inside its window. */
export function isLive(scheme: Scheme, today: string): boolean {
  if (!scheme.active) return false;
  if (scheme.startsOn && today < scheme.startsOn) return false;
  if (scheme.endsOn && today > scheme.endsOn) return false;
  return true;
}

export function liveSchemes(schemes: Scheme[], today: string): Scheme[] {
  return schemes.filter((s) => isLive(s, today));
}

/**
 * The discount a scheme produces against a given amount.
 *
 * Always capped at the amount itself. An unbounded flat discount on a small
 * line turns a sale into a refund, which is exactly the kind of mistake that
 * only surfaces at the end of the month.
 */
export function discountFor(scheme: Scheme, amount: number): number {
  if (amount <= 0) return 0;
  const raw = scheme.kind === 'percent' ? (amount * scheme.value) / 100 : scheme.value;
  return round2(Math.min(Math.max(raw, 0), amount));
}

export interface SchemeProblem {
  field: string;
  message: string;
}

/** Validation shared by the IPC layer and the form, so both agree. */
export function validateScheme(input: {
  name: string;
  kind: Kind;
  value: number;
  startsOn?: string | null;
  endsOn?: string | null;
}): SchemeProblem[] {
  const problems: SchemeProblem[] = [];

  if (input.name.trim().length < 2) {
    problems.push({ field: 'name', message: 'Give the scheme a name staff will recognise.' });
  }
  if (!Number.isFinite(input.value) || input.value <= 0) {
    problems.push({ field: 'value', message: 'The discount must be more than zero.' });
  }
  if (input.kind === 'percent' && input.value > 100) {
    problems.push({ field: 'value', message: 'A percentage cannot be over 100.' });
  }
  if (input.startsOn && input.endsOn && input.startsOn > input.endsOn) {
    problems.push({ field: 'endsOn', message: 'The end date is before the start date.' });
  }
  return problems;
}

export interface AppliedDiscount {
  schemeUid: string;
  schemeName: string;
  amount: number;
}

/**
 * Applies one item-scope scheme to a line and one bill-scope scheme to the
 * total. Deliberately not stacking: two schemes on one line is a dispute
 * waiting to happen, and nobody can explain the resulting number to a
 * customer. The cashier picks one.
 */
export function applyToLine(scheme: Scheme | null, lineGross: number): AppliedDiscount | null {
  if (!scheme || scheme.scope !== 'item') return null;
  const amount = discountFor(scheme, lineGross);
  return amount === 0 ? null : { schemeUid: scheme.uid, schemeName: scheme.name, amount };
}

export function applyToBill(scheme: Scheme | null, afterLines: number): AppliedDiscount | null {
  if (!scheme || scheme.scope !== 'bill') return null;
  const amount = discountFor(scheme, afterLines);
  return amount === 0 ? null : { schemeUid: scheme.uid, schemeName: scheme.name, amount };
}
