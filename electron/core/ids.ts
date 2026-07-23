/**
 * ULID — lexicographically sortable, collision-resistant IDs.
 *
 * Every transactional record is identified by branch + ULID so that four
 * offline branches can generate IDs independently and never collide on sync.
 * Implemented here rather than pulled in as a dependency: it is ~50 lines,
 * and one fewer native/transitive package on an offline install.
 */
import { randomBytes } from 'node:crypto';

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32
const TIME_LEN = 10;
const RAND_LEN = 16;

let lastTime = 0;
let lastRandom: number[] = [];

function encodeTime(now: number): string {
  let out = '';
  let t = now;
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    out = ENCODING[t % 32] + out;
    t = Math.floor(t / 32);
  }
  return out;
}

function randomChars(): number[] {
  const bytes = randomBytes(RAND_LEN);
  return Array.from(bytes, (b) => b % 32);
}

/** Increment the random component so IDs stay ordered within the same millisecond. */
function bumpRandom(chars: number[]): number[] {
  const out = [...chars];
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i] < 31) {
      out[i]++;
      return out;
    }
    out[i] = 0;
  }
  return randomChars(); // overflowed a full millisecond; start fresh
}

/** Monotonic ULID. Two calls in the same millisecond still sort correctly. */
export function ulid(now = Date.now()): string {
  if (now === lastTime) {
    lastRandom = bumpRandom(lastRandom);
  } else {
    lastTime = now;
    lastRandom = randomChars();
  }
  return encodeTime(now) + lastRandom.map((n) => ENCODING[n]).join('');
}

/** Branch-scoped ID, e.g. "B2-01J2K8P4XR...". Readable in logs and on receipts. */
export function branchId(branch: number, now = Date.now()): string {
  return `B${branch}-${ulid(now)}`;
}

export function isUlid(value: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value);
}

export function nowIso(): string {
  return new Date().toISOString();
}
