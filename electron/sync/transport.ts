/**
 * Where sync files live.
 *
 * Behind an interface so the whole engine tests against a temp directory —
 * no Drive, no network, runs in CI. The Drive API alternative slots in here
 * without the merge logic knowing (ADR-002).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface RemoteFile {
  path: string;
  branchId: number;
  name: string;
  modifiedAt: number;
}

export interface SyncTransport {
  ready(): boolean;
  push(branchId: number, name: string, body: string): string;
  list(sinceName?: string): RemoteFile[];
  pull(file: RemoteFile): string;
  heartbeat(branchId: number, body: string): void;
  heartbeats(): Array<{ branchId: number; at: number; body: string }>;
}

/**
 * Google Drive conflict copies. When two machines touch one path, Drive
 * silently creates "file (1).jsonl". Per-branch directories plus ULID names
 * make that impossible, but a stray copy must be skipped and shouted about
 * rather than merged twice under a different name.
 */
export const CONFLICT_COPY = /\s\(\d+\)\.jsonl$/i;

export class FolderTransport implements SyncTransport {
  constructor(private readonly root: string) {}

  ready(): boolean {
    return this.root !== '' && existsSync(this.root);
  }

  private branchDir(branchId: number): string {
    const dir = join(this.root, 'sync', `branch-${branchId}`);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * Writes to a temp name, then renames into place. Drive never sees a
   * partially written file, so it cannot upload half a day's sales.
   */
  push(branchId: number, name: string, body: string): string {
    const dir = this.branchDir(branchId);
    const target = join(dir, name);
    const temp = `${target}.writing`;
    writeFileSync(temp, body, 'utf8');
    renameSync(temp, target);
    return target;
  }

  list(sinceName?: string): RemoteFile[] {
    const base = join(this.root, 'sync');
    if (!existsSync(base)) return [];

    const files: RemoteFile[] = [];
    for (const dir of readdirSync(base)) {
      const match = /^branch-(\d+)$/.exec(dir);
      if (!match) continue;
      const branchId = Number(match[1]);

      for (const name of readdirSync(join(base, dir))) {
        if (!name.endsWith('.jsonl')) continue;
        if (name.endsWith('.writing')) continue; // still being written
        if (CONFLICT_COPY.test(name)) {
          console.warn(`[sync] skipping Drive conflict copy: ${dir}/${name}`);
          continue;
        }
        if (sinceName && name <= sinceName) continue;
        const path = join(base, dir, name);
        files.push({ path, branchId, name, modifiedAt: statSync(path).mtimeMs });
      }
    }
    // ULID-prefixed names sort chronologically, so this is also time order.
    return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  pull(file: RemoteFile): string {
    return readFileSync(file.path, 'utf8');
  }

  heartbeat(branchId: number, body: string): void {
    const dir = this.branchDir(branchId);
    const target = join(dir, 'heartbeat.json');
    const temp = `${target}.writing`;
    writeFileSync(temp, body, 'utf8');
    renameSync(temp, target);
  }

  heartbeats(): Array<{ branchId: number; at: number; body: string }> {
    const base = join(this.root, 'sync');
    if (!existsSync(base)) return [];

    const out: Array<{ branchId: number; at: number; body: string }> = [];
    for (const dir of readdirSync(base)) {
      const match = /^branch-(\d+)$/.exec(dir);
      if (!match) continue;
      const path = join(base, dir, 'heartbeat.json');
      if (!existsSync(path)) continue;
      out.push({
        branchId: Number(match[1]),
        at: statSync(path).mtimeMs,
        body: readFileSync(path, 'utf8'),
      });
    }
    return out;
  }
}
