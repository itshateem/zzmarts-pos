import { useState, type FormEvent } from 'react';
import { api, setToken, type SessionView } from '../core/api.js';
import { Button, Field, Notice, Panel, AccentMark } from '../ui/primitives.js';

interface Props {
  needsSetup: boolean;
  branchId: number;
  onSignedIn: (user: SessionView) => void;
}

export function LoginScreen({ needsSetup, branchId, onSignedIn }: Props) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const result = needsSetup
      ? await api.setup(username, displayName, password)
      : await api.login(username, password);

    setBusy(false);

    if (!result.ok) {
      setError(result.message);
      setPassword('');
      return;
    }

    if ('token' in result.data) {
      setToken(result.data.token);
      onSignedIn(result.data.user);
    } else {
      const me = await api.me();
      if (me.ok) onSignedIn(me.data);
    }
  }

  return (
    <div
      style={{
        height: '100%',
        display: 'grid',
        placeItems: 'center',
        padding: 'var(--s-5)',
      }}
    >
      <Panel style={{ width: 'min(420px, 100%)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)' }}>
          <AccentMark height={34} />
          <div>
            <h1 style={{ margin: 0, fontSize: 'var(--t-title)', letterSpacing: '-0.02em' }}>
              ZZ Marts
            </h1>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 'var(--t-caption)' }}>
              Branch {branchId}
            </p>
          </div>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginTop: 'var(--s-4)' }}>
          {needsSetup
            ? 'No accounts exist yet. Create the first admin to get started.'
            : 'Sign in to open the till.'}
        </p>

        <form onSubmit={submit} style={{ display: 'grid', gap: 'var(--s-4)', marginTop: 'var(--s-4)' }}>
          <Field
            label="Username"
            value={username}
            autoFocus
            autoComplete="username"
            onChange={(e) => setUsername(e.target.value)}
          />

          {needsSetup && (
            <Field
              label="Full name"
              value={displayName}
              placeholder="Shown on receipts"
              onChange={(e) => setDisplayName(e.target.value)}
            />
          )}

          <Field
            label="Password"
            type="password"
            value={password}
            autoComplete={needsSetup ? 'new-password' : 'current-password'}
            onChange={(e) => setPassword(e.target.value)}
          />

          {needsSetup && (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 'var(--t-caption)' }}>
              At least 8 characters. Write it down somewhere safe — nobody can recover it for you.
            </p>
          )}

          {error && <Notice tone="error">{error}</Notice>}

          <Button type="submit" disabled={busy || !username || !password}>
            {busy ? 'Working…' : needsSetup ? 'Create admin' : 'Sign in'}
          </Button>
        </form>
      </Panel>
    </div>
  );
}
