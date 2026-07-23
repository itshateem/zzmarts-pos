/** Discount arithmetic and WhatsApp phone handling. Both pure. */
import { describe, expect, it } from 'vitest';
import { isLive, discountFor, validateScheme, applyToLine, applyToBill, type Scheme } from '../electron/discounts/schemes.js';
import { normalisePhone, buildWaLink, shareMessage } from '../electron/whatsapp/share.js';

const scheme = (over: Partial<Scheme> = {}): Scheme => ({
  uid: 'u', name: 'Eid offer', kind: 'percent', scope: 'item',
  value: 10, startsOn: null, endsOn: null, active: true, ...over,
});

describe('discount windows', () => {
  it('is live when open-ended and active', () => {
    expect(isLive(scheme(), '2026-07-22')).toBe(true);
  });
  it('is not live before it starts or after it ends', () => {
    expect(isLive(scheme({ startsOn: '2026-08-01' }), '2026-07-22')).toBe(false);
    expect(isLive(scheme({ endsOn: '2026-07-01' }), '2026-07-22')).toBe(false);
  });
  it('is live on the boundary days themselves', () => {
    expect(isLive(scheme({ startsOn: '2026-07-22', endsOn: '2026-07-22' }), '2026-07-22')).toBe(true);
  });
  it('respects the active flag regardless of dates', () => {
    expect(isLive(scheme({ active: false }), '2026-07-22')).toBe(false);
  });
});

describe('discount amounts', () => {
  it('takes a percentage of the amount', () => {
    expect(discountFor(scheme({ value: 10 }), 1000)).toBe(100);
  });
  it('caps a flat discount at the amount, so a sale cannot become a refund', () => {
    expect(discountFor(scheme({ kind: 'flat', value: 5000 }), 100)).toBe(100);
  });
  it('is never negative', () => {
    expect(discountFor(scheme({ kind: 'flat', value: 50 }), 0)).toBe(0);
  });
  it('rejects a percentage over 100, and accepts exactly 100', () => {
    expect(validateScheme({ name: 'Eid offer', kind: 'percent', value: 120 })).not.toHaveLength(0);
    expect(validateScheme({ name: 'Eid offer', kind: 'percent', value: 100 })).toHaveLength(0);
  });
  it('rejects a name too short for staff to recognise', () => {
    expect(validateScheme({ name: 'x', kind: 'percent', value: 10 })).not.toHaveLength(0);
  });
  it('rejects an end date before the start date', () => {
    expect(
      validateScheme({ name: 'Eid offer', kind: 'flat', value: 10, startsOn: '2026-08-01', endsOn: '2026-07-01' }),
    ).not.toHaveLength(0);
  });
});

describe('discount scope', () => {
  it('does not apply a bill-scope scheme to a single line', () => {
    expect(applyToLine(scheme({ scope: 'bill' }), 1000)).toBeNull();
  });
  it('does not apply an item-scope scheme to the bill total', () => {
    expect(applyToBill(scheme({ scope: 'item' }), 1000)).toBeNull();
  });
  it('names the scheme it applied, so a receipt can explain the deduction', () => {
    const applied = applyToLine(scheme({ scope: 'item', name: 'Eid offer' }), 1000);
    expect(applied?.schemeName).toBe('Eid offer');
    expect(applied?.amount).toBe(100);
  });
});

describe('phone numbers for wa.me', () => {
  // Staff type numbers the way they are written locally. A wa.me link built
  // from "0300-1234567" opens an empty chat and nobody knows why.
  it.each([
    ['0300-1234567', '923001234567'],
    ['03001234567', '923001234567'],
    ['0300 123 4567', '923001234567'],
    ['+92 300 1234567', '923001234567'],
    ['92 300 1234567', '923001234567'],
    ['0092 300 1234567', '923001234567'],
    ['3001234567', '923001234567'],
    ['042-35551234', '924235551234'],
  ])('normalises %s', (input, expected) => {
    const result = normalisePhone(input);
    expect(result.ok).toBe(true);
    expect(result.e164).toBe(expected);
  });

  it.each(['', 'abc', '12', '99'])('rejects %s with an explanation', (input) => {
    const result = normalisePhone(input);
    expect(result.ok).toBe(false);
    expect(result.message.length).toBeGreaterThan(0);
  });

  it('builds a wa.me link from the international form', () => {
    expect(buildWaLink('0300-1234567', 'hello').url).toContain('wa.me/923001234567');
  });

  it('still opens WhatsApp when the number is unusable, rather than failing', () => {
    const link = buildWaLink('nonsense', 'hello');
    expect(link.url).toBe('https://wa.me/?text=hello');
    expect(link.phone.ok).toBe(false);
  });
});

describe('share message', () => {
  it('reads like something a shopkeeper would type', () => {
    const text = shareMessage({
      company: 'ZZ Marts', documentKind: 'quotation', reference: 'Q1-00007',
      total: '12,000.00', customerName: 'Ahmed', validUntil: '2026-08-05',
    });
    expect(text).toContain('Dear Ahmed');
    expect(text).toContain('Q1-00007');
    expect(text).toContain('Valid until 2026-08-05');
  });
});
