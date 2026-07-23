/**
 * Sends raw bytes to a Windows printer.
 *
 * Deliberately shells out rather than adding a native printing module: one
 * fewer thing to rebuild against the Electron ABI on four laptops, and the
 * failure mode is a readable error rather than a load-time crash.
 */
import { execFile } from 'node:child_process';
import { writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ulid } from '../core/ids.js';

const run = promisify(execFile);

export interface PrintResult {
  ok: boolean;
  message: string;
}

/**
 * Copies the byte stream straight to the printer share. The printer must be
 * shared locally (Printer properties -> Sharing) so it has a UNC path;
 * setup docs cover this.
 */
export async function printRaw(bytes: Buffer, printerShare: string | null): Promise<PrintResult> {
  if (!printerShare) {
    return { ok: false, message: 'No printer configured. Set one under Settings.' };
  }

  const file = join(tmpdir(), `zz-${ulid()}.bin`);
  try {
    await writeFile(file, bytes);
    const target = printerShare.startsWith('\\\\')
      ? printerShare
      : `\\\\${process.env.COMPUTERNAME ?? 'localhost'}\\${printerShare}`;

    await run('cmd', ['/c', 'copy', '/b', file, target], { windowsHide: true });
    return { ok: true, message: 'Sent to printer.' };
  } catch (error) {
    return {
      ok: false,
      message: `Could not reach the printer. Check it is on, has paper, and is shared as "${printerShare}".`,
    };
  } finally {
    await unlink(file).catch(() => undefined);
  }
}

/** Text preview for the screen, and for testing without hardware. */
export function preview(lines: string[], width: number): string {
  const rule = '+'.padEnd(width + 1, '-') + '+';
  return [rule, ...lines.map((l) => `|${l.padEnd(width)}|`), rule].join('\n');
}
