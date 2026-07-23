/**
 * Sync health.
 *
 * Drive gives the app no upload callback, so status is inferred: each branch
 * writes a heartbeat, and every laptop reads the others'. The failure this
 * exists to catch is a branch whose Drive Desktop signed itself out three
 * weeks ago while the UI showed a comforting timestamp.
 */
import type { Db } from '../core/db.js';
import { pendingCount } from './batch.js';
import type { SyncTransport } from './transport.js';

export const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;

export type Health = 'synced' | 'pending' | 'stale' | 'off';

export interface BranchHealth {
  branchId: number;
  lastSeenMinutes: number | null;
  stale: boolean;
}

export interface SyncStatus {
  health: Health;
  pending: number;
  branches: BranchHealth[];
  message: string;
}

export function writeHeartbeat(transport: SyncTransport, branchId: number, db: Db): void {
  if (!transport.ready()) return;
  transport.heartbeat(
    branchId,
    JSON.stringify({
      branchId,
      at: new Date().toISOString(),
      pending: pendingCount(db),
      // Recorded so a clock-skew problem is diagnosable rather than mysterious.
      clockOffsetNote: 'timestamps are this laptop\'s local clock',
    }),
  );
}

export function status(db: Db, transport: SyncTransport, localBranch: number): SyncStatus {
  const pending = pendingCount(db);

  if (!transport.ready()) {
    return {
      health: 'off',
      pending,
      branches: [],
      message: 'No sync folder set. This laptop is working on its own.',
    };
  }

  const now = Date.now();
  const branches: BranchHealth[] = transport
    .heartbeats()
    .filter((h) => h.branchId !== localBranch)
    .map((h) => ({
      branchId: h.branchId,
      lastSeenMinutes: Math.floor((now - h.at) / 60_000),
      stale: now - h.at > STALE_MS,
    }))
    .sort((a, b) => a.branchId - b.branchId);

  const staleBranch = branches.find((b) => b.stale);
  if (staleBranch) {
    return {
      health: 'stale',
      pending,
      branches,
      // Deliberately blunt. A soft message here gets ignored for weeks.
      message: `Branch ${staleBranch.branchId} has not synced for over a day. Check that laptop is on and Google Drive is signed in.`,
    };
  }

  if (pending > 0) {
    return {
      health: 'pending',
      pending,
      branches,
      message: `${pending} record${pending === 1 ? '' : 's'} waiting to upload. This is normal offline.`,
    };
  }

  return { health: 'synced', pending: 0, branches, message: 'Everything is up to date.' };
}
