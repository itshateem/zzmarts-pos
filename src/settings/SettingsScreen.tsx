import { useEffect, useState } from 'react';
import { call } from '../core/api.js';
import { Button, Field, Notice, Panel } from '../ui/primitives.js';

interface Backup {
  file_name: string; bytes: number; verified: number; verify_note: string;
  kind: string; created_at: string; drive_path: string | null; present: boolean;
}
interface RestoreCheck {
  ok: boolean; note: string; users: number; products: number; sales: number;
  branchId: number | null; takenAt: string | null; file: string;
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

export function SettingsScreen() {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [candidate, setCandidate] = useState<RestoreCheck | null>(null);
  const [confirm, setConfirm] = useState('');

  async function refresh() {
    const result = await call<Backup[]>('backup:list');
    if (result.ok) setBackups(result.data);
  }
  useEffect(() => { void refresh(); }, []);

  async function backupNow() {
    setBusy(true); setError(null); setMessage(null);
    const result = await call<{ fileName: string; bytes: number; verified: boolean; note: string; drivePath: string | null }>('backup:now');
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setMessage(
      result.data.verified
        ? `${result.data.fileName} saved and checked — ${result.data.note}.` +
            (result.data.drivePath ? ' Copied to Google Drive.' : '')
        : `${result.data.fileName} saved but FAILED its check: ${result.data.note}. Do not rely on it.`,
    );
    void refresh();
  }

  async function chooseRestore() {
    setError(null); setMessage(null); setConfirm('');
    const result = await call<RestoreCheck | null>('backup:inspect');
    if (!result.ok) return setError(result.message);
    if (!result.data) return;
    setCandidate(result.data);
  }

  async function doRestore() {
    if (!candidate) return;
    setBusy(true);
    const result = await call('backup:restore', { file: candidate.file, confirm });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setMessage('Restoring. The app will restart.');
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s-5)', maxWidth: 880 }}>
      <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>Settings</h1>

      {message && <Notice tone={message.includes('FAILED') ? 'error' : 'info'}>{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <Panel>
        <h2 style={{ margin: '0 0 var(--s-2)', fontSize: 'var(--t-lead)' }}>Backups</h2>
        <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
          A backup is taken automatically once a day and checked by opening it. The last 30 are kept
          on this laptop. If a Google Drive folder is set, a copy goes there too — and you can always
          save a copy to a USB stick to hand to another branch.
        </p>
        <div style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <Button onClick={backupNow} disabled={busy}>{busy ? 'Working…' : 'Back up now'}</Button>
          <Button variant="quiet" onClick={() => void call('backup:openFolder')}>Open backup folder</Button>
          <Button variant="quiet" onClick={chooseRestore}>Restore from a backup</Button>
        </div>

        {backups.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 'var(--s-4)', fontSize: 'var(--t-body)' }}>
            <tbody>
              {backups.slice(0, 10).map((b) => (
                <tr key={b.file_name + b.created_at} style={{ borderTop: '1px solid var(--line)' }}>
                  <td style={{ padding: 'var(--s-2)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>{b.file_name}</td>
                  <td style={{ padding: 'var(--s-2)', color: 'var(--text-muted)' }}>{b.kind}</td>
                  <td style={{ padding: 'var(--s-2)', color: b.verified ? 'var(--success)' : 'var(--danger)' }}>
                    {b.verified ? 'checked' : 'FAILED CHECK'}
                  </td>
                  <td style={{ padding: 'var(--s-2)', color: 'var(--text-muted)' }}>{b.drive_path ? 'on Drive' : 'local only'}</td>
                  <td className="zz-num" style={{ padding: 'var(--s-2)', textAlign: 'right', color: 'var(--text-muted)' }}>{kb(b.bytes)}</td>
                  <td style={{ padding: 'var(--s-2)', textAlign: 'right' }}>
                    <Button variant="quiet" onClick={() => void call('backup:saveCopy', { fileName: b.file_name })} disabled={!b.present}>
                      Save a copy
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {candidate && (
        <Panel style={{ borderColor: 'var(--danger)' }}>
          <h2 style={{ margin: '0 0 var(--s-2)', fontSize: 'var(--t-lead)', color: 'var(--danger)' }}>
            Restore will replace everything on this laptop
          </h2>
          {candidate.ok ? (
            <>
              <p style={{ color: 'var(--text-secondary)' }}>
                That backup holds <strong>{candidate.note}</strong>
                {candidate.takenAt ? ` The last sale in it is dated ${candidate.takenAt.slice(0, 10)}.` : ''}
              </p>
              <p style={{ color: 'var(--text-secondary)' }}>
                Anything recorded on this laptop since then will be gone. A backup of the current
                state is taken first, so this can be undone.
              </p>
              <div style={{ display: 'flex', gap: 'var(--s-3)', alignItems: 'flex-end', maxWidth: 480 }}>
                <div style={{ flex: 1 }}>
                  <Field label="Type RESTORE to confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
                <Button variant="danger" onClick={doRestore} disabled={busy || confirm !== 'RESTORE'}>
                  Restore and restart
                </Button>
                <Button variant="quiet" onClick={() => setCandidate(null)}>Cancel</Button>
              </div>
            </>
          ) : (
            <>
              <Notice tone="error">{candidate.note}</Notice>
              <div style={{ marginTop: 'var(--s-3)' }}>
                <Button variant="quiet" onClick={() => setCandidate(null)}>Close</Button>
              </div>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
