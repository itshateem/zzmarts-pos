import { useState } from 'react';
import {
  importer,
  WARNING_LABEL,
  pkr,
  type BackupSummary,
  type FileChoice,
  type ImportReport,
} from '../core/inventoryApi.js';
import { Button, Notice, Panel } from '../ui/primitives.js';

const TARGETS = [
  ['code', 'Item code'],
  ['name', 'Name'],
  ['category', 'Category'],
  ['brand', 'Brand'],
  ['cost', 'Cost'],
  ['price_retail', 'Retail price'],
  ['price_wholesale', 'Wholesale price'],
  ['qty', 'Quantity'],
  ['ignore', "Don't import"],
] as const;

type Step = 'choose' | 'map' | 'review' | 'done';

export function ImportWizard({ onFinished }: { onFinished: () => void }) {
  const [step, setStep] = useState<Step>('choose');
  const [file, setFile] = useState<FileChoice | null>(null);
  const [columns, setColumns] = useState<Record<string, string>>({});
  const [report, setReport] = useState<ImportReport | null>(null);
  const [backup, setBackup] = useState<BackupSummary | null>(null);
  const [overwritePrices, setOverwrite] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function chooseBackup() {
    setBusy(true);
    setError(null);
    const picked = await importer.chooseBackup();
    setBusy(false);
    if (!picked.ok) return setError(picked.message);
    if (!picked.data) return; // cancelled
    setBackup(picked.data.summary);
    setReport(picked.data.report);
    setStep('review');
  }

  async function choose() {
    setBusy(true);
    setError(null);
    const picked = await importer.choose();
    setBusy(false);
    if (!picked.ok) return setError(picked.message);
    if (!picked.data) return; // cancelled
    setFile(picked.data);
    setColumns(picked.data.suggested.columns);
    setStep('map');
  }

  async function runValidate() {
    setBusy(true);
    setError(null);
    const validated = await importer.validate({ name: 'custom', columns });
    setBusy(false);
    if (!validated.ok) return setError(validated.message);
    setReport(validated.data);
    setStep('review');
  }

  async function runCommit() {
    setBusy(true);
    const done = await importer.commit(overwritePrices);
    setBusy(false);
    if (!done.ok) return setError(done.message);
    setResult(
      `${done.data.created} items added, ${done.data.updated} updated. ` +
        `${done.data.reindexed.indexed} items indexed and ready to sell.`,
    );
    setStep('done');
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s-4)', maxWidth: 940 }}>
      <h1 style={{ margin: 0, fontSize: 'var(--t-title)' }}>Import stock</h1>
      {error && <Notice tone="error">{error}</Notice>}

      {step === 'choose' && (
        <>
          <Panel>
            <h2 style={{ margin: '0 0 var(--s-2)', fontSize: 'var(--t-lead)' }}>Retalix backup</h2>
            <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
              A <code>BU…zip</code> straight out of Retalix. This is the only source that carries
              your <strong>product categories</strong> — the spreadsheet export does not have them.
              No column matching needed.
            </p>
            <Button onClick={chooseBackup} disabled={busy}>
              {busy ? 'Reading…' : 'Choose a backup zip'}
            </Button>
          </Panel>

          <Panel>
            <h2 style={{ margin: '0 0 var(--s-2)', fontSize: 'var(--t-lead)' }}>Spreadsheet export</h2>
            <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
              A stock report saved as <code>.xls</code>, <code>.xlsx</code> or <code>.csv</code>.
              This is where the <strong>current quantities</strong> come from.
            </p>
            <Button variant="quiet" onClick={choose} disabled={busy}>
              {busy ? 'Opening…' : 'Choose a spreadsheet'}
            </Button>
          </Panel>

          <Notice tone="info">
            Import the <strong>backup first</strong>, then the spreadsheet. Items are matched on
            code, so the second pass fills in quantities rather than duplicating anything.
          </Notice>
        </>
      )}

      {step === 'map' && file && (
        <Panel>
          <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
            Match each column to a field. Columns set to <em>Don&apos;t import</em> are ignored —
            leave derived columns like stock value there.
          </p>
          <div style={{ display: 'grid', gap: 'var(--s-2)' }}>
            {file.header.map((head, index) => (
              <div
                key={index}
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 200px', gap: 'var(--s-3)', alignItems: 'center' }}
              >
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{head || `Column ${index + 1}`}</strong>
                <span style={{ color: 'var(--text-muted)', fontSize: 'var(--t-caption)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {file.preview.slice(0, 3).map((r) => String(r[index] ?? '')).join(' · ')}
                </span>
                <select
                  value={columns[String(index)] ?? 'ignore'}
                  onChange={(e) => setColumns({ ...columns, [String(index)]: e.target.value })}
                  style={{
                    minHeight: 'var(--touch)',
                    background: 'var(--surface-overlay)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    padding: '0 var(--s-2)',
                  }}
                >
                  {TARGETS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 'var(--s-4)' }}>
            <Button onClick={runValidate} disabled={busy}>
              {busy ? 'Checking…' : 'Check the file'}
            </Button>
          </div>
        </Panel>
      )}

      {step === 'review' && report && (
        <Panel>
          {backup && (
            <div style={{ marginBottom: 'var(--s-4)', color: 'var(--text-secondary)' }}>
              Retalix backup{backup.takenOn ? ` taken ${backup.takenOn}` : ''} · {backup.tables} tables ·{' '}
              <strong style={{ color: 'var(--accent)' }}>
                {backup.withCategory} of {backup.products} items have a category
              </strong>{' '}
              ({backup.categories} categories)
              {!backup.quantitiesPresent && ' · no quantities in this backup — import a spreadsheet next'}
            </div>
          )}
          <div style={{ display: 'flex', gap: 'var(--s-6)', flexWrap: 'wrap' }}>
            <Stat label="Rows read" value={report.rowsRead} />
            <Stat label="Will import" value={report.importable} accent />
            <Stat label="Skipped" value={report.skipped.length} />
            <Stat label="Errors" value={report.errors.length} />
            <Stat label="Warnings" value={report.warnings.length} />
            <Stat label="Stock value (PKR)" value={pkr(report.totalCostValue)} />
          </div>

          {report.warnings.length > 0 && (
            <div style={{ marginTop: 'var(--s-4)' }}>
              <p style={{ color: 'var(--text-secondary)' }}>
                Warnings don&apos;t stop the import. Save the list, fix the file in your own time,
                and import it again — items are matched on code, so nothing is duplicated.
              </p>
              <ul style={{ margin: 0, paddingLeft: 'var(--s-4)', color: 'var(--text-secondary)' }}>
                {Object.entries(report.warningCounts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([code, n]) => (
                    <li key={code}>
                      <strong className="zz-num">{n}</strong> · {WARNING_LABEL[code] ?? code}
                    </li>
                  ))}
              </ul>
              <div style={{ marginTop: 'var(--s-3)' }}>
                <Button variant="quiet" onClick={() => void importer.saveReport()}>
                  Save warning list to Excel
                </Button>
              </div>
            </div>
          )}

          <label style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'center', marginTop: 'var(--s-4)' }}>
            <input type="checkbox" checked={overwritePrices} onChange={(e) => setOverwrite(e.target.checked)} />
            <span>Update prices and costs on items that already exist</span>
          </label>

          <div style={{ marginTop: 'var(--s-4)', display: 'flex', gap: 'var(--s-3)' }}>
            <Button onClick={runCommit} disabled={busy || report.importable === 0}>
              {busy ? 'Importing…' : `Import ${report.importable} items`}
            </Button>
            <Button variant="quiet" onClick={() => setStep('map')}>
              Back to columns
            </Button>
          </div>
        </Panel>
      )}

      {step === 'done' && (
        <Panel>
          <Notice tone="info">{result}</Notice>
          <div style={{ marginTop: 'var(--s-4)' }}>
            <Button onClick={onFinished}>View inventory</Button>
          </div>
        </Panel>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number | string; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 'var(--t-caption)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div
        className="zz-num"
        style={{ fontSize: 'var(--t-display)', fontWeight: 700, color: accent ? 'var(--accent)' : 'var(--text-primary)' }}
      >
        {value}
      </div>
    </div>
  );
}
