import { useEffect, useState } from 'react';
import { call } from '../core/api.js';
import { inventory, pkr, type Product } from '../core/inventoryApi.js';
import { Button, Field, Notice, Panel } from '../ui/primitives.js';

export interface DraftLine {
  key: string;
  productUid: string | null;
  code: string;
  name: string;
  qty: number;
  /** Free text so the field can be emptied while typing. */
  unitPrice: string;
  discount: string;
  tier: 'retail' | 'wholesale';
  cataloguePrice: number | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (s: string) => (s.trim() === '' ? 0 : Number(s) || 0);

/**
 * Quotations are negotiated, so every price and discount here is editable.
 * Nothing on this screen touches stock — a quotation is a proposal, and
 * stock only moves when it becomes a sale.
 */
export function QuoteBuilder({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Product[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [note, setNote] = useState('');
  const [phoneNote, setPhoneNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (query.trim() === '') { setHits([]); return; }
    const timer = setTimeout(async () => {
      const result = await inventory.search(query, 6);
      if (result.ok) setHits(result.data);
    }, 100);
    return () => clearTimeout(timer);
  }, [query]);

  // Checked as it is typed, because a bad number silently breaks WhatsApp.
  useEffect(() => {
    if (phone.trim() === '') { setPhoneNote(null); return; }
    const timer = setTimeout(async () => {
      const result = await call<{ ok: boolean; e164: string; message: string }>('whatsapp:checkPhone', { phone });
      if (result.ok) {
        setPhoneNote(result.data.ok ? `WhatsApp will use +${result.data.e164}` : result.data.message);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [phone]);

  function addProduct(p: Product) {
    setLines((c) => [
      ...c,
      {
        key: `${p.uid}-${Date.now()}`,
        productUid: p.uid,
        code: p.code,
        name: p.name,
        qty: 1,
        unitPrice: String(p.price_retail ?? ''),
        discount: '',
        tier: 'retail',
        cataloguePrice: p.price_retail,
      },
    ]);
    setQuery('');
    setHits([]);
  }

  function addCustom() {
    setLines((c) => [
      ...c,
      {
        key: `custom-${Date.now()}`,
        productUid: null,
        code: '',
        name: '',
        qty: 1,
        unitPrice: '',
        discount: '',
        tier: 'retail',
        cataloguePrice: null,
      },
    ]);
  }

  function update(key: string, patch: Partial<DraftLine>) {
    setLines((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  const subtotal = round2(lines.reduce((s, l) => s + l.qty * num(l.unitPrice), 0));
  const discounts = round2(lines.reduce((s, l) => s + num(l.discount), 0));
  const total = round2(subtotal - discounts);

  async function save() {
    if (lines.length === 0) return setError('Add at least one line.');
    const bad = lines.find((l) => !l.productUid && l.name.trim() === '');
    if (bad) return setError('Every custom line needs a description.');

    setBusy(true);
    setError(null);
    const result = await call('quotes:create', {
      customerName: customer,
      customerPhone: phone,
      validUntil: validUntil || undefined,
      note,
      lines: lines.map((l) => ({
        productUid: l.productUid,
        qty: l.qty,
        tier: l.tier,
        discount: num(l.discount),
        unitPrice: l.unitPrice.trim() === '' ? null : num(l.unitPrice),
        customCode: l.code,
        customName: l.name,
      })),
    });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    onSaved();
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s-4)', maxWidth: 1040 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>New quotation</h1>
        <Button variant="quiet" onClick={onCancel}>Cancel</Button>
      </div>

      <Notice tone="info">
        Prices and discounts here are yours to set — the catalogue price is only a starting point.
        Nothing on this screen changes stock; that happens when the quotation becomes a sale.
      </Notice>

      <Panel>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 200px', gap: 'var(--s-3)' }}>
          <Field label="Customer name" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <Field label="Phone" placeholder="0300-1234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Field label="Valid until" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
        {phoneNote && (
          <div style={{ marginTop: 'var(--s-2)', color: phoneNote.startsWith('WhatsApp') ? 'var(--text-muted)' : 'var(--danger)', fontSize: 'var(--t-caption)' }}>
            {phoneNote}
          </div>
        )}
      </Panel>

      <div style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}>
          <Field label="Add an item" value={query} placeholder="Search code or name…" onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button variant="quiet" onClick={addCustom}>Add custom line</Button>
      </div>

      {hits.length > 0 && (
        <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
          {hits.map((h) => (
            <button
              key={h.uid} type="button" onClick={() => addProduct(h)}
              style={{
                display: 'flex', width: '100%', gap: 'var(--s-3)', minHeight: 'var(--touch)',
                padding: 'var(--s-2) var(--s-3)', background: 'var(--surface-raised)', border: 'none',
                borderTop: '1px solid var(--line)', color: 'var(--text-primary)', textAlign: 'left', cursor: 'pointer',
              }}
            >
              <span style={{ fontFamily: 'var(--font-mono)', minWidth: 150 }}>{h.code}</span>
              <span style={{ flex: 1 }}>{h.name}</span>
              <span className="zz-num">{pkr(h.price_retail)}</span>
            </button>
          ))}
        </div>
      )}

      {lines.length > 0 && (
        <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--t-body)' }}>
            <thead>
              <tr style={{ background: 'var(--surface-overlay)' }}>
                {['Code', 'Description', 'Qty', 'Price', 'Discount', 'Amount', ''].map((h, i) => (
                  <th key={h + i} style={{ padding: 'var(--s-2)', textAlign: i > 1 && i < 6 ? 'right' : 'left', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const amount = round2(l.qty * num(l.unitPrice) - num(l.discount));
                const changed = l.cataloguePrice !== null && Math.abs(num(l.unitPrice) - l.cataloguePrice) > 0.005;
                return (
                  <tr key={l.key} style={{ borderTop: '1px solid var(--line)' }}>
                    <td style={{ padding: 'var(--s-2)' }}>
                      <Cell value={l.code} mono onChange={(v) => update(l.key, { code: v })} placeholder={l.productUid ? '' : 'e.g. LABOUR'} width={130} />
                    </td>
                    <td style={{ padding: 'var(--s-2)' }}>
                      <Cell value={l.name} onChange={(v) => update(l.key, { name: v })} placeholder="Installation, labour, cabling…" width={260} />
                    </td>
                    <td style={{ padding: 'var(--s-2)', textAlign: 'right' }}>
                      <Cell value={String(l.qty)} numeric onChange={(v) => update(l.key, { qty: Number(v) || 0 })} width={70} />
                    </td>
                    <td style={{ padding: 'var(--s-2)', textAlign: 'right' }}>
                      <Cell value={l.unitPrice} numeric onChange={(v) => update(l.key, { unitPrice: v })} width={110} highlight={changed} />
                      {changed && (
                        <div style={{ fontSize: 11, color: 'var(--accent)' }}>was {pkr(l.cataloguePrice)}</div>
                      )}
                    </td>
                    <td style={{ padding: 'var(--s-2)', textAlign: 'right' }}>
                      <Cell value={l.discount} numeric onChange={(v) => update(l.key, { discount: v })} width={100} />
                    </td>
                    <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', fontWeight: 600 }}>{pkr(amount)}</td>
                    <td style={{ padding: 'var(--s-2)' }}>
                      <button
                        type="button"
                        onClick={() => setLines((c) => c.filter((x) => x.key !== l.key))}
                        aria-label={`Remove ${l.name || l.code}`}
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 18 }}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 'var(--s-4)' }}>
        <div style={{ flex: 1 }}>
          <Field label="Note on the quotation" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Total
          </div>
          <div className="zz-total">{pkr(total)}</div>
          {discounts > 0 && (
            <div style={{ color: 'var(--text-muted)' }}>subtotal {pkr(subtotal)} · discount {pkr(discounts)}</div>
          )}
        </div>
        <Button onClick={save} disabled={busy || lines.length === 0} style={{ minHeight: 56 }}>
          {busy ? 'Saving…' : 'Save quotation'}
        </Button>
      </div>
    </div>
  );
}

function Cell({
  value, onChange, numeric, mono, placeholder, width, highlight,
}: {
  value: string; onChange: (v: string) => void;
  numeric?: boolean; mono?: boolean; placeholder?: string; width?: number; highlight?: boolean;
}) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      inputMode={numeric ? 'decimal' : undefined}
      onChange={(e) => onChange(e.target.value)}
      style={{
        width: width ?? '100%',
        minHeight: 36,
        padding: '0 var(--s-2)',
        textAlign: numeric ? 'right' : 'left',
        fontFamily: mono || numeric ? 'var(--font-mono)' : 'var(--font-ui)',
        background: 'var(--surface-overlay)',
        color: highlight ? 'var(--accent)' : 'var(--text-primary)',
        border: `1px solid ${highlight ? 'var(--accent)' : 'var(--line)'}`,
        borderRadius: 'var(--radius)',
      }}
    />
  );
}
