import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { inventory, pkr, type Product } from '../core/inventoryApi.js';
import { sales, type SaleResult, type Tier } from '../core/salesApi.js';
import { Button, Field, Notice } from '../ui/primitives.js';
import { BillLines } from './BillLines.js';
import type { Line } from './types.js';
import type { SessionView } from '../core/api.js';

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (s: string) => (s.trim() === '' ? 0 : Number(s) || 0);

export function BillingScreen({ user }: { user: SessionView }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Product[]>([]);
  const [cursor, setCursor] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [billDiscount, setBillDiscount] = useState(0);
  const [tendered, setTendered] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SaleResult | null>(null);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (query.trim() === '') {
      setHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      const result = await inventory.search(query, 8);
      if (result.ok) {
        setHits(result.data);
        setCursor(0);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [query]);

  const totals = useMemo(() => {
    const subtotal = round(lines.reduce((s, l) => s + num(l.qty) * num(l.unitPrice), 0));
    const lineDisc = round(lines.reduce((s, l) => s + num(l.discount), 0));
    const capped = Math.min(Math.max(billDiscount, 0), round(subtotal - lineDisc));
    return {
      subtotal,
      discount: round(lineDisc + capped),
      total: round(subtotal - lineDisc - capped),
      count: round(lines.reduce((s, l) => s + num(l.qty), 0)),
    };
  }, [lines, billDiscount]);

  const add = useCallback(
    (product: Product, tier: Tier) => {
      const price = tier === 'wholesale' ? product.price_wholesale : product.price_retail;
      if (!price || price <= 0) {
        setError(
          tier === 'wholesale'
            ? `${product.code} has no wholesale price. Sell at retail, or ask an admin to set one.`
            : `${product.code} has no retail price. An admin must price it first.`,
        );
        return;
      }
      setError(null);
      setLines((current) => {
        const at = current.findIndex((l) => l.uid === product.uid && l.tier === tier);
        if (at >= 0) {
          const next = [...current];
          next[at] = { ...next[at], qty: String(num(next[at].qty) + 1) };
          return next;
        }
        return [
          ...current,
          {
            uid: product.uid, code: product.code, name: product.name,
            qty: '1', tier, unitPrice: String(price), discount: '', cataloguePrice: price,
          },
        ];
      });
      setQuery('');
      setHits([]);
      searchRef.current?.focus();
    },
    [],
  );

  /** Keyboard-first: the cashier never needs the mouse.
   *  Enter adds, Shift+Enter adds at wholesale, F9 completes the sale. */
  function onSearchKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setCursor((c) => Math.min(c + 1, hits.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (event.key === 'Enter' && hits[cursor]) {
      event.preventDefault();
      add(hits[cursor], event.shiftKey ? 'wholesale' : 'retail');
    } else if (event.key === 'Escape') {
      setQuery('');
      setHits([]);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault();
        void submit();
      }
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function submit() {
    if (lines.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    const result = await sales.submit(
      lines.map((l) => ({
        uid: l.uid,
        qty: num(l.qty),
        tier: l.tier,
        discount: num(l.discount),
        // Only sent when the cashier actually changed it, so an untouched
        // line still goes through normal tier resolution on the server.
        unitPriceOverride:
          Math.abs(num(l.unitPrice) - l.cataloguePrice) > 0.005 ? num(l.unitPrice) : null,
      })),
      billDiscount,
      'cash',
      tendered === '' ? undefined : Number(tendered),
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setDone(result.data);
    setLines([]);
    setBillDiscount(0);
    setTendered('');
  }

  if (done) {
    return (
      <div style={{ display: 'grid', gap: 'var(--s-4)', maxWidth: 640 }}>
        <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>Bill {done.billNo}</h1>
        <div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Total
          </div>
          <div className="zz-total">{pkr(done.total)}</div>
          {done.change > 0 && <div style={{ fontSize: 'var(--t-lead)' }}>Change {pkr(done.change)}</div>}
        </div>
        <Notice tone={done.printed ? 'info' : 'error'}>{done.printMessage}</Notice>

        {done.oversold.length > 0 && (
          <Notice tone="error">
            Sold more than the recorded stock. Count these and adjust:
            <ul style={{ margin: 'var(--s-2) 0 0', paddingLeft: 'var(--s-4)' }}>
              {done.oversold.map((o) => (
                <li key={o.code}>
                  {o.code} — {o.name}: {o.available} recorded, {o.sold} sold
                </li>
              ))}
            </ul>
          </Notice>
        )}
        <div style={{ display: 'flex', gap: 'var(--s-3)' }}>
          <Button onClick={() => { setDone(null); searchRef.current?.focus(); }}>Next sale</Button>
          <Button variant="quiet" onClick={() => void sales.reprint(done.id)}>Print again</Button>
        </div>
        <pre style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'var(--surface-raised)', padding: 'var(--s-3)', borderRadius: 'var(--radius)', overflow: 'auto' }}>
          {done.preview}
        </pre>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 'var(--s-5)', height: '100%' }}>
      <div style={{ display: 'grid', gap: 'var(--s-3)', alignContent: 'start' }}>
        <Field
          label="Scan or type a code  ·  Enter adds  ·  Shift+Enter wholesale  ·  F9 completes"
          value={query}
          ref={searchRef}
          autoFocus
          onKeyDown={onSearchKey}
          onChange={(e) => setQuery(e.target.value)}
        />

        {hits.length > 0 && (
          <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
            {hits.map((h, i) => (
              <button
                key={h.uid}
                type="button"
                onClick={() => add(h, 'retail')}
                style={{
                  display: 'flex', width: '100%', gap: 'var(--s-3)', alignItems: 'center',
                  padding: 'var(--s-2) var(--s-3)', minHeight: 'var(--touch)', border: 'none',
                  textAlign: 'left', cursor: 'pointer',
                  background: i === cursor ? 'var(--accent-quiet)' : 'var(--surface-raised)',
                  color: 'var(--text-primary)',
                }}
              >
                <span style={{ fontFamily: 'var(--font-mono)', minWidth: 150 }}>{h.code}</span>
                <span style={{ flex: 1 }}>{h.name}</span>
                <span className="zz-num">{pkr(h.price_retail)}</span>
                <span className="zz-num" style={{ color: 'var(--text-muted)', minWidth: 60, textAlign: 'right' }}>
                  {h.qty} left
                </span>
              </button>
            ))}
          </div>
        )}

        {error && <Notice tone="error">{error}</Notice>}

        <BillLines lines={lines} setLines={setLines} />
      </div>

      <aside style={{ background: 'var(--surface-raised)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: 'var(--s-4)', display: 'grid', gap: 'var(--s-4)', alignContent: 'start' }}>
        <div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Total
          </div>
          <div className="zz-total">{pkr(totals.total)}</div>
          <div style={{ color: 'var(--text-muted)' }}>
            {totals.count} items · subtotal {pkr(totals.subtotal)}
          </div>
        </div>

        <Field label="Bill discount" type="number" min={0} value={billDiscount || ''} onChange={(e) => setBillDiscount(Number(e.target.value) || 0)} />
        <Field label="Cash tendered" type="number" min={0} value={tendered} onChange={(e) => setTendered(e.target.value)} />

        {tendered !== '' && Number(tendered) >= totals.total && (
          <div style={{ fontSize: 'var(--t-lead)' }}>
            Change <strong className="zz-num">{pkr(round(Number(tendered) - totals.total))}</strong>
          </div>
        )}

        <Button onClick={submit} disabled={busy || lines.length === 0} style={{ minHeight: 64, fontSize: 'var(--t-lead)' }}>
          {busy ? 'Completing…' : 'Complete sale  ·  F9'}
        </Button>
        <Button variant="quiet" onClick={() => void sales.hold('Held', lines)} disabled={lines.length === 0}>
          Hold this bill
        </Button>
        <div style={{ color: 'var(--text-muted)', fontSize: 'var(--t-caption)' }}>
          Signed in as {user.displayName}
        </div>
      </aside>
    </div>
  );
}

/**
 * Editable cell for quantity, price and discount.
 *
 * Held as text rather than a number so the field can be emptied mid-edit
 * without snapping to 0 under the cashier's fingers. Highlighted in the
 * accent colour when the price has been changed from the catalogue.
 */
