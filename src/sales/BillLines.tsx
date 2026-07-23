import type { Dispatch, SetStateAction } from 'react';
import { pkr } from '../core/inventoryApi.js';
import { CellInput } from './CellInput.js';
import type { Line } from './types.js';

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (s: string) => (s.trim() === '' ? 0 : Number(s) || 0);

/**
 * The bill lines. Quantity, price and discount are all editable; a price
 * changed from the catalogue turns yellow and shows the original underneath,
 * so an altered price is visible to anyone standing at the counter.
 */
export function BillLines({
  lines,
  setLines,
}: {
  lines: Line[];
  setLines: Dispatch<SetStateAction<Line[]>>;
}) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          {['', '', 'Qty', 'Price', 'Discount', 'Amount', ''].map((h, i) => (
            <th
              key={i}
              style={{
                padding: '0 var(--s-2) var(--s-1)', textAlign: 'right',
                fontSize: 'var(--t-caption)', textTransform: 'uppercase',
                letterSpacing: '0.06em', color: 'var(--text-secondary)', fontWeight: 600,
              }}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => {
          const changed = Math.abs(num(l.unitPrice) - l.cataloguePrice) > 0.005;
          const patch = (p: Partial<Line>) =>
            setLines((c) => c.map((x) => (x.uid === l.uid && x.tier === l.tier ? { ...x, ...p } : x)));
          return (
            <tr key={l.uid + l.tier} style={{ borderTop: '1px solid var(--line)' }}>
              <td style={{ padding: 'var(--s-2)', fontFamily: 'var(--font-mono)' }}>{l.code}</td>
              <td style={{ padding: 'var(--s-2)' }}>
                {l.name}
                {l.tier === 'wholesale' && (
                  <span style={{ color: 'var(--accent)', fontSize: 'var(--t-caption)' }}> · wholesale</span>
                )}
              </td>
              <td style={{ padding: 'var(--s-2)', width: 88 }}>
                <CellInput value={l.qty} onChange={(v) => patch({ qty: v })} />
              </td>
              <td style={{ padding: 'var(--s-2)', width: 120 }}>
                <CellInput value={l.unitPrice} onChange={(v) => patch({ unitPrice: v })} highlight={changed} />
                {changed && (
                  <div style={{ fontSize: 11, color: 'var(--accent)', textAlign: 'right' }}>
                    was {pkr(l.cataloguePrice)}
                  </div>
                )}
              </td>
              <td style={{ padding: 'var(--s-2)', width: 110 }}>
                <CellInput value={l.discount} onChange={(v) => patch({ discount: v })} />
              </td>
              <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', width: 120, fontWeight: 600 }}>
                {pkr(round(num(l.qty) * num(l.unitPrice) - num(l.discount)))}
              </td>
              <td style={{ padding: 'var(--s-2)' }}>
                <button
                  type="button"
                  onClick={() => setLines((c) => c.filter((x) => !(x.uid === l.uid && x.tier === l.tier)))}
                  aria-label={`Remove ${l.name}`}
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
  );
}
