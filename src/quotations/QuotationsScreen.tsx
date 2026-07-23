import { useEffect, useState } from 'react';
import { call } from '../core/api.js';
import { pkr } from '../core/inventoryApi.js';
import { Button, Notice, Panel } from '../ui/primitives.js';
import { QuoteBuilder } from './QuoteBuilder.js';

interface QuoteLine { code: string; name: string; qty: number; unitPrice: number; lineTotal: number }
interface Quote {
  id: string; quoteNo: string; customerName: string; customerPhone: string;
  total: number; validUntil: string | null; status: string; createdAt: string; lines: QuoteLine[];
}
interface Issue { code: string; kind: string; detail: string }

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', sent: 'Sent', accepted: 'Accepted',
  expired: 'Expired', converted: 'Converted to sale', declined: 'Declined',
};

export function QuotationsScreen() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [open, setOpen] = useState<Quote | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  async function load() {
    const result = await call<Quote[]>('quotes:list');
    if (result.ok) setQuotes(result.data);
    else setError(result.message);
  }

  useEffect(() => { void load(); }, []);

  async function inspect(quote: Quote) {
    setOpen(quote);
    setMessage(null);
    const result = await call<{ issues: Issue[]; blocked: boolean }>('quotes:check', { id: quote.id });
    if (result.ok) {
      setIssues(result.data.issues);
      setBlocked(result.data.blocked);
    }
  }

  async function share(quote: Quote) {
    setMessage('Building the PDF…');
    const result = await call<{ pdf: string; phoneNote?: string }>('quotes:pdf', { id: quote.id, share: true });
    setMessage(result.ok ? (result.data.phoneNote ?? `Saved to ${result.data.pdf}`) : result.message);
  }

  async function convert(quote: Quote) {
    const result = await call<{ billNo: string }>('quotes:convert', { id: quote.id, paymentMethod: 'cash' });
    if (!result.ok) return setError(result.message);
    setMessage(`Converted to bill ${result.data.billNo}.`);
    setOpen(null);
    void load();
  }

  if (building) {
    return (
      <QuoteBuilder
        onCancel={() => setBuilding(false)}
        onSaved={() => { setBuilding(false); setMessage('Quotation saved.'); void load(); }}
      />
    );
  }

  if (open) {
    return (
      <div style={{ display: 'grid', gap: 'var(--s-4)', maxWidth: 820 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>{open.quoteNo}</h1>
            <div style={{ color: 'var(--text-secondary)' }}>
              {open.customerName || 'No customer name'} · {open.customerPhone || 'no phone'} ·{' '}
              {STATUS_LABEL[open.status] ?? open.status}
            </div>
          </div>
          <Button variant="quiet" onClick={() => setOpen(null)}>Back</Button>
        </div>

        <div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Total
          </div>
          <div className="zz-total">{pkr(open.total)}</div>
          {open.validUntil && <div style={{ color: 'var(--text-muted)' }}>Valid until {open.validUntil}</div>}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            {open.lines.map((l) => (
              <tr key={l.code} style={{ borderTop: '1px solid var(--line)' }}>
                <td style={{ padding: 'var(--s-2)', fontFamily: 'var(--font-mono)' }}>{l.code}</td>
                <td style={{ padding: 'var(--s-2)' }}>{l.name}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right' }}>{l.qty} × {pkr(l.unitPrice)}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', fontWeight: 600 }}>{pkr(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {issues.length > 0 && (
          <Panel>
            <h2 style={{ margin: '0 0 var(--s-2)', fontSize: 'var(--t-lead)' }}>
              {blocked ? 'This quotation cannot be converted yet' : 'Things have changed since this was quoted'}
            </h2>
            <ul style={{ margin: 0, paddingLeft: 'var(--s-4)', color: 'var(--text-secondary)' }}>
              {issues.map((i, n) => (
                <li key={n}>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>{i.code}</strong> — {i.detail}
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {message && <Notice tone="info">{message}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}

        <div style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <Button onClick={() => convert(open)} disabled={blocked || open.status === 'converted'}>
            {open.status === 'converted' ? 'Already a sale' : 'Convert to sale'}
          </Button>
          <Button variant="quiet" onClick={() => share(open)}>Share on WhatsApp</Button>
          <Button variant="quiet" onClick={() => void call('quotes:savePdfAs', { id: open.id })}>Save PDF</Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>Quotations</h1>
        <Button onClick={() => setBuilding(true)}>New quotation</Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="info">{message}</Notice>}

      {quotes.length === 0 ? (
        <Notice tone="info">
          No quotations yet. Use <strong>New quotation</strong> to build one — prices and discounts
          are yours to set, and nothing here touches stock until it becomes a sale.
        </Notice>
      ) : (
        <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          {quotes.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => void inspect(q)}
              style={{
                display: 'flex', width: '100%', gap: 'var(--s-3)', alignItems: 'center',
                minHeight: 'var(--touch)', padding: 'var(--s-2) var(--s-3)',
                background: 'var(--surface-raised)', border: 'none',
                borderTop: '1px solid var(--line)', color: 'var(--text-primary)',
                textAlign: 'left', cursor: 'pointer',
              }}
            >
              <span style={{ fontFamily: 'var(--font-mono)', minWidth: 100 }}>{q.quoteNo}</span>
              <span style={{ flex: 1 }}>{q.customerName || 'Walk-in'}</span>
              <span style={{ color: q.status === 'converted' ? 'var(--success)' : q.status === 'expired' ? 'var(--danger)' : 'var(--text-muted)' }}>
                {STATUS_LABEL[q.status] ?? q.status}
              </span>
              <span className="zz-num" style={{ minWidth: 120, textAlign: 'right', fontWeight: 600 }}>{pkr(q.total)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
