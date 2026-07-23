import { useEffect, useState } from 'react';
import { api, setToken, type SessionView } from './core/api.js';
import { LoginScreen } from './auth/LoginScreen.js';
import { AppShell, type View } from './shell/AppShell.js';
import { InventoryScreen } from './inventory/InventoryScreen.js';
import { ImportWizard } from './importexport/ImportWizard.js';
import { BillingScreen } from './sales/BillingScreen.js';
import { LedgersScreen } from './ledgers/LedgersScreen.js';
import { DashboardScreen } from './reports/DashboardScreen.js';
import { QuotationsScreen } from './quotations/QuotationsScreen.js';
import { SettingsScreen } from './settings/SettingsScreen.js';
import { Notice, Panel } from './ui/primitives.js';

type Boot =
  | { phase: 'loading' }
  | { phase: 'auth'; needsSetup: boolean; branchId: number }
  | { phase: 'ready'; user: SessionView; branchId: number }
  | { phase: 'broken'; message: string };

export default function App() {
  const [boot, setBoot] = useState<Boot>({ phase: 'loading' });
  const [view, setView] = useState<View>('billing');
  // Bumped when a branch view opens or closes, forcing screens to refetch.
  const [dataEpoch, setDataEpoch] = useState(0);

  useEffect(() => {
    void (async () => {
      const status = await api.status();
      if (!status.ok) {
        setBoot({ phase: 'broken', message: status.message });
        return;
      }
      setBoot({
        phase: 'auth',
        needsSetup: status.data.needsSetup,
        branchId: status.data.branchId,
      });
    })();
  }, []);

  async function signOut() {
    await api.logout();
    setToken(null);
    const status = await api.status();
    setBoot({
      phase: 'auth',
      needsSetup: status.ok ? status.data.needsSetup : false,
      branchId: status.ok ? status.data.branchId : 0,
    });
  }

  if (boot.phase === 'loading') {
    return <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>Opening till…</div>;
  }

  if (boot.phase === 'broken') {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 'var(--s-5)' }}>
        <Panel style={{ maxWidth: 480 }}>
          <h1 style={{ marginTop: 0, fontSize: 'var(--t-title)' }}>The till could not start</h1>
          <Notice tone="error">{boot.message}</Notice>
          <p style={{ color: 'var(--text-secondary)' }}>
            Check the branch settings and try again. If this keeps happening, restore the most
            recent backup.
          </p>
        </Panel>
      </div>
    );
  }

  if (boot.phase === 'auth') {
    return (
      <LoginScreen
        needsSetup={boot.needsSetup}
        branchId={boot.branchId}
        onSignedIn={(user) => setBoot({ phase: 'ready', user, branchId: boot.branchId })}
      />
    );
  }

  return (
    <AppShell
      user={boot.user}
      view={view}
      onNavigate={setView}
      onSignOut={signOut}
      onViewChanged={() => setDataEpoch((e) => e + 1)}
    >
      {view === 'import' ? (
        <ImportWizard onFinished={() => setView('inventory')} />
      ) : view === 'billing' ? (
        <BillingScreen user={boot.user} />
      ) : view === 'quotations' ? (
        <QuotationsScreen />
      ) : view === 'settings' ? (
        <SettingsScreen />
      ) : view === 'ledgers' ? (
        <LedgersScreen />
      ) : view === 'reports' ? (
        <DashboardScreen key={dataEpoch} user={boot.user} />
      ) : (
        <InventoryScreen user={boot.user} />
      )}
    </AppShell>
  );
}
