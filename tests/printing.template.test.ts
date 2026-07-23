/** The Retalix template DSL, carried forward. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, fallbackReceipt } from '../electron/printing/template.js';

const W = 48;
const SALE = readFileSync(join(process.cwd(), 'electron/printing/templates/Sale.txt'), 'utf8');

const TOKENS = {
  COMPANY: 'ZZ MARTS', ADDRESS1: 'Hall Road, Lahore', ADDRESS2: 'Punjab',
  PHONE: '0300-1234567', BILL_NO: 'B1-000147', DATE: '22-07-2026', TIME: '14:32',
  BRANCH: 'Lahore', CASHIER: 'Nasir Latif', LOGO: '',
  ITEM_COUNT: 3, SUBTOTAL: '12,400.00', DISCOUNT: '400.00', TOTAL: '12,000.00',
  PAYMENT_METHOD: 'Cash',
};

const ITEMS = [
  { NAME: '5MP AHD CAMERA', QTY: '2', PRICE: '4,000.00', LINE_DISCOUNT: '0.00', LINE_TOTAL: '8,000.00' },
  {
    NAME: '110V-220V 30WATTS 30MM PIR SENSOR WITH LONG BRACKET',
    QTY: '1', PRICE: '3,200.00', LINE_DISCOUNT: '400.00', LINE_TOTAL: '2,800.00',
  },
];

describe('legacy DSL rules', () => {
  it('strips comment lines', () => {
    const out = render('> hidden\nvisible', { width: W, tokens: {} });
    expect(out.lines).toEqual(['visible']);
  });

  it('treats ">" as a field toggle — deleting one character switches it on', () => {
    const off = render('>Customer : <CUSTOMER>', { width: W, tokens: { CUSTOMER: 'Ahmed' } });
    expect(off.lines).toEqual([]);
    const on = render('Customer : <CUSTOMER>', { width: W, tokens: { CUSTOMER: 'Ahmed' } });
    expect(on.lines[0]).toContain('Ahmed');
  });

  it('preserves literal spacing exactly', () => {
    const out = render('Date         : <DATE>', { width: W, tokens: { DATE: '22-07-2026' } });
    expect(out.lines[0]).toBe('Date         : 22-07-2026');
  });
});

describe('width directives', () => {
  it('right-aligns money into a fixed column', () => {
    const out = render('Total<TOTAL:12>', { width: W, tokens: { TOTAL: '1,200.00' } });
    expect(out.lines[0]).toBe('Total    1,200.00');
  });

  it('left-aligns with a negative width', () => {
    const out = render('<NAME:-10>|', { width: W, tokens: { NAME: 'AB' } });
    expect(out.lines[0]).toBe('AB        |');
  });
});

describe('safety', () => {
  it('never prints a raw token when one is missing', () => {
    const out = render('X: <NOPE>', { width: W, tokens: {} });
    expect(out.lines[0]).toBe('X: ');
    expect(out.unknown).toEqual(['NOPE']);
  });

  it('wraps a long product name instead of truncating it', () => {
    const long = 'A'.repeat(20) + ' ' + 'B'.repeat(20) + ' ' + 'C'.repeat(20);
    const out = render(long, { width: W, tokens: {} });
    expect(out.lines.length).toBeGreaterThan(1);
    expect(out.lines.join(' ')).toContain('C'.repeat(20));
  });
});

describe('the shipped Sale template', () => {
  const out = render(SALE, { width: W, tokens: TOKENS, items: ITEMS });

  it('never exceeds 48 columns on an 80mm printer', () => {
    expect(out.lines.filter((l) => l.length > W)).toEqual([]);
  });

  it('resolves every token it uses', () => {
    expect(out.unknown).toEqual([]);
  });

  it('repeats the item block once per line', () => {
    expect(out.lines.filter((l) => l.includes('5MP AHD CAMERA'))).toHaveLength(1);
    expect(out.lines.some((l) => l.includes('8,000.00'))).toBe(true);
  });

  it('aligns the total into the money column', () => {
    const total = out.lines.find((l) => l.startsWith('TOTAL'));
    expect(total).toBeDefined();
    expect(total!.endsWith('12,000.00')).toBe(true);
  });
});

describe('fallback', () => {
  it('produces a usable receipt when a template is unreadable', () => {
    const lines = fallbackReceipt({ width: W, tokens: TOKENS, items: ITEMS });
    expect(lines.join('\n')).toContain('ZZ MARTS');
    expect(lines.join('\n')).toContain('12,000.00');
  });
});
