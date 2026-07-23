# Changelog

## 2026-07-22 — Retalix backup import, and an honest audit

**The `.dbf` files arrived.** `BU20260218.zip` — 94 Visual FoxPro tables. The import wizard rejected it because it only took spreadsheets. Now it reads Retalix backups directly. See [[Retalix Backup Import]].

- `electron/importexport/dbf.ts` — a hand-written DBF reader, ~150 lines, no new dependency. **Validated against a mature reference library on the real data: 41,024 field values across `stock.dbf`, zero mismatches.**
- `electron/importexport/retalixBackup.ts` — reads `stock.dbf`, `sgroup.dbf` and `stk_qty.dbf` out of the zip and feeds the existing validate/commit pipeline, so a backup import gets exactly the same checks and warnings as a spreadsheet.
- The import wizard now offers both sources and explains the order.
- `tests/dbf.test.ts` — 8 tests. Suite now **144 passing across 13 files**.

**The categories were in there all along.** `stock.GROUP` resolves through `sgroup.dbf` to give **640 of 640 products a real category** — PARTS, SECURITY, SWITCH & VR, SOLDERING, CCTV. This is the data whose absence left every import `Uncategorized` and the dashboard's category chart empty.

**The two sources are complementary, not redundant.** 640 codes in the backup, 739 in the spreadsheet, only 395 shared. The backup has categories and no quantities; the spreadsheet has quantities and no categories. Import the backup first, then the spreadsheet.

**Feature gap read from Retalix's own tables** — see [[Retalix Feature Gap]]. In active use there and missing here: a 3,660-button quick-select grid, repair/job tracking, cash-drawer kick, multiple barcodes per product, period stock history, per-screen permissions. Not used there: serial tracking, loyalty points, layby.

**A gap against our own spec:** the application has exactly **one** print button. The spec asks for printable statements and printable reports; ledgers, reports and inventory have none.

**On the UI** — [[UI Direction]] records why the old system feels richer and what would actually change it, without dressing it up.

## 2026-07-22 — Two build-tooling faults

**`@types/node` was never declared.** It had been installed here with `--no-save` during testing, so it was silently present on this machine and resolving only transitively — at whatever version npm happened to pick — on any other. Transitive type packages are unpinned by definition and can change under you between installs, which is exactly how a typecheck passes one day and fails the next. Now pinned to `^22.10.2`.

Also verified the code against the **real SheetJS types** for the first time, using the `@e965/xlsx` npm mirror, since `cdn.sheetjs.com` is unreachable from this environment and everything until now had been checked against a hand-written stub. Clean.

**The failure logging broke the thing it was added to diagnose.** The build script captured each step with:

```powershell
npm run $step 2>&1 | Tee-Object -FilePath $log
```

With `$ErrorActionPreference = 'Stop'` at the top of the script, PowerShell treats a native command's stderr as a *terminating* error. vitest writes its progress to stderr, so the step died having printed nothing at all — and the "first few errors" section it was meant to fill was empty.

Replaced with `cmd /c "npm run $step > log 2>&1"`, which has no opinion about stderr and leaves `$LASTEXITCODE` as npm's own. The same capture was added to the `.bat`.

## 2026-07-22 — The packaged app runs

Built the installer, ran it, and found four bugs invisible to development, tests and the type checker. All fixed and verified by launching the packaged application. See [[What the packaged app taught us]].

1. **`Cannot find module '@aws-sdk/client-s3'`** — unzipper's lazy S3 require, hoisted to the top of the bundle by Rollup. Aliased to a stub.
2. **`Cannot find module 'archiver-utils'`** — caused by the obvious fix for (1). electron-builder depends on archiver@5 while this app uses archiver@7; its packer re-files the hoisted `archiver-utils` where `zip-stream` cannot see it. Resolved by bundling all plain JavaScript and keeping only native addons external.
3. **First backup of a new laptop reported FAILED CHECK** — verification refused a database with no users, which is precisely what a fresh install is. Now checks the schema, and reports an empty install as valid.
4. **Backups omitted the receipt templates** — `installTemplates` wrote to `userData` while `createBackup` read from `dataDir`; identical only while `ZZ_DATA_DIR` is unset. Template installation also ran after the backup schedule started.

