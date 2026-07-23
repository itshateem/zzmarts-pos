# Security Audit

Phase 9. `npm run audit` — `scripts/audit.cjs`, wired into CI.

The spec called for a security-audit pass over authentication, roles and data handling. Rather than run a generic scanner, the audit checks the things that can actually go wrong in *this* codebase, and fails the build on any finding.

## What it checks

| Area | Check |
|---|---|
| **IPC** | Every registered channel is exposed in the preload allowlist, and vice versa |
| **IPC** | Only `auth:status`, `auth:setup` and `auth:login` may be `public` |
| **AUTHZ** | Channels touching profit, users, backups, imports or purchases must be `admin` |
| **SQL** | Any interpolation into SQL, excluding module-level constants and literal ternaries |
| **DATA** | The redaction guard still covers `cost`, `cost_snapshot`, `profit`, `margin` |
| **DATA** | No error message embeds a cost value |
| **SECRET** | Hardcoded passwords, API keys, long hex literals; `.gitignore` covers `.env`, `*.db`, the licence file and `backups/` |
| **ELECTRON** | `contextIsolation`, `nodeIntegration`, `sandbox`, `webSecurity`, window-open handler, navigation guard, CSP without `unsafe-eval` |
| **AUTH** | argon2id with `memoryCost` ≥ 19456, indistinguishable login failures, attempt lockout, no `SELECT *` on users at the IPC layer |

Current state: **73 channels — 29 admin, 41 session, 3 public. No unresolved findings.**

## What the first run found

Six high findings. One real, one needing hardening, four false positives that were the audit's fault rather than the code's.

**Real — dead IPC wiring.** `sync:status` and `sync:now` were still registered by a module that `main.ts` no longer calls, after branch merging was dropped ([[ADR-006 Independent Branches]]). Channels nobody can reach, in a module that could be re-enabled by accident. `electron/sync/ipc.ts` deleted; the dormant engine and its tests remain.

**Hardened — the one unavoidable SQL interpolation.** `VACUUM INTO` takes no bound parameter; SQLite requires a literal path. The path is application-built and never user input, but it is now checked for absoluteness and control characters before the quote-escaping.

**False positives fixed in the audit, not the code:** a module-level `SELECT` constant, a literal ternary producing a fixed SQL fragment, the dummy argon2 hash used for timing-safe login, and a test fixture password.

## Reviewed exceptions are printed, not suppressed

The `VACUUM INTO` interpolation is listed in `ACCEPTED` with its justification, and **reprinted on every run**:

```
[ACCEPTED] SQL  archive.ts:50 interpolates `target.replace(...)` into SQL.
           VACUUM INTO takes no bound parameter — SQLite requires a literal
           path. Application-built from dataDir plus a generated ULID, never
           user input, checked for absoluteness and control characters.
```

A finding that disappears from the output is a finding nobody re-examines. Silently whitelisting is how a real problem hides behind an old decision.

## Two design choices this audit exists to protect

**Profit is admin-gated at the IPC boundary, not redacted.** A report with its numbers stripped is confusing rather than safe, so the channel refuses outright.

**No live below-cost indicator for salespeople.** An indicator that flips at the cost boundary lets anyone binary-search the exact cost of every item in the shop in a dozen keystrokes. The check runs on submit only.

Related: [[Users and roles]], [[Database Schema]], [[ADR-005 Electron Runtime]]
