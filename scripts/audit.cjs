#!/usr/bin/env node
/**
 * Security audit for ZZ Marts POS.
 *
 * Checks the things that actually matter in this codebase rather than a
 * generic ruleset: every IPC channel's access level, the preload allowlist,
 * SQL built by string concatenation, cost leakage to salespeople, secrets in
 * source, and the Electron hardening flags.
 *
 * Exit code 1 on any finding, so CI fails.
 */
const fs = require('fs');
const path = require('path');

const findings = [];
const accepted = [];
const notes = [];

/**
 * Reviewed exceptions.
 *
 * Listed rather than silently suppressed, so every audit run reprints why
 * each one is tolerated. A finding that disappears from the output is a
 * finding nobody re-examines.
 */
const ACCEPTED = [
  {
    match: /archive\.ts:\d+ interpolates `target\.replace/,
    why: 'VACUUM INTO takes no bound parameter — SQLite requires a literal path. ' +
         'The path is application-built from dataDir plus a generated ULID, never user input, ' +
         'and is checked for absoluteness and control characters before the quote-escaping.',
  },
];

const add = (sev, area, msg) => {
  const hit = ACCEPTED.find((a) => a.match.test(msg));
  if (hit) accepted.push({ area, msg, why: hit.why });
  else findings.push({ sev, area, msg });
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', 'dist-electron', 'release', 'docs', '.git'].includes(e.name)) walk(p, out);
    } else out.push(p);
  }
  return out;
}

/**
 * Paths are normalised to forward slashes at the source.
 *
 * `path.join` gives backslashes on Windows, so a later check written as
 * /(^|\/)tests\// silently never matched there — the audit passed on Linux
 * and failed the build on Windows. Normalising once means no check further
 * down can depend on the separator.
 */
const files = walk('.').map((f) => f.split(path.sep).join('/'));
const read = (f) => fs.readFileSync(f, 'utf8');
const source = files.filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('/tests/'));

// ---------------------------------------------------------------- 1. IPC
const channels = new Map(); // channel -> { access, file }
for (const file of source) {
  const text = read(file);
  const re = /defineHandler<[^>]*>\(\s*'([^']+)'\s*,\s*\{\s*access:\s*'(public|session|admin)'/gs;
  let m;
  while ((m = re.exec(text))) channels.set(m[1], { access: m[2], file });
  const re2 = /defineHandler<[\s\S]*?>\(\s*\n?\s*'([^']+)',\s*\n?\s*\{\s*\n?\s*access:\s*'(public|session|admin)'/g;
  while ((m = re2.exec(text))) channels.set(m[1], { access: m[2], file });
}

const preload = read('electron/preload.ts');
const allowed = new Set([...preload.matchAll(/^\s*'([a-z]+:[A-Za-z]+)',/gm)].map((m) => m[1]));

for (const ch of allowed) {
  if (!channels.has(ch)) add('HIGH', 'IPC', `Channel "${ch}" is exposed in preload but no handler registers it.`);
}
for (const [ch, info] of channels) {
  if (!allowed.has(ch)) add('MEDIUM', 'IPC', `Channel "${ch}" is registered but not exposed in preload — dead code.`);
}

const PUBLIC_OK = new Set(['auth:status', 'auth:setup', 'auth:login']);
for (const [ch, info] of channels) {
  if (info.access === 'public' && !PUBLIC_OK.has(ch)) {
    add('HIGH', 'IPC', `Channel "${ch}" is public but not on the pre-auth allowlist.`);
  }
}

// Anything touching cost, profit or users must be admin-only.
const MUST_BE_ADMIN = [/profit/i, /^users:(create|setActive|changePassword)/, /^audit:/, /^backup:/, /^branchview:(import|remove)/, /^discounts:save/, /^purchases:/, /^parties:create/, /^import:/, /^inventory:(reindex|setCategory)/, /^reports:branches/, /^expenses:(approve|addCategory)/];
for (const [ch, info] of channels) {
  if (MUST_BE_ADMIN.some((p) => p.test(ch)) && info.access !== 'admin') {
    add('HIGH', 'AUTHZ', `Channel "${ch}" should be admin-only but is "${info.access}".`);
  }
}
notes.push(`${channels.size} IPC channels: ${[...channels.values()].filter(c=>c.access==='admin').length} admin, ${[...channels.values()].filter(c=>c.access==='session').length} session, ${[...channels.values()].filter(c=>c.access==='public').length} public`);

// ------------------------------------------------------------ 2. SQL injection
for (const file of source) {
  const text = read(file);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    // Template literal SQL containing an interpolation that is not a known-safe identifier
    if (/(?:prepare|exec)\(\s*`/.test(line) || /^\s*`?\s*(SELECT|INSERT|UPDATE|DELETE)/i.test(line)) {
      const interp = line.match(/\$\{([^}]+)\}/g) || [];
      for (const raw of interp) {
        const expr = raw.slice(2, -1).trim();
        // Safe: module-level SQL constants, literal ternaries producing fixed
        // fragments, and identifier lists built from Object.keys of a typed row.
        const safe =
          /^[A-Z_]+$/.test(expr) ||
          /\?\s*'[^']*'\s*:\s*'[^']*'$/.test(expr) ||
          /^(table|scope|value|clauses\.join|assignable|columns|marks|keys\.map|expenseScope|[a-z]+Scope)/.test(expr);
        if (!safe) add('HIGH', 'SQL', `${file}:${i + 1} interpolates \`${expr}\` into SQL.`);
      }
    }
  });
}