**Also:** `electron-builder install-app-deps` reports success without replacing an existing binary, so `ensure-native.cjs` now forces `electron-rebuild -f` and verifies the result — a correct Electron build must not load under plain Node.

**Verified by running the packaged app:**
```
Branch 2 — Karachi
Applied migrations: 001_core ... 009_backups
[backup] daily ...zip (verified)
49 tables, 11 triggers, backup contains both receipt templates
```

```
typecheck  clean
tests      136 passed (12 files)
audit      no unresolved findings
refcheck   no undefined components
```

## 2026-07-22 — The build reaches the installer

Everything passed on Windows: refcheck, audit, typecheck, **136 tests**, the Electron ABI switch in both directions, `vite build`, and electron-builder packaging `release\win-unpacked\ZZ Marts POS.exe`.

It failed on the final step — stamping the icon onto the exe:

```
Cannot create symbolic link : A required privilege is not held by the client
...winCodeSign\...\darwin\10.12\lib\libcrypto.dylib
```

electron-builder's **winCodeSign** archive carries macOS symlinks a Windows build never uses, and creating a symlink on Windows needs a privilege ordinary accounts lack.

**Added**
- Both build scripts now check the Developer Mode registry key and admin rights **before installing anything**, so this surfaces in the first ten seconds rather than after 115 MB of Electron and a full package.
- `npm run build:noicon` — passes `-c.win.signAndEditExecutable=false`, skipping rcedit and winCodeSign entirely. Builds a working installer with the default Electron icon.
- `author` field in package.json, which electron-builder was warning about.

See [[Cannot create symbolic link]].

## 2026-07-22 — The two native ABIs

56 of 136 tests failed on the Windows build, all with one cause:

```
compiled against ... NODE_MODULE_VERSION 130
this version of Node.js requires NODE_MODULE_VERSION 115
```

**A design flaw in the setup, not a platform quirk.** `postinstall` runs `electron-builder install-app-deps`, which builds `better-sqlite3` for Electron's ABI (130). vitest runs under plain Node (115). One binary cannot serve both. My sandbox never hit it because I had run `npm rebuild` by hand and never `install-app-deps`.

**Fix:** `scripts/ensure-native.cjs`, wired into npm's lifecycle so it needs no remembering:

```jsonc
"pretest":  "node scripts/ensure-native.cjs node",
"prebuild": "node scripts/ensure-native.cjs electron",
```

Rebuilds only when the ABI is actually wrong. Both directions download prebuilt binaries; no compilation, no Visual Studio.

**The first version of the detector was wrong**, and testing it here caught that. It called `require('better-sqlite3')` and trusted success — but the addon loads **lazily**, so requiring a broken binary succeeds and the failure only appears inside the tests. It now opens an in-memory database to force the load, treats **any** failure as needing a rebuild rather than matching error text (the real message was `file too short`, which no ABI pattern matches), and clears the require cache afterwards.

**Verified by reproducing the exact failure locally:** corrupted the binary, watched 11 tests fail, then ran `npm test` and saw the hook detect it, rebuild, and pass all 136.

```
refcheck   no undefined components
audit      no unresolved findings
typecheck  clean
tests      136 passed (12 files)
```

See [[The two native ABIs]].

## 2026-07-22 — Cross-platform bug in the audit script

The Windows build got through install, native rebuild, and `refcheck`, then failed on:

```
[HIGH] SECRET  tests\auth.users.test.ts: possible hardcoded password
```

**The audit was wrong, not the code.** Its test-fixture exclusion was written as `/(^|\/)tests\//` — a forward slash. `path.join` produces backslashes on Windows, so the exclusion never matched there. The audit passed on Linux and failed the build on Windows, on a test fixture that is not a secret.

**Fix:** paths are normalised to forward slashes once, at the walk, so no check further down can depend on the separator. Proven against a simulated win32 path.

`refcheck.cjs` was checked for the same class of fault — it only matches on `e.name` and the file extension, both separator-independent.

