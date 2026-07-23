import { useEffect, useState } from 'react';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  reports, expenses as expenseApi, lastDays,
  type BranchRow, type CategorySlice, type ProfitReport, type SalesSummary,
  type TopProduct, type TrendPoint, type ExpenseRow,
} from '../core/reportsApi.js';
import { pkr } from '../core/inventoryApi.js';
import { Button, Field, Notice, Panel } from '../ui/primitives.js';
import type { SessionView } from '../core/api.js';

const RANGES = [
  { label: 'Today', days: 1 },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
];

export function DashboardScreen({ user }: { user: SessionView }) {
  const [days, setDays] = useState(7);
  const [sales, setSales] = useState<SalesSummary | null>(null);
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [top, setTop] = useState<TopProduct[]>([]);
  const [cats, setCats] = useState<CategorySlice[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [recent, setRecent] = useState<ExpenseRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user.role === 'admin';

  useEffect(() => {
    const period = lastDays(days);
    void (async () => {
      const [s, t, p, c, e] = await Promise.all([
        reports.sales(period), reports.trend(period), reports.top(period),
        reports.byCategory(period), expenseApi.list(period),
      ]);
      if (s.ok) setSales(s.data); else setError(s.message);
      if (t.ok) setTrend(t.data);
      if (p.ok) setTop(p.data);
      if (c.ok) setCats(c.data);
      if (e.ok) setRecent(e.data);

      if (isAdmin) {
        const [pr, br] = await Promise.all([reports.profit(period), reports.branches(period)]);
        if (pr.ok) setProfit(pr.data);
        if (br.ok) setBranches(br.data);
      }
    })();
  }, [days, isAdmin]);

  const axis = { stroke: 'var(--text-muted)', fontSize: 12 };
  const onlyUncategorized = cats.length === 1 && cats[0].category === 'Uncategorized';

  return (
    <div style={{ display: 'grid', gap: 'var(--s-5)' }}>
      <div style={{ display: 'flex', gap: 'var(--s-1)' }}>
        {RANGES.map((r) => (
          <Button key={r.days} variant={days === r.days ? 'primary' : 'quiet'} onClick={() => setDays(r.days)}>
            {r.label}
          </Button>
        ))}
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ display: 'flex', gap: 'var(--s-6)', flexWrap: 'wrap' }}>
        <Metric label="Net sales" value={pkr(sales?.net ?? 0)} accent />
        <Metric label="Bills" value={String(sales?.bills ?? 0)} />
        <Metric label="Items sold" value={String(sales?.items ?? 0)} />
        {isAdmin && profit && <Metric label="Gross profit" value={pkr(profit.grossProfit)} />}
        {isAdmin && profit && <Metric label="Net profit" value={pkr(profit.netProfit)} />}
      </div>

      {isAdmin && profit && profit.linesMissingCost > 0 && (
        <Notice tone="error">
          {profit.linesMissingCost} sold lines have no recorded cost, so profit here is overstated.
          Set costs on those items and the figure corrects itself.
        </Notice>
      )}

      <Panel>
        <ChartTitle>Sales trend</ChartTitle>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={trend}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="day" {...axis} tickFormatter={(d: string) => d.slice(5)} />
            <YAxis {...axis} width={70} />
            <Tooltip
              contentStyle={{ background: 'var(--surface-overlay)', border: '1px solid var(--line)', borderRadius: 6, color: 'var(--text-primary)' }}
              formatter={(v: number) => pkr(v)}
            />
            <Line type="monotone" dataKey="net" stroke="var(--accent)" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </Panel>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s-4)' }}>
        <Panel>
          <ChartTitle>Top products</ChartTitle>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={top.slice(0, 8)} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid stroke="var(--line)" horizontal={false} />
              <XAxis type="number" {...axis} />
              <YAxis type="category" dataKey="code" width={130} {...axis} />
              <Tooltip
                contentStyle={{ background: 'var(--surface-overlay)', border: '1px solid var(--line)', borderRadius: 6, color: 'var(--text-primary)' }}
                formatter={(v: number) => pkr(v)}
              />
              <Bar dataKey="revenue" fill="var(--accent)" radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel>
          <ChartTitle>Sales by category</ChartTitle>
          {onlyUncategorized ? (
            <Notice tone="info">
              Every product is still uncategorized, so this chart has nothing to compare. Categories
              were not present in the legacy stock export — assign them under Inventory, or import
              them from the Retalix data files.
            </Notice>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={cats.slice(0, 8)}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="category" {...axis} />
                <YAxis {...axis} width={70} />
                <Tooltip
                  contentStyle={{ background: 'var(--surface-overlay)', border: '1px solid var(--line)', borderRadius: 6, color: 'var(--text-primary)' }}
                  formatter={(v: number) => pkr(v)}
                />
                <Bar dataKey="revenue" fill="var(--accent)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Panel>
      </div>

      {isAdmin && (
        <Panel>
          <ChartTitle>Branch comparison</ChartTitle>
          {branches.every((b) => b.bills === 0 || b.branchId === user.branchId) && branches.length > 1 && (
            <Notice tone="info">
              Only this branch has data on this laptop. Other branches appear once the sync engine is
              running and they have uploaded their day.
            </Notice>
          )}
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 'var(--s-3)' }}>
            <tbody>
              {branches.map((b) => (
                <tr key={b.branchId} style={{ borderTop: '1px solid var(--line)' }}>
                  <td style={{ padding: 'var(--s-2)' }}>{b.branch}</td>
                  <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right' }}>{b.bills} bills</td>
                  <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', fontWeight: 600 }}>{pkr(b.net)}</td>
                  <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', color: 'var(--text-muted)' }}>
                    {pkr(b.expenses)} expenses
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <ExpensePanel recent={recent} onChanged={() => setDays((d) => d)} />
    </div>
  );
}

function Metric({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {label}
      </div>
      <div className="zz-num" style={{ fontSize: 'var(--t-display)', fontWeight: 700, color: accent ? 'var(--accent)' : 'var(--text-primary)' }}>
        {value}
      </div>
    </div>
  );
}

function ChartTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 style={{ margin: '0 0 var(--s-3)', fontSize: 'var(--t-lead)', fontWeight: 600 }}>{children}</h2>
  );
}

function ExpensePanel({ recent, onChanged }: { recent: ExpenseRow[]; onChanged: () => void }) {
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [categoryId, setCategoryId] = useState(0);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'bank'>('cash');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void expenseApi.categories().then((r) => {
      if (r.ok) {
        setCategories(r.data);
        if (r.data[0]) setCategoryId(r.data[0].id);
      }
    });
  }, []);

  async function save() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setMessage('Enter an amount greater than zero.');
    const result = await expenseApi.record(categoryId, value, method, note);
    if (!result.ok) return setMessage(result.message);
    setAmount('');
    setNote('');
    setMessage('Expense recorded.');
    onChanged();
  }

  return (
    <Panel>
      <ChartTitle>Expenses</ChartTitle>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px 140px 1fr auto', gap: 'var(--s-3)', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 'var(--s-2)' }}>
          <span style={{ fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)', fontWeight: 600 }}>
            Category
          </span>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(Number(e.target.value))}
            style={{ minHeight: 'var(--touch)', background: 'var(--surface-overlay)', color: 'var(--text-primary)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '0 var(--s-2)' }}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <Field label="Amount" type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <label style={{ display: 'grid', gap: 'var(--s-2)' }}>
          <span style={{ fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)', fontWeight: 600 }}>
            Paid by
          </span>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as 'cash' | 'bank')}
            style={{ minHeight: 'var(--touch)', background: 'var(--surface-overlay)', color: 'var(--text-primary)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: '0 var(--s-2)' }}
          >
            <option value="cash">Cash</option>
            <option value="bank">Bank transfer</option>
          </select>
        </label>
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button onClick={save}>Record</Button>
      </div>

      {message && <div style={{ marginTop: 'var(--s-3)' }}><Notice tone={message.includes('recorded') ? 'info' : 'error'}>{message}</Notice></div>}

      {recent.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 'var(--s-4)' }}>
          <tbody>
            {recent.slice(0, 8).map((e) => (
              <tr key={e.id} style={{ borderTop: '1px solid var(--line)' }}>
                <td style={{ padding: 'var(--s-2)', color: 'var(--text-muted)' }}>{e.spent_on}</td>
                <td style={{ padding: 'var(--s-2)' }}>{e.category}</td>
                <td style={{ padding: 'var(--s-2)', color: 'var(--text-muted)' }}>{e.note}</td>
                <td style={{ padding: 'var(--s-2)', color: 'var(--text-muted)' }}>{e.method}</td>
                <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', fontWeight: 600 }}>{pkr(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
