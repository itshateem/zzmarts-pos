/**
 * Backup and restore IPC.
 *
 * Backups travel two ways, deliberately both:
 *   - automatically into the Google Drive folder, when one is configured
 *   - manually via "Save a copy", for USB or WhatsApp
 * A branch with no internet for a week still has a way to hand its numbers over.
 */
import { app, dialog, shell } from 'electron';
import { copyFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase, closeDatabase } from '../core/db.js';
import { databasePath, type AppConfig } from '../core/config.js';
import { createBackup, type BackupResult } from './archive.js';
import { pruneBackups, listBackups, type BackupListing } from './prune.js';
import { inspectBackup, prepareRestore, applyRestore, type RestoreCheck } from './restore.js';
import { isViewing } from '../branchview/view.js';
import * as audit from '../auth/audit.js';

let dailyTimer: NodeJS.Timeout | null = null;

/** Checks hourly whether today's backup exists yet. Survives a laptop that
 *  sleeps through midnight, which a fixed daily timer would not. */
export function startBackupSchedule(config: AppConfig): void {
  const check = async () => {
    try {
      const db = getDatabase();
      const today = new Date().toISOString().slice(0, 10);
      const done = db
        .prepare("SELECT 1 FROM backup_runs WHERE kind = 'scheduled' AND DATE(created_at) = ?")
        .get(today);
      if (done) return;

      const result = await createBackup(db, config, 'scheduled', null);
      pruneBackups(db, config.dataDir);
      console.log(`[backup] daily ${result.fileName} (${result.verified ? 'verified' : 'UNVERIFIED'})`);
    } catch (error) {
      console.error('[backup] scheduled run failed', error);
    }
  };

  void check();
  dailyTimer = setInterval(() => void check(), 60 * 60 * 1000);
}

export function stopBackupSchedule(): void {
  if (dailyTimer) clearInterval(dailyTimer);
  dailyTimer = null;
}

export function registerBackupHandlers(config: AppConfig): void {
  defineHandler<void, BackupListing[]>('backup:list', {
    access: 'admin',
    handle: () => listBackups(getDatabase()),
  });

  defineHandler<void, BackupResult>('backup:now', {
    access: 'admin',
    handle: async (_p, ctx) => {
      const db = getDatabase();
      const result = await createBackup(db, config, 'manual', ctx.session!.userUid);
      pruneBackups(db, config.dataDir);
      audit.record(db, ctx.session, {
        entity: 'backup', entityId: result.fileName, action: 'create',
        after: { bytes: result.bytes, verified: result.verified, drive: result.drivePath !== null },
      });
      return result;
    },
  });

  /** Save a copy anywhere — USB stick, Downloads, then WhatsApp it. */
  defineHandler<{ fileName: string }, { saved: string } | null>('backup:saveCopy', {
    access: 'admin',
    parse: (raw) => {
      const name = (raw as Record<string, unknown>)?.fileName;
      if (typeof name !== 'string') throw new AppError('INVALID_INPUT', 'Which backup?');
      return { fileName: name };
    },
    handle: async (input) => {
      const row = getDatabase()
        .prepare('SELECT local_path FROM backup_runs WHERE file_name = ? ORDER BY created_at DESC LIMIT 1')
        .get(input.fileName) as { local_path: string } | undefined;
      if (!row || !existsSync(row.local_path)) {
        throw new AppError('NOT_FOUND', 'That backup is no longer on this laptop.');
      }
      const picked = await dialog.showSaveDialog({
        title: 'Save a copy of this backup',
        defaultPath: join(app.getPath('downloads'), input.fileName),
        filters: [{ name: 'ZZ Marts backup', extensions: ['zip'] }],
      });
      if (picked.canceled || !picked.filePath) return null;
      copyFileSync(row.local_path, picked.filePath);
      return { saved: picked.filePath };
    },
  });

  defineHandler<void, { opened: string }>('backup:openFolder', {
    access: 'admin',
    handle: async () => {
      const dir = join(config.dataDir, 'backups');
      await shell.openPath(dir);
      return { opened: dir };
    },
  });

  /** Dry run. Reports what is in an archive without touching anything. */
  defineHandler<void, (RestoreCheck & { file: string }) | null>('backup:inspect', {
    access: 'admin',
    handle: async () => {
      const picked = await dialog.showOpenDialog({
        title: 'Choose a backup to restore',
        filters: [{ name: 'ZZ Marts backup', extensions: ['zip'] }],
        properties: ['openFile'],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      const check = await inspectBackup(picked.filePaths[0], join(config.dataDir, 'restore'));
      return { ...check, file: picked.filePaths[0] };
    },
  });

  defineHandler<{ file: string; confirm: string }, { restarting: true }>('backup:restore', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.file !== 'string') throw new AppError('INVALID_INPUT', 'Which backup?');
      // Typing the word is the confirmation. A dialog people click through
      // by reflex is not a safeguard on an operation this destructive.
      if (r.confirm !== 'RESTORE') {
        throw new AppError('INVALID_INPUT', 'Type RESTORE to confirm. This replaces everything on this laptop.');
      }
      return { file: r.file, confirm: r.confirm };
    },
    handle: async (input, ctx) => {
      if (isViewing()) {
        throw new AppError('CONFLICT', 'Switch back to your own branch before restoring.');
      }
      const db = getDatabase();

      // Safety net first, always. A restore that turns out to be a mistake
      // must be reversible — otherwise the recovery tool destroys the data.
      const safety = await createBackup(db, config, 'pre_restore', ctx.session!.userUid);
      const plan = await prepareRestore(db, config, input.file, safety.localPath, ctx.session!.userUid);

      audit.record(db, ctx.session, {
        entity: 'restore', entityId: basename(input.file), action: 'apply',
        after: { from: input.file, safetyBackup: safety.localPath, contents: plan.check.note },
      });

      // The swap must happen with the database closed; the app then restarts
      // so every module reopens against the restored file.
      closeDatabase();
      applyRestore(plan.stagedPath, databasePath(config));

      app.relaunch();
      setTimeout(() => app.exit(0), 250);
      return { restarting: true } as const;
    },
  });
}