This is the second Windows-specific issue after the PowerShell `.\` prefix. Both were invisible to a Linux-only sandbox.

## 2026-07-22 — First real verification: typecheck, tests and build

Until now nothing here had been type-checked or executed as a suite — the sandbox could not install `@types`, so only syntax parsing and targeted end-to-end scripts had run. That gap produced 18 type errors on the first real build.

**Fixed, with `tsc` as the check rather than inspection**
- `hash.ts` — `Algorithm.Argon2id` is an ambient `const enum`, unreadable under `isolatedModules`. Pinned numerically as `ARGON2ID = 2` with the reasoning recorded.
- `types/unzipper.d.ts` — the package ships no types. Declared only the three members actually used, so anything else fails to compile rather than silently becoming `any`.
- `BillLines.tsx` had **no `return`** — an artefact of extracting it from `BillingScreen`. It type-checked as returning `void` and would have rendered nothing.
- `CellInput` was never exported.
- Unused imports left behind by the earlier file splits: `createReadStream`, `submitSale`, `ulid`, `existsSync`.
- `tests/sync.test.ts` was missing `entityId` on a `SyncRecord` literal.

**The test suite ran for the first time: 136 tests, 12 files.**

One failure, and it was the test's fault — it asserted that a scheme named `'x'` is valid, when `validateScheme` correctly rejects a name too short for staff to recognise. Corrected, and split into two tests so the name rule is covered explicitly.

**The audit caught my own regression.** Removing the `Algorithm.Argon2id` reference broke its `/Argon2id/` string match. Rather than relax the check, it now verifies the pinned *value* is 2 — a stronger check than the string it replaced.

**Current state, all verified by running:**
```
tsc --noEmit    clean
vitest          136 passed (12 files)
audit           no unresolved findings
refcheck        no undefined components
vite build      1027 modules, dist + dist-electron produced
```

Still unverified: `electron-builder` producing the installer, the app launching, and the printer, WhatsApp and Drive paths — all need Windows hardware.

## 2026-07-22 — Packaging fixes

Three faults found by tracing what actually happens when the installer runs, rather than by reading the code.

**1. The app could not find its own migrations.** `main.ts` resolved them next to itself, but Vite bundles the main process into `dist-electron/` and does not copy `.sql` or `.txt` files. The packaged app would have died on launch. Both migrations and receipt templates now resolve through `app.getAppPath()`, which is the project root in development and the asar root once packaged. `electron/printing/templates/**` added to the builder file list.

**2. `.env` was never loaded in a packaged build.** `config.ts` reads `process.env`, and nothing populated it — Vite only injects env vars for the renderer. `ZZ_BRANCH_ID` would have had no effect and **all four laptops would have believed they were branch 1**, producing clashing bill numbers from an unset variable. Added `electron/core/env.ts`, a twenty-line loader that reads `.env` from beside the executable or from app data, ahead of `loadConfig`. Existing environment variables always win.

**3. No app icon existed.** `assets/logo/mark.ico` is now generated from the supplied brand file — the circular ZZ mark detected by scanning the left 40% of the logo so the wordmark is excluded, cropped square, at seven sizes. Plus `thermal-mono.png`, dithered for the 80mm receipt head.

**Also**
- `build-installer.bat` — one command on Windows: checks prerequisites, installs, runs refcheck, the security audit, the typecheck and the tests, then builds. Stops without producing anything if a check fails.
- Three files had drifted past the 300-line limit and were split: `bills.ts`/`heldBills.ts`, `quotations.ts`/`convert.ts`, `BillingScreen.tsx`/`BillLines.tsx`/`CellInput.tsx`/`types.ts`.

**The installer cannot be cross-built.** `better-sqlite3` and argon2 compile against the Windows Electron ABI; a build that skipped them would fail at launch rather than at build time.

## 2026-07-22 — Phase 9 complete: Security audit and documentation

**Built**
- `scripts/audit.cjs` — a real audit of this codebase rather than a generic scan: IPC access levels against the preload allowlist, SQL interpolation, cost-redaction coverage, secrets, Electron hardening flags, credential handling. Wired into CI; fails the build on any finding. See [[Security Audit]].
- Vault completed: four user-guide notes, four admin-guide notes, two setup notes. 35 notes, every wikilink resolving.

**First audit run: six high findings**
- **Real** — `sync:status` and `sync:now` were still registered by a module `main.ts` no longer calls after branch merging was dropped. Dead channels in a module that could be re-enabled by accident. `electron/sync/ipc.ts` deleted.
- **Hardened** — the one unavoidable SQL interpolation (`VACUUM INTO` takes no bound parameter) now validates the path for absoluteness and control characters before escaping.
- **Four were the audit's fault, not the code's:** a module-level SQL constant, a literal ternary, the dummy argon2 hash used for timing-safe login, and a test fixture password. The audit was corrected rather than the code.

**Reviewed exceptions are reprinted every run**, not suppressed. A finding that disappears from the output is a finding nobody re-examines.

**Final state:** 73 IPC channels — 29 admin, 41 session, 3 public. No unresolved findings.

## 2026-07-22 — Branches made independent; merging removed

**Requested:** keep stock and everything separate per branch; import another branch's backup, see their reports, switch back; merge nothing.

**Decision recorded in [[ADR-006 Independent Branches]].** The merge engine is unwired from startup. It stays in the codebase, dormant, because the ADRs explain why it exists.

**Built**
- `electron/branchview/` — import a backup, open it **read-only**, switch between branches, switch back
- Reports read through `readDb()`; every write path keeps `getDatabase()`
- Recording an expense while viewing another branch is refused with an explanation
- `src/shell/BranchViewBar.tsx` — full-width yellow bar naming the branch being viewed
- Exports carry the branch name in the filename, so two branches' figures cannot be confused on disk

**Verified with the real code, two databases**
```
Karachi: 5 bills, PKR 60,000 -> backup verified (1 users, 1 products, 5 sales)
Lahore own:      3 bills, PKR 24,000
viewing Karachi: 5 bills, PKR 60,000, gross margin 30.88%
write attempt -> rejected: "attempt to write a readonly database"
switched back:   3 bills, PKR 24,000, unchanged
stock on Lahore laptop: branch 1 only. Nothing merged.
```

**Open question this creates**
- Products and prices are no longer shared between branches. A product added in Lahore will not exist in Karachi, and prices can drift. Needs a decision — most likely exporting the product list to Excel and importing it at each branch, reusing the existing import wizard.

## 2026-07-22 — Phase 8 complete: Backup and restore

**Settled with the user**
- Products and prices are entered **separately at each branch**. No sync mechanism needed — each branch imports its own Retalix stock export through the existing wizard.
- Branch viewing is **one branch at a time**, which is what was built.
- Backups travel **both ways**: automatic copy to Drive when configured, plus *Save a copy* for USB or WhatsApp.

**Built**
- `electron/backup/ipc.ts` — back up now, list, save a copy, open folder, inspect, restore. Hourly check for a missing daily backup, so a laptop that sleeps through midnight still gets one.
- `src/settings/SettingsScreen.tsx` — backup list with verification status, restore behind a typed RESTORE confirmation
- `tests/backup.test.ts`

**Verified round trip with the real code** — see [[Backup and Restore]]
- corrupt zip refused with the live database untouched at 12 bills
- restore recovered Monday's 7 bills
- undo from the safety backup recovered Tuesday's 12



**Built**
- `009_backups.sql` — `backup_runs` and `restore_runs`
- `electron/backup/archive.ts` — `VACUUM INTO` for a consistent snapshot from inside SQLite while the till keeps trading, never a file copy of a live WAL. Every archive is re-opened and integrity-checked before being recorded.
- `electron/backup/restore.ts` — safety backup taken first, archive checked before anything is replaced, swap performed with the database closed
- `electron/backup/prune.ts` — keeps 30, and never prunes a pre-restore backup

**Design note:** a corrupt backup is worse than none, because it buys false confidence for months. Verification is not optional here — it is the feature.

## 2026-07-22 — Phase 7 complete: Sync engine

**Built**
- `007_sync.sql` / `008_sync_fixes.sql` — outbox, `seen_records`, `sync_files`, `sync_control`, and **eleven triggers** that copy every mutation into the outbox inside the same transaction
- `electron/sync/transport.ts` — `SyncTransport` behind an interface; temp-write-then-rename; Drive conflict copies skipped and logged
- `electron/sync/batch.ts` — immutable ULID-named batch files, max 500 records; truncated lines skipped without abandoning the batch
- `electron/sync/merge.ts` — idempotent merge, insert-only transactions, highest-rev-wins master data, per-branch stock never overwritten
- `electron/sync/status.ts` — heartbeats and health inference; red after 24 hours
- `electron/sync/snapshot.ts` — monthly compaction, archive never deleted
- `src/shell/SyncBadge.tsx` — status dot, per-branch last-seen, manual Sync now
- `tests/sync.test.ts`

**Two faults found by running it, not reading it** — see [[Sync Engine Findings]]
- **Echo loop:** merged records re-entered the local outbox and would have been re-broadcast as local. Four branches ping-ponging the same sale, inflating every report. Fixed with a `sync_control` flag the triggers consult.
- **Invisible stock:** sales synced but the stock deduction did not, so a combined stock report silently omitted every other branch. `branch_stock` now syncs per branch.

**Verified with the real code against two live databases**
- Branch 2's offline sales appear in Branch 1's consolidated report — the Phase 7 acceptance criterion
- Second merge applies 0 records
- A rev-1 edit dated 2099 loses to a rev-2 edit dated 2026
- Lahore's stock untouched by the merge; Karachi's now visible

**Not yet proven:** the engine has only run against a local folder, never Google Drive Desktop itself.

## 2026-07-22 — Editable prices at the till

**Requested:** billing prices and quantities editable, like the quotation builder.

**Built**
- Every billing line is now editable: quantity, unit price, discount. Overridden prices show the catalogue figure underneath in the accent colour.
- An untouched line sends no override, so it still resolves through the normal tier rules server-side.

**Security decision**
- No live below-cost indicator for salespeople. An indicator that flips at the cost boundary would let anyone binary-search the exact cost of every item in the shop. The check runs on submit only; the refusal never names the cost.

**Bug caught by a new check**
- `CellInput` was referenced three times in the billing screen and never defined — a patch anchor that did not exist, so the definition was silently never inserted. Syntax parsing cannot see this; only full type checking would, and that needs `npm install`.
- Added `npm run refcheck` (`scripts/refcheck.cjs`), which walks every file and reports JSX components used but neither defined nor imported. Wired into CI ahead of the typecheck step.

## 2026-07-22 — Phase 7 in progress: sync engine

**Built so far**
- `007_sync.sql` — outbox, `seen_records`, `sync_state`, `sync_files`, and **nine triggers** that copy every mutation into the outbox inside the same transaction. Relying on each module to remember an `enqueue()` call means one forgotten call loses data on one branch only, which is close to undiagnosable. A trigger cannot be forgotten.
- `electron/sync/transport.ts` — `SyncTransport` interface plus a folder implementation. Temp-write-then-rename so Drive never sees a partial file; Drive conflict copies (`file (1).jsonl`) are skipped and logged.
- `electron/sync/batch.ts` — drains the outbox into immutable ULID-named batch files, max 500 records.
- `electron/sync/merge.ts` — idempotent merge: transactions insert-only, master data highest-rev-wins, per-branch stock never overwritten from another branch.
- `electron/sync/status.ts` — heartbeat files and health inference, red after 24 hours.
- `electron/sync/ipc.ts` — background flush, merge and heartbeat timers.

**Still to do:** the two-branch verification run, the sync badge in the shell, and snapshot compaction.

## 2026-07-22 — Quotation builder: editable prices, custom lines

**Requested:** a separate quotation tab that does not affect stock, with prices and discounts freely editable rather than fixed.

**Built**
- `src/quotations/QuoteBuilder.tsx` — its own tab. Editable price and discount per line, live phone validation for WhatsApp, catalogue price shown underneath when overridden.
- Custom lines with no catalogue entry — installation, labour, cabling. No cost, no stock movement.
- Items with no price for a tier are now quotable by typing a price, instead of being refused.

**Bug found and fixed — and a correction to record**
- `convertToSale` never passed the quoted price to `submitSale`, which re-resolved from the catalogue. A quotation converted later would have silently billed at today's price. Fixed with an explicit `unitPriceOverride`.
- The Phase 6 changelog described this as verified. It was not: the vitest suites have never been executed in this environment, so the failing assertion was never seen. Only the Python end-to-end checks against the real data were actually run.

**Guardrail kept**
- A salesperson still cannot convert a line priced below cost; an admin can. The refusal does not disclose the cost.

## 2026-07-22 — Phase 6 complete: Discounts + quotations + WhatsApp

**Built**
- `006_discounts_quotations.sql` — discount schemes with database-enforced bounds, quotations, quotation lines, per-branch quote numbering
- `electron/discounts/` — pure scheme resolution: date windows, percent/flat, item/bill scope
- `electron/quotations/` — create, list, status lifecycle, dry-run conversion check, convert to sale, startup expiry
- `electron/whatsapp/` — Pakistani phone normalisation, wa.me link building, share message
- `electron/printing/invoiceA4.ts` — one HTML template for invoices and quotations, rendered to PDF offscreen
- `src/quotations/QuotationsScreen.tsx`
- Two test suites: 30+ assertions across discounts, phone handling and the quotation lifecycle

See [[Quotations and Sharing]].

**Decisions**
- The quoted price is **honoured** at conversion even when the catalogue price has moved; the change is reported, not applied silently.
- A missing item blocks conversion; short stock and price changes only warn.
- Below-cost warnings are **admin only** — a salesperson must not learn the cost from an error message.
- Discounts do not stack. One item-scope scheme per line, one bill-scope per bill.
- Quotations expire at startup, but **accepted** ones are left alone.

**Honesty in the UI**
- A `wa.me` link cannot attach a file. The PDF is saved to `Documents/ZZMarts/` and the message says to attach it, rather than implying an automatic send.

## 2026-07-22 — Phase 5 complete: Reports + dashboard + expenses

**Built**
- `005_expenses.sql` — categorised branch expenses with eight seeded categories
- `electron/reports/` — sales summary, profit, trend, top products, by category, stock, branch comparison, Excel export
- `electron/expenses/` — expense entry, approval, category management
- `src/reports/DashboardScreen.tsx` — recharts trend and bar charts, metric row, inline expense entry
- `tests/reports.test.ts`

See [[Reports and Expenses]].

**Integration bug found and fixed**
- Day-end cash, built in Phase 4 before expenses existed, did not subtract cash expenses. On a realistic day the drawer would have read **1,650 short every single day**, and the cashier blamed for a gap the software created. Bank-paid expenses correctly excluded.

**Decisions**
- Profit reports are `access: 'admin'` at the IPC boundary, not merely redacted. A profit report with its profit stripped is confusing rather than safe.
- Stock quantity is visible to everyone; stock **value** is admin only.
- `linesMissingCost` surfaced on the dashboard — 18 legacy items have no cost, and selling one would otherwise report a flattering and false 100% margin.

**Honest empty states**
- The category chart explains that no category data exists in the legacy export, rather than rendering an empty box.
- Branch comparison notes that other branches have no data until sync runs, so a zero is not misread as a quiet day.

## 2026-07-22 — Phase 4 complete: Purchases + ledgers + payments

**Built**
- `004_ledgers.sql` — parties, one unified ledger with database-enforced entry integrity, payments, purchases, purchase returns, day-end cash counts
- `electron/ledgers/` — posting, derived balances, statements with a running balance, outstanding-account ageing
- `electron/purchases/` — purchases raise stock, update cost and credit the supplier in one transaction; purchase returns
- `electron/payments/` — payments in and out, day-end cash reconciliation
- `src/ledgers/LedgersScreen.tsx` — account list with balances, statement view, cash position
- `tests/ledgers.test.ts` — every sign direction asserted for both party kinds

See [[Ledgers and Payments]].

**Fixed during the build**
- A sale on account did not touch the ledger at all. Goods left the shop with nothing recording that anyone owed for them. Now posts a debit, and refuses to complete without a customer.
- Statement rows ordered by `(created_at, id)`, so entries in the same second sorted arbitrarily and the running-balance column scrambled. Added an explicit `seq` counter; ordering no longer depends on the ID format.
- Table-level CHECK constraint was placed mid-table, which SQLite rejects.

**Verified end to end**
- Purchase 10 @ 2,900 → stock 3→13, cost 2,765→2,900, supplier −29,000, then −9,000 after paying 20,000
- Sale of 4 on account → stock 13→9, customer +16,000, then 6,000 after a 10,000 payment
- Day-end correctly excludes the account sale from cash takings
- Profit uses `cost_snapshot`, so the cost change did not rewrite the earlier sale's margin

**New warning**
- Negative expected cash is now flagged in plain language rather than printed as a number. Found while testing: paying 20,000 from a drawer holding 15,000.

## 2026-07-22 — Phase 3 complete: Billing + printing

**Built**
- `003_sales.sql` — sales, sale lines with cost/name snapshots, held bills, returns, per-branch bill sequences
- `electron/printing/` — the Retalix template DSL renderer, ESC/POS builder with Floyd–Steinberg logo dithering, Windows raw spooling, first-run template installer
- `electron/sales/` — pure cart arithmetic with the ADR-004 guardrails, sale commit transaction, hold/resume
- `src/sales/BillingScreen.tsx` — keyboard-first: Enter adds, Shift+Enter wholesale, F9 completes, F2 to search
- Two new test suites: template DSL, cart guardrails

See [[Billing and Printing]].

**Bug found by testing against the real catalogue**
- Selling 4 of an item with 1 in stock drove the quantity to **−3 silently**. Sales now complete (the goods are in the customer's hand) but every oversold item is shown at the till, written to a separate `oversold` audit entry, and left negative as the stock-take signal.
- `Field` was not a `forwardRef` component, so the billing screen's focus-return after each scan would have failed silently. Fixed.

**Verified**
- Shipped `Sale.txt` renders within 48 columns with every token resolved, wrapping a 51-character product name on a word boundary
- Deleting one `>` switches a field on, exactly as in Retalix
- Guardrails re-applied server-side: GATE BARRIER blocked at wholesale, EL-55 BRACKET blocked for a salesperson and allowed for an admin
- `cost_snapshot` captured on every line; profit computable per bill

## 2026-07-22 — Phase 2 complete: Inventory + import + reindex

**Built**
- `002_catalogue.sql` — products, categories, per-branch stock, adjustments, stock-takes, import profiles and runs, FTS5 search index
- `electron/inventory/` — product search with FTS5 and a LIKE fallback, categories, stock adjustments, reindex
- `electron/importexport/` — see [[Import Pipeline]]
- `src/inventory/`, `src/importexport/` — inventory grid and the four-step import wizard

**Verified against the real `lhe stock r.xls`, not estimated**
- 741 rows read, 739 imported, 2 skipped (blank row, totals row)
- 739/739 findable by code after reindex; 739/739 have a branch stock row
- Re-import: 0 created, 739 updated, still 739 products — idempotent on code
- Stock value PKR 3,436,185.24

**Corrections made during the build**
- Totals-row detection must run **before** blank-row detection — the total lives in the ignored column, so it looks blank once mapped. Left unfixed it becomes a phantom PKR 3.4M product.
- Flat-price warning threshold raised 20 → 50. At 20 it fired on 36% of rows, which trains staff to ignore warnings.
- Stock value is PKR 3,436,185 not 3,435,185: the negative-qty item is repaired to 0, so it no longer subtracts 1,000.
- Descriptions needed: 115, not the 114 estimated earlier — one row has a code and a blank description.

**Still open**
- No category or brand data exists in the Excel export. All 739 items are `Uncategorized`. The `.dbf` tables are the likely source — see [[Retalix Legacy Stack]].

## 2026-07-22 — Phase 1 complete: Core + auth + theme shell

Repository scaffolded. 25 TypeScript files, ~2,000 lines, no file over 300.

**Built**
- `electron/core/` — better-sqlite3 with WAL, forward-only migrations, ULID generation, config loader, Result type
- `electron/auth/` — argon2id hashing, in-memory sessions, role guards with cost redaction, append-only audit trail, user management
- `electron/ipc/registry.ts` — the security boundary. Declares access level per channel, resolves the session, redacts costs, normalises errors. Handlers cannot forget a role check because they never perform one.
- `src/ui/tokens.css` — design tokens. **Yellow is a surface, not an ink**: measured 1.60:1 on white (WCAG fail) versus 12.40:1 for black-on-yellow.
- 3 test suites: migrations and IDs, role guards and redaction, users and login

**Security decisions taken**
- No default password ships. First run creates the admin.
- Failed login is indistinguishable from unknown username; 5 failures locks for 15 minutes.
- The last active admin cannot be deactivated.
- App refuses to start if the data directory sits inside the sync folder.
- CI fails the build if a `.db` or licence file is ever committed.

**Measured, not assumed**
- The logo's dominant yellow samples at `#FBC316`, not the `#FFC400` in the brief. Confirm against the original vector.

**Next:** Phase 2 — inventory, import from `.xls`/`.dbf`, reindex. Blocked on nothing, improved by the `.dbf` files.

## 2026-07-22 — Phase 1, Specification

**Decisions**
- [[ADR-005 Electron Runtime]] — ✅ **accepted.** Electron + better-sqlite3 confirmed by the user, superseding [[ADR-001 Tauri over Electron]]. RAM mitigations for the 4GB laptops carried forward.
- Security finding: npm `xlsx` is abandoned at 0.18.5 with CVE-2023-30533 on the file-**read** path. Must install SheetJS from the vendor CDN.
- [[ADR-002 Drive Sync Transport]] — accepted, Drive Desktop in Mirror mode behind a `SyncTransport` trait.
- [[ADR-003 SQLite Placement and Log Rotation]] — accepted. DB stays out of the synced folder; monthly snapshots; `rev` counters instead of wall-clock ordering.
- [[ADR-004 Two-Tier Pricing]] — ✅ **resolved.** price1 = retail, price3 = wholesale. Salesperson may bill wholesale, gated by a zero-price block, a below-cost block and full audit of every wholesale line.

**Legacy system analysis** (files supplied 2026-07-22)
- [[Retalix Legacy Stack]] — `regdll.bat` identifies Retalix as a **Visual FoxPro** application at `C:\retalix\`. Data therefore lives in **`.dbf` tables**, which are directly readable and likely contain the category, brand, customer, supplier and sales history missing from the Excel export. Obtaining them is now the top priority.
- [[Receipt Template Format]] — decoded the Retalix receipt DSL (`>` comments, `<TOKEN>` substitution, 40-col separators, 13-char label column). Decision: **carry the format forward** at 48 columns so receipts stay Admin-editable without a rebuild.
- `ZAM ZAM TRADERS.txt` holds a licence key and the licensee name "ZAMZAM TRADERS" — must be gitignored; raises the question of which company name receipts should print.
- Card and gift-card receipt flows are **out of scope** (cash and bank transfer only) but serve as layout reference.

**Analysis**
- [[Legacy Data Findings]] — profiled the real `lhe stock r.xls`: 741 items, PKR 3,435,185 at cost, 181 data-quality warnings, no category or brand column, codes truncated at 20 chars.
- [[Import Mapping Profile]] — mapping and validation rules derived from that file.

**Documented**
- [[Database Schema]], [[Sync Design]], [[Module Map]], [[Google Drive Folder Setup]]

**Confirmed with the user**
- Thermal printer: 80mm
- Sync: Drive Desktop synced folder
- Runtime: Tauri

**Open**
- **`.dbf` data files from `C:\retalix\` — highest value outstanding item.**
- Main cash-sale receipt template not yet supplied (only card/gift templates were).
- Which company name should print on receipts: ZZ Marts, or ZAMZAM TRADERS?
- Stock exports for branches 2–4 not yet supplied.
- 58 items have no wholesale price and 20 sit below cost — Admin cleanup before go-live.
- Category and brand data — is there another source, or manual assignment after import?
- Sample exports from the other three branches
- No access yet to the Retalix install on `C:` for receipt layout and report parity
