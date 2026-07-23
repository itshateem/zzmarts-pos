/**
 * Loads `.env` for the main process.
 *
 * Vite injects env vars for the renderer at build time, and nothing loads a
 * file for the main process at all — so in a packaged build `ZZ_BRANCH_ID`
 * silently had no effect and every laptop believed it was branch 1. Clashing
 * bill numbers on four tills, from an unset variable.
 *
 * Hand-rolled rather than pulling in dotenv: it is twenty lines, and one
 * fewer dependency in a module that runs before anything else.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface EnvLoad {
  file: string | null;
  keys: string[];
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Looks beside the executable first, then in the app data folder.
 *
 * Beside the executable is where somebody setting up a laptop will naturally
 * put it; app data is where it survives reinstalling the application.
 * Existing environment variables always win, so a machine-level setting is
 * never overridden by a stale file.
 */
export function loadEnv(execDir: string, userDataDir: string): EnvLoad {
  for (const candidate of [join(execDir, '.env'), join(dirname(execDir), '.env'), join(userDataDir, '.env')]) {
    if (!existsSync(candidate)) continue;
    const values = parseEnv(readFileSync(candidate, 'utf8'));
    const keys: string[] = [];
    for (const [key, value] of Object.entries(values)) {
      if (process.env[key] === undefined) {
        process.env[key] = value;
        keys.push(key);
      }
    }
    return { file: candidate, keys };
  }
  return { file: null, keys: [] };
}
