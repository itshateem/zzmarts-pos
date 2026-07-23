import type { ReactNode } from 'react';
import type { SessionView } from '../core/api.js';
import { AccentMark, Button } from '../ui/primitives.js';
import { BranchViewBar } from './BranchViewBar.js';

export type View = 'inventory' | 'import' | 'billing' | 'quotations' | 'ledgers' | 'reports' | 'settings';

interface NavItem {
  key: View;
  label: string;
  ready: boolean;
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { key: 'billing', label: 'Billing', ready: true },
  { key: 'inventory', label: 'Inventory', ready: true },
  { key: 'import', label: 'Import stock', ready: true, adminOnly: true },
  { key: 'quotations', label: 'Quotations', ready: true },
  { key: 'ledgers', label: 'Ledgers', ready: true },
  { key: 'reports', label: 'Reports', ready: true },
  { key: 'settings', label: 'Settings', ready: true, adminOnly: true },
];

interface Props {
  user: SessionView;
  view: View;
  onNavigate: (view: View) => void;
  onSignOut: () => void;
  /** Fires when a branch view opens or closes, so screens can refetch. */
  onViewChanged: () => void;
  children?: ReactNode;
}

export function AppShell({ user, view, onNavigate, onSignOut, onViewChanged, children }: Props) {
  const items = NAV.filter((i) => !i.adminOnly || user.role === 'admin');

  return (
    <div style={{ height: '100%', display: 'grid', gridTemplateColumns: '236px 1fr' }}>
      <nav
        style={{
          background: 'var(--surface-raised)',
          borderRight: '1px solid var(--line)',
          padding: 'var(--s-4)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--s-5)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)' }}>
          <AccentMark height={26} />
          <strong style={{ fontSize: 'var(--t-lead)', letterSpacing: '-0.02em' }}>ZZ Marts</strong>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s-1)' }}>
          {items.map((item) => {
            const active = item.key === view;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  disabled={!item.ready}
                  onClick={() => onNavigate(item.key)}
                  title={item.ready ? undefined : 'Arrives in a later phase'}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--s-2)',
                    minHeight: 'var(--touch)',
                    padding: '0 var(--s-3)',
                    background: active ? 'var(--accent-quiet)' : 'transparent',
                    border: 'none',
                    borderRadius: 'var(--radius)',
                    color: item.ready ? 'var(--text-primary)' : 'var(--text-muted)',
                    textAlign: 'left',
                    fontSize: 'var(--t-body)',
                    fontWeight: active ? 600 : 400,
                    cursor: item.ready ? 'pointer' : 'not-allowed',
                  }}
                >
                  {/* The signature: sheared bar marks the active view, and nowhere else. */}
                  <span
                    aria-hidden
                    style={{
                      width: 4,
                      height: 20,
                      borderRadius: 1,
                      background: active ? 'var(--accent)' : 'transparent',
                      transform: 'var(--shear)',
                    }}
                  />
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>

        <div style={{ marginTop: 'auto', display: 'grid', gap: 'var(--s-3)' }}>
          <div>
            <div style={{ fontWeight: 600 }}>{user.displayName}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: 'var(--t-caption)' }}>
              {user.role === 'admin' ? 'Admin' : 'Salesperson'} · Branch {user.branchId}
            </div>
          </div>
          <Button variant="quiet" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </nav>

      <main style={{ overflow: 'auto', display: 'grid', gridTemplateRows: 'auto 1fr', alignContent: 'start' }}>
        <BranchViewBar isAdmin={user.role === 'admin'} onChanged={onViewChanged} />
        <div style={{ padding: 'var(--s-6)' }}>{children}</div>
      </main>
    </div>
  );
}