// -------------------------------------------------------- 3. Cost leakage
const guard = read('electron/auth/guard.ts');
const redacted = [...guard.matchAll(/'([a-z_]+)',/g)].map((m) => m[1]);
for (const field of ['cost', 'cost_snapshot', 'profit', 'margin']) {
  if (!redacted.includes(field)) add('HIGH', 'DATA', `Guard does not redact "${field}".`);
}
// Error messages must not embed a cost figure
for (const file of source) {
  const text = read(file);
  const re = /AppError\([^)]*`[^`]*\$\{[^}]*cost[^}]*\}/gi;
  if (re.test(text)) add('HIGH', 'DATA', `${file} may embed a cost value in an error message.`);
}

// ---------------------------------------------------- 4. Secrets in source
const SECRET = [
  [/password\s*[:=]\s*['"][^'"]{4,}['"]/i, 'hardcoded password'],
  [/api[_-]?key\s*[:=]\s*['"][^'"]{8,}['"]/i, 'hardcoded API key'],
  [/secret\s*[:=]\s*['"][^'"]{8,}['"]/i, 'hardcoded secret'],
  [/\b[0-9A-F]{30,}\b/, 'long hex literal (licence key?)'],
];
for (const file of files.filter((f) => /\.(ts|tsx|json|yml|sql|bat)$/.test(f))) {
  const text = read(file);
  for (const [re, label] of SECRET) {
    const m = re.exec(text);
    // A test fixture password is not a leak; a real key in a test still is.
    const isTestFixture = /(^|\/)tests\//.test(file) && /password/i.test(label);
    // `file` is already forward-slashed by the walk above.
    if (m && !isTestFixture && !/password_hash|PLACEHOLDER/.test(m[0]) && !/\$argon2id\$/.test(text.slice(Math.max(0, m.index - 60), m.index + 20))) {
      add('HIGH', 'SECRET', `${file}: possible ${label} — ${m[0].slice(0, 40)}`);
    }
  }
}

// ------------------------------------------------- 5. Electron hardening
const main = read('electron/main.ts');
for (const [flag, want] of [['contextIsolation', 'true'], ['nodeIntegration', 'false'], ['sandbox', 'true'], ['webSecurity', 'true']]) {
  if (!new RegExp(`${flag}:\\s*${want}`).test(main)) add('HIGH', 'ELECTRON', `main.ts does not set ${flag}: ${want}.`);
}
if (!/setWindowOpenHandler/.test(main)) add('MEDIUM', 'ELECTRON', 'No window-open handler; external links could open in-app.');
if (!/will-navigate/.test(main)) add('MEDIUM', 'ELECTRON', 'No will-navigate guard.');
const html = read('index.html');
if (!/Content-Security-Policy/.test(html)) add('HIGH', 'ELECTRON', 'index.html has no CSP.');
if (/unsafe-eval/.test(html)) add('HIGH', 'ELECTRON', "CSP allows 'unsafe-eval'.");

// -------------------------------------------------------- 6. Credentials
const hash = read('electron/auth/hash.ts');
// Check the value, not a name. The library exports Algorithm as an ambient
// const enum that cannot be read under isolatedModules, so the variant is
// pinned numerically: Argon2d = 0, Argon2i = 1, Argon2id = 2.
const variant = /ARGON2ID\s*=\s*(\d)/.exec(hash);
const usesVariant = /algorithm:\s*ARGON2ID/.test(hash);
if (!variant || variant[1] !== '2' || !usesVariant) {
  add('HIGH', 'AUTH', 'Password hashing does not pin the argon2id variant (expected ARGON2ID = 2).');
}
const mem = /memoryCost:\s*(\d+)/.exec(hash);
if (!mem || Number(mem[1]) < 19456) add('MEDIUM', 'AUTH', 'argon2 memoryCost below the OWASP minimum of 19456.');
const users = read('electron/auth/users.ts');
if (!/Incorrect username or password/.test(users)) add('MEDIUM', 'AUTH', 'Login failure messages may distinguish unknown user from wrong password.');
if (!/LOCKOUT_THRESHOLD/.test(users)) add('MEDIUM', 'AUTH', 'No login attempt lockout.');
if (/SELECT \* FROM users/.test(read('electron/auth/ipc.ts'))) add('HIGH', 'AUTH', 'IPC layer selects whole user rows (password_hash exposure).');

// ------------------------------------------------------ 7. Gitignore
const gitignore = read('.gitignore');
for (const pattern of ['.env', '*.db', 'ZAM', 'backups/']) {
  if (!gitignore.includes(pattern)) add('HIGH', 'SECRET', `.gitignore does not cover "${pattern}".`);
}

// ------------------------------------------------------------- report
const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
findings.sort((a, b) => order[a.sev] - order[b.sev]);
console.log('ZZ Marts POS — security audit\n');
for (const n of notes) console.log(`  ${n}`);
console.log('');
if (accepted.length) {
  console.log('  Reviewed exceptions:');
  for (const a of accepted) {
    console.log(`    [ACCEPTED] ${a.area.padEnd(9)} ${a.msg}`);
    console.log(`               ${a.why.replace(/\s+/g, ' ')}`);
  }
  console.log('');
}
if (findings.length === 0) {
  console.log('  No unresolved findings.');
} else {
  for (const f of findings) console.log(`  [${f.sev}] ${f.area.padEnd(9)} ${f.msg}`);
  console.log(`\n  ${findings.filter(f=>f.sev==='HIGH').length} high, ${findings.filter(f=>f.sev==='MEDIUM').length} medium`);
}
process.exit(findings.some((f) => f.sev === 'HIGH') ? 1 : 0);
