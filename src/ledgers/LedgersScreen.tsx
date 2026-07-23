import { useEffect, useState } from 'react';
import { ledgers, balanceLabel, type Kind, type Party, type StatementRow, type CashPosition } from '../core/ledgerApi.js';
import { pkr } from '../core/inventoryApi.js';
import { Button, Field, Notice, Panel } from '../ui/primitives.js';

export function LedgersScreen() {
  const [kind, setKind] = useState<Kind>('customer');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Party[]>([]);
  const [open, setOpen] = useState<{ party: Party; rows: StatementRow[]; opening: number; closing: number } | null>(null);
  const [cash, setCash] = useState<CashPosition | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const result = await ledgers.list(kind, query);
      if (result.ok) setRows(result.data);
      else setError(result.message);
    }, 120);
    return () => clearTimeout(timer);
  }, [kind, query]);

  useEffect(() => {
    void ledgers.cash().then((r) => r.ok && setCash(r.data));
  }, []);

  async function openStatement(party: Party) {
    const result = await ledgers.statement(party.uid);
    if (result.ok) setOpen({ party: result.data.party, rows: result.data.rows, opening: result.data.opening, closing: result.data.closing });
    else setError(result.message);
  }

  if (open) {
    return (
      <div style={{ display: 'grid', gap: 'var(--s-4)', maxWidth: 900 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>{open.party.name}</h1>
            <div style={{ color: 'var(--text-secondary)' }}>
              {open.party.phone || 'No phone recorded'} · {open.party.kind}
            </div>
          </div>
          <Button variant="quiet" onClick={() => setOpen(null)}>Back</Button>
        </div>

        <div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Balance
          </div>
          <div className="zz-total" style={{ color: open.closing < 0 ? 'var(--danger)' : 'var(--accent)' }}>
            {pkr(Math.abs(open.closing))}
          </div>
          <div style={{ color: 'var(--text-muted)' }}>{balanceLabel(open.closing, open.party.kind)}</div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--t-body)' }}>
          <thead>
            <tr style={{ background: 'var(--surface-overlay)' }}>
              {['Date', 'Detail', 'Debit', 'Credit', 'Balance'].map((h, i) => (
                <th key={h} style={{ padding: 'var(--s-2) var(--s-3)', textAlign: i > 1 ? 'right' : 'left', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {open.rows.map((r) => (
              <tr key={r.id} style={{ borderTop: '1px solid var(--line)' }}>
                <td style={{ padding: 'var(--s-2) var(--s-3)' }}>{r.created_at.slice(0, 10)}</td>
                <td style={{ padding: 'var(--s-2) var(--s-3)' }}>{r.narration || r.ref_type}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2) var(--s-3)', textAlign: 'right' }}>{r.debit ? pkr(r.debit) : ''}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2) var(--s-3)', textAlign: 'right' }}>{r.credit ? pkr(r.credit) : ''}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2) var(--s-3)', textAlign: 'right', fontWeight: 600 }}>{pkr(r.running)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {open.rows.length === 0 && <Notice tone="info">No entries yet for this account.</Notice>}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
      {cash && (
        <Panel>
          <div style={{ display: 'flex', gap: 'var(--s-6)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Cash expected in drawer
              </div>
              <div className="zz-total">{pkr(cash.expected)}</div>
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              <div>Cash sales {pkr(cash.cashSales)}</div>
              <div>Received {pkr(cash.cashIn)} · Paid out {pkr(cash.cashOut)}</div>
              {cash.variance !== null && (
                <div style={{ color: Math.abs(cash.variance) > 0.005 ? 'var(--danger)' : 'var(--success)' }}>
                  Counted {pkr(cash.counted ?? 0)} · variance {pkr(cash.variance)}
                </div>
              )}
            </div>
          </div>
          {cash.warnings.length > 0 && (
            <div style={{ marginTop: 'var(--s-3)', display: 'grid', gap: 'var(--s-2)' }}>
              {cash.warnings.map((w) => (
                <Notice key={w} tone="error">{w}</Notice>
              ))}
            </div>
          )}
        </Panel>
      )}

      <div style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: 'var(--s-1)' }}>
          {(['customer', 'supplier'] as Kind[]).map((k) => (
            <Button key={k} variant={kind === k ? 'primary' : 'quiet'} onClick={() => setKind(k)}>
              {k === 'customer' ? 'Customers' : 'Suppliers'}
            </Button>
          ))}
        </div>
        <div style={{ flex: 1 }}>
          <Field label="Search by name or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {rows.length === 0 ? (
        <Notice tone="info">No {kind === 'customer' ? 'customers' : 'suppliers'} yet.</Notice>
      ) : (
        <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          {rows.map((p) => (
            <button
              key={p.uid}
              type="button"
              onClick={() => void openStatement(p)}
              style={{
                display: 'flex', width: '100%', alignItems: 'center', gap: 'var(--s-3)',
                minHeight: 'var(--touch)', padding: 'var(--s-2) var(--s-3)',
                background: 'var(--surface-raised)', border: 'none',
                borderTop: '1px solid var(--line)', color: 'var(--text-primary)',
                textAlign: 'left', cursor: 'pointer',
              }}
            >
              <span style={{ flex: 1, fontWeight: 600 }}>{p.name}</span>
              <span style={{ color: 'var(--text-muted)' }}>{p.phone}</span>
              <span
                className="zz-num"
                style={{ minWidth: 200, textAlign: 'right', color: p.balance < 0 ? 'var(--danger)' : p.balance > 0 ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                {balanceLabel(p.balance, p.kind)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
