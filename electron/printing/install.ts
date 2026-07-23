/**
 * Copies the shipped receipt templates into app data on first run.
 *
 * Never overwrites: once the shop has edited Sale.txt to add their phone
 * number or change the returns policy, an update must not silently discard
 * that work. New templates appear; existing ones are left alone.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function installTemplates(sourceDir: string, userDataDir: string): string[] {
  const target = join(userDataDir, 'templates');
  mkdirSync(target, { recursive: true });

  const installed: string[] = [];
  if (!existsSync(sourceDir)) return installed;

  for (const file of readdirSync(sourceDir).filter((f) => f.endsWith('.txt'))) {
    const destination = join(target, file);
    if (existsSync(destination)) continue;
    copyFileSync(join(sourceDir, file), destination);
    installed.push(file);
  }
  return installed;
}
