import { useEffect, useState } from 'react';
import { call } from '../core/api.js';
import { Button } from '../ui/primitives.js';

interface View {
  branchId: number;
  branchName: string;
  label: string;
  sales: number;
  products: number;
  importedAt: string;
  lastSaleAt: string | null;
}
interface State { viewing: View | null; available: View[]; ownBranch: number }

/**
 * Shown across the top whenever another branch's data is open.
 *
 * Deliberately impossible to miss. Someone reading Karachi's numbers must
 * never believe they are reading their own, and the way back is one click.
 */
export function BranchViewBar({ isAdmin, onChanged }: { isAdmin: boolean; onChanged: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const result = await call<State>('branchview:state');
    if (result.ok) setState(result.data);
  }
  useEffect(() => { void refresh(); }, []);

  async function run(channel: string, payload?: unknown) {
    setBusy(true);
    setError(null);
    const result = await call(channel, payload);
    setBusy(false);
    if (!result.ok) setError(result.message);
    await refresh();
    onChanged();
  }

  if (!state) return null;

  if (state.viewing) {
    return (
      <div
        role="status"
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--s-3)', flexWrap: 'wrap',
          padding: 'var(--s-3) var(--s-4)', background: 'var(--accent)',
          color: 'var(--text-on-accent)', fontWeight: 600,
        }}
      >
        <span>
          Viewing {state.viewing.branchName} — branch {state.viewing.branchId}. Reports show their
          figures, not yours. Your own data is untouched.
        </span>
        <span style={{ fontWeight: 400, opacity: 0.8 }}>
          {state.viewing.sales.toLocaleString()} bills · imported {state.viewing.importedAt.slice(0, 10)}
        </span>
        <button
          type="button"
          onClick={() => run('branchview:close')}
          disabled={busy}
          style={{
            marginLeft: 'auto', minHeight: 36, padding: '0 var(--s-4)',
            background: 'var(--zz-black)', color: 'var(--zz-white)',
            border: 'none', borderRadius: 'var(--radius)', fontWeight: 600, cursor: 'pointer',
          }}
        >
          {busy ? 'Switching…' : 'Back to my branch'}
        </button>
      </div>
    );
  }

  if (state.available.length === 0 && !isAdmin) return null;

  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 'var(--s-2)', flexWrap: 'wrap',
        padding: 'var(--s-2) var(--s-4)', borderBottom: '1px solid var(--line)',
        fontSize: 'var(--t-caption)', color: 'var(--text-secondary)',
      }}
    >
      <span>Branch {state.ownBranch} · your own data</span>
      {state.available.map((v) => (
        <Button key={v.branchId} variant="quiet" onClick={() => run('branchview:open', { branchId: v.branchId })}>
          View {v.branchName}
        </Button>
      ))}
      {isAdmin && (
        <Button variant="quiet" onClick={() => run('branchview:import')} disabled={busy}>
          {busy ? 'Importing…' : 'Import a branch backup'}
        </Button>
      )}
      {error && <span style={{ color: 'var(--danger)' }}>{error}</span>}
    </div>
  );
}
