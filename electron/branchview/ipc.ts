/** Import, switch and clear branch views. Admin only. */
import { dialog } from 'electron';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import * as views from './view.js';
import * as audit from '../auth/audit.js';
import type { AppConfig } from '../core/config.js';

export function registerBranchViewHandlers(config: AppConfig): void {
  defineHandler<void, { viewing: views.BranchView | null; available: views.BranchView[]; ownBranch: number }>(
    'branchview:state',
    {
      access: 'session',
      handle: () => ({
        viewing: views.activeView(),
        available: views.listViews(config.dataDir),
        ownBranch: config.branchId,
      }),
    },
  );

  defineHandler<void, views.BranchView | null>('branchview:import', {
    access: 'admin',
    handle: async (_p, ctx) => {
      const picked = await dialog.showOpenDialog({
        title: 'Import another branch\'s backup',
        filters: [{ name: 'ZZ Marts backup', extensions: ['zip'] }],
        properties: ['openFile'],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;

      const view = await views.importBackup(picked.filePaths[0], config.dataDir, config.branchId);
      audit.record(getDatabase(), ctx.session, {
        entity: 'branch_view', entityId: String(view.branchId), action: 'import',
        after: { branch: view.branchName, sales: view.sales, from: picked.filePaths[0] },
      });
      return view;
    },
  });

  defineHandler<{ branchId: number }, views.BranchView>('branchview:open', {
    access: 'session',
    parse: (raw) => {
      const id = Number((raw as Record<string, unknown>)?.branchId);
      if (!Number.isInteger(id)) throw new AppError('INVALID_INPUT', 'Which branch?');
      return { branchId: id };
    },
    handle: (input, ctx) => {
      const view = views.activateView(input.branchId, config.dataDir);
      audit.record(getDatabase(), ctx.session, {
        entity: 'branch_view', entityId: String(input.branchId), action: 'open',
      });
      return view;
    },
  });

  defineHandler<void, { viewing: null }>('branchview:close', {
    access: 'session',
    handle: (_p, ctx) => {
      if (views.isViewing()) {
        audit.record(getDatabase(), ctx.session, { entity: 'branch_view', action: 'close' });
      }
      views.closeView();
      return { viewing: null } as const;
    },
  });

  defineHandler<{ branchId: number }, { removed: number }>('branchview:remove', {
    access: 'admin',
    parse: (raw) => {
      const id = Number((raw as Record<string, unknown>)?.branchId);
      if (!Number.isInteger(id)) throw new AppError('INVALID_INPUT', 'Which branch?');
      return { branchId: id };
    },
    handle: (input) => {
      views.removeView(input.branchId, config.dataDir);
      return { removed: input.branchId };
    },
  });
}
