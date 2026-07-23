/**
 * The only bridge between renderer and main.
 *
 * Exposes one function over an explicit channel allowlist. No Node, no fs,
 * no ipcRenderer object reaches the page — an XSS in the renderer gets a
 * typed RPC surface, not a filesystem.
 */
import { contextBridge, ipcRenderer } from 'electron';

const CHANNELS = [
  'auth:status',
  'auth:setup',
  'auth:login',
  'auth:logout',
  'auth:me',
  'users:list',
  'users:create',
  'users:setActive',
  'users:changePassword',
  'audit:recent',
  'inventory:search',
  'inventory:summary',
  'inventory:categories',
  'inventory:setCategory',
  'inventory:adjust',
  'inventory:reindex',
  'import:choose',
  'import:chooseBackup',
  'import:validate',
  'import:commit',
  'import:saveReport',
  'import:saveProfile',
  'import:profiles',
  'sales:submit',
  'sales:reprint',
  'sales:hold',
  'sales:held',
  'sales:resume',
  'sales:today',
  'parties:list',
  'parties:create',
  'ledger:statement',
  'ledger:outstanding',
  'ledger:balance',
  'payments:record',
  'purchases:record',
  'purchases:return',
  'cash:position',
  'cash:close',
  'reports:sales',
  'reports:profit',
  'reports:trend',
  'reports:topProducts',
  'reports:byCategory',
  'reports:branches',
  'reports:stock',
  'reports:export',
  'expenses:list',
  'expenses:byCategory',
  'expenses:categories',
  'expenses:record',
  'expenses:approve',
  'expenses:addCategory',
  'discounts:list',
  'discounts:save',
  'quotes:create',
  'quotes:list',
  'quotes:check',
  'quotes:convert',
  'quotes:setStatus',
  'quotes:pdf',
  'quotes:savePdfAs',
  'whatsapp:checkPhone',
  'branchview:state',
  'branchview:import',
  'branchview:open',
  'branchview:close',
  'branchview:remove',
  'backup:list',
  'backup:now',
  'backup:saveCopy',
  'backup:openFolder',
  'backup:inspect',
  'backup:restore',
] as const;

export type Channel = (typeof CHANNELS)[number];

const allowed = new Set<string>(CHANNELS);

contextBridge.exposeInMainWorld('zz', {
  invoke(channel: string, token: string | null, payload?: unknown) {
    if (!allowed.has(channel)) {
      return Promise.resolve({
        ok: false,
        code: 'FORBIDDEN',
        message: `Unknown channel: ${channel}`,
      });
    }
    return ipcRenderer.invoke(channel, { token, payload });
  },
  channels: [...CHANNELS],
});
