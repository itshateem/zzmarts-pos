/**
 * Password hashing. argon2id, per OWASP guidance.
 *
 * @node-rs/argon2 ships prebuilt binaries, which avoids a second native
 * rebuild on top of better-sqlite3 on the branch laptops.
 */
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';

/**
 * argon2id.
 *
 * The library exports this as an ambient `const enum`, which cannot be read
 * under `isolatedModules` — the numeric value is inlined here instead, named
 * so the intent survives. argon2id is the hybrid variant OWASP recommends
 * for password storage: resistant to both GPU and side-channel attack.
 */
const ARGON2ID = 2;

// Tuned for a 4GB laptop: ~19 MiB of memory, well under a second on a till.
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const MIN_PASSWORD_LENGTH = 8;

export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.trim().length === 0) return 'Password cannot be blank.';
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, OPTIONS);
}

/** Returns false rather than throwing on a malformed stored hash. */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argonVerify(hash, password);
  } catch {
    return false;
  }
}
