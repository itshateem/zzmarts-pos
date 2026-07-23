import { useEffect, useState } from 'react';
import { inventory, pkr, type Product } from '../core/inventoryApi.js';
import { Button, Field, Notice } from '../ui/primitives.js';
import type { SessionView } from '../core/api.js';

export function InventoryScreen({ user }: { user: SessionView }) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Product[]>([]);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void inventory.summary().then((r) => r.ok && setCount(r.data.products));
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const result = await inventory.search(query);
      if (result.ok) {
        setRows(result.data);
        setError(null);
      } else {
        setError(result.message);
      }
    }, 120); // keystroke debounce; search stays responsive on 4GB machines
    return () => clearTimeout(timer);
  }, [query]);

  async function runReindex() {
    setStatus('Rebuilding the search index…');
    const result = await inventory.reindex();
    setStatus(
      result.ok
        ? `Indexed ${result.data.indexed} items in ${result.data.durationMs} ms.` +
            (result.data.duplicates ? ` ${result.data.duplicates} duplicate codes need attention.` : '')
        : result.message,
    );
  }

  const showCost = user.role === 'admin';

  return (
    <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 'var(--s-4)' }}>
        <div style={{ flex: 1 }}>
          <Field
            label="Search by code or name"
            value={query}
            autoFocus
            placeholder="A1055, 8-598-834, camera…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {user.role === 'admin' && (
          <Button variant="quiet" onClick={runReindex}>
            Reindex
          </Button>
        )}
      </div>

      <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)' }}>
        {count === null ? 'Counting…' : `${count.toLocaleString()} items in the catalogue`}
        {rows.length > 0 && ` · showing ${rows.length}`}
      </div>

      {status && <Notice tone="info">{status}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {rows.length === 0 && !error ? (
        <Notice tone="info">
          {count === 0
            ? 'The catalogue is empty. Import your stock file to get started.'
            : 'Nothing matches that search.'}
        </Notice>
      ) : (
        <div style={{ overflow: 'auto', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--t-body)' }}>
            <thead>
              <tr style={{ background: 'var(--surface-overlay)', textAlign: 'left' }}>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Category</Th>
                <Th right>Retail</Th>
                <Th right>Wholesale</Th>
                {showCost && <Th right>Cost</Th>}
                <Th right>Qty</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.uid} style={{ borderTop: '1px solid var(--line)' }}>
                  <Td mono>{p.code}</Td>
                  <Td>
                    {p.name}
                    {p.needs_description === 1 && (
                      <span style={{ color: 'var(--text-muted)', fontSize: 'var(--t-caption)' }}>
                        {' '}· needs a description
                      </span>
                    )}
                  </Td>
                  <Td>{p.category ?? '—'}</Td>
                  <Td right>{pkr(p.price_retail)}</Td>
                  <Td right muted={!p.price_wholesale}>
                    {p.price_wholesale ? pkr(p.price_wholesale) : 'not set'}
                  </Td>
                  {showCost && <Td right>{pkr(p.cost)}</Td>}
                  <Td right>{p.qty}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return (
    <th
      style={{
        padding: 'var(--s-2) var(--s-3)',
        textAlign: right ? 'right' : 'left',
        fontSize: 'var(--t-caption)',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        color: 'var(--text-secondary)',
      }}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  right,
  mono,
  muted,
}: {
  children: React.ReactNode;
  right?: boolean;
  mono?: boolean;
  muted?: boolean;
}) {
  return (
    <td
      className={right ? 'zz-num' : undefined}
      style={{
        padding: 'var(--s-2) var(--s-3)',
        textAlign: right ? 'right' : 'left',
        fontFamily: mono ? 'var(--font-mono)' : undefined,
        color: muted ? 'var(--text-muted)' : undefined,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </td>
  );
}
