/** Electron entry point. */
import { app, BrowserWindow, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, databasePath, type AppConfig } from './core/config.js';
import { loadEnv } from './core/env.js';
import { openDatabase, closeDatabase, getDatabase } from './core/db.js';
import { migrate } from './core/migrate.js';
import { nowIso } from './core/ids.js';
import { registerAuthHandlers } from './auth/ipc.js';
import { registerInventoryHandlers } from './inventory/ipc.js';
import { registerImportHandlers } from './importexport/ipc.js';
import { registerSalesHandlers } from './sales/ipc.js';
import { registerLedgerHandlers } from './ledgers/ipc.js';
import { registerReportHandlers } from './reports/ipc.js';
import { registerQuotationHandlers } from './quotations/ipc.js';
import { registerBranchViewHandlers } from './branchview/ipc.js';
import { registerBackupHandlers, startBackupSchedule, stopBackupSchedule } from './backup/ipc.js';
import { closeView } from './branchview/view.js';
import { expireOverdue } from './quotations/quotations.js';
import { installTemplates } from './printing/install.js';

const here = dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

/**
 * Non-code assets — .sql migrations and .txt receipt templates.
 *
 * These must NOT be resolved relative to this file. Vite bundles main.ts into
 * dist-electron/ but does not copy data files, so `join(here, 'migrations')`
 * points at a directory that does not exist and the app dies on launch.
 *
 * `app.getAppPath()` is the project root in development and the asar root once
 * packaged; electron-builder's `files` list carries both directories inside.
 * Electron patches fs to read from asar, so the same expression works for both.
 */
function resourceDir(name: string): string {
  return join(app.getAppPath(), 'electron', name);
}

// Older Intel GPUs in the branch laptops render more reliably, and often use
// less memory, without acceleration. Revisit only if measured otherwise.
app.disableHardwareAcceleration();

// A second instance would open a second SQLite handle on the same file.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let config: AppConfig;

function seedBranch(branchId: number, branchName: string): void {
  const db = getDatabase();
  const existing = db.prepare('SELECT id FROM branches WHERE id = ?').get(branchId);
  if (existing) return;
  db.prepare(
    'INSERT INTO branches (id, code, name, created_at) VALUES (?, ?, ?, ?)',
  ).run(branchId, `B${branchId}`, branchName, nowIso());
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0A0A0A',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  // The app never navigates away from itself and never opens windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void win.loadFile(join(here, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  // Must run before loadConfig, which reads process.env.
  const env = loadEnv(dirname(app.getPath('exe')), app.getPath('userData'));
  if (env.file) console.log(`Loaded ${env.keys.length} setting(s) from ${env.file}`);
  else console.log('No .env found; using defaults. Set ZZ_BRANCH_ID before trading.');

  config = loadConfig(app.getPath('userData'));
  console.log(`Branch ${config.branchId} — ${config.branchName}`);

  openDatabase(databasePath(config));
  const applied = migrate(getDatabase(), resourceDir('migrations'));
  if (applied.length) console.log('Applied migrations:', applied.join(', '));

  seedBranch(config.branchId, config.branchName);
  registerAuthHandlers(config.branchId);
  registerInventoryHandlers(config.branchId);
  registerImportHandlers(config.branchId);
  registerSalesHandlers(config);
  registerLedgerHandlers(config.branchId);
  registerReportHandlers(config.branchId);
  registerQuotationHandlers(config);
  registerBranchViewHandlers(config);
  registerBackupHandlers(config);

  // Quotations past their validity date are marked expired at startup, so a
  // stale quote is never converted at a price the shop no longer honours.
  const expired = expireOverdue(getDatabase());
  if (expired) console.log(`Expired ${expired} overdue quotation(s)`);
  // config.dataDir, not app.getPath('userData'). The backup reads templates
  // from config.dataDir/templates, so writing them anywhere else means every
  // backup silently omits the receipt layouts — the one thing you would
  // certainly want back after a restore. They only coincide when ZZ_DATA_DIR
  // is unset, which is exactly the case that gets tested.
  //
  // This must also run BEFORE the backup schedule: the first backup on a new
  // laptop fires within seconds of first launch, and would otherwise archive
  // a database with no templates beside it.
  installTemplates(join(resourceDir('printing'), 'templates'), config.dataDir);

  startBackupSchedule(config);

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Checkpoint the WAL so the database on disk is complete for the nightly backup.
app.on('before-quit', () => {
  stopBackupSchedule();
  closeView();
  closeDatabase();
});
