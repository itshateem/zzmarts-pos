# ZZ Marts POS

Offline-first, multi-branch Point of Sale for ZZ Marts — electronics, home automation, security and appliances. Replaces the legacy Retalix installation at `C:\retalix\`.

Runs on four Windows laptops, one per branch. **Every laptop bills, prices and reports with no internet at all.** Branches reconcile through a Google Drive folder when a connection appears.

**All 9 phases are complete.** core, authentication, theme shell, inventory, the stock importer, billing with 80mm thermal printing, purchases/ledgers/payments, reports with a charted dashboard, discounts/quotations/WhatsApp sharing, backup and restore, read-only viewing of other branches, and the security audit.

## Requirements

- Windows 10 or 11
- Node.js 20+
- Visual Studio Build Tools with the C++ workload — `better-sqlite3` is a native module and must compile

## Building the installer

On a Windows laptop with Node.js 20+ and the Visual Studio C++ build tools:

```powershell
.\build-installer.ps1     # PowerShell - the leading .\ is required
build-installer.bat       # Command Prompt
```

It checks the prerequisites, installs, runs the tests and the security audit, and leaves `ZZ Marts POS Setup.exe` in `release\`. The app icon is already generated from the ZZ mark at `assets/logo/mark.ico`.

**The installer cannot be cross-built from Linux or macOS.** `better-sqlite3` and the argon2 binding compile against the Windows Electron ABI, so the build must run on Windows.

## Running it in development

```bash
npm install          # 3-8 min; compiles native modules
copy .env.example .env
notepad .env         # set ZZ_BRANCH_ID for THIS laptop
npm run dev
```

The window opens and asks you to create the first admin.

**If `npm install` fails on `better-sqlite3`**, the Visual Studio C++ build tools are missing — install "Desktop development with C++", reopen the terminal, try again. This is the most common first-day problem by a wide margin.

**If it fails on `xlsx`**, that package comes from `cdn.sheetjs.com` rather than npm, deliberately. Check the connection and retry; do not substitute the npm version.

On first launch the app asks you to create the first admin. **No default password ships with this software** — there is no account to forget to disable.

> **Set `ZZ_BRANCH_ID` before the first sale.** Each of the four laptops needs a different number. Two laptops sharing a number will interleave their transaction logs and corrupt both branches' stock.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Vite + Electron with hot reload |
| `npm test` | Vitest suite |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run build` | Production build and Windows installer into `release/` |
| `npm run rebuild` | Rebuild native modules after an Electron version change |
| `npm run audit` | Security audit — fails on any finding |
| `npm run refcheck` | Scan for components used but never defined |

**If `npm install` fails on `better-sqlite3`,** you are missing the C++ build tools, or Electron changed version. Install the build tools, then `npm run rebuild`. This is the most common first-day problem.

## Layout

```
electron/          MAIN PROCESS — trusted. Owns the database, roles, devices.
  core/            db, migrations, config, ULIDs, Result type
  auth/            argon2id hashing, sessions, role guards, audit trail
  ipc/registry.ts  the security boundary — every request passes through here
  migrations/      forward-only .sql, applied at startup
src/               RENDERER — untrusted. Presentation only.
  ui/tokens.css    design tokens
  core/api.ts      typed wrapper over the preload bridge
tests/             vitest
docs/vault/        Obsidian vault — architecture, decisions, guides
```

Read `docs/vault/00 Home.md` first. Every architectural decision is recorded there as an ADR.

## Security model

The renderer is treated as hostile. `contextIsolation` on, `nodeIntegration` off, `sandbox` on, strict CSP, no remote content, and a preload bridge that exposes one function over an explicit channel allowlist.

**A Salesperson never receives cost or profit data.** Redaction happens in `electron/auth/guard.ts`, in the main process, before serialisation — not by hiding a column in React, which is a stylesheet rather than a control. `tests/auth.guard.test.ts` proves it for nested and joined structures.

Sessions live in main-process memory. The renderer holds an opaque token and nothing else — no role it could tamper with. Passwords are argon2id. Five failed attempts locks an account for fifteen minutes, and a wrong password is indistinguishable from an unknown username.

## Two rules that protect the data

1. **The SQLite database must never sit inside the Google Drive folder.** Drive will conflict-copy or corrupt an open database with a live WAL. The app refuses to start if it detects this.
2. **`ZAM ZAM TRADERS.txt` is a Retalix licence key.** It is gitignored, CI fails if it is ever committed, and it must not leave the premises in a backup.

## Importing the legacy stock

Sign in as Admin → **Import stock** → choose the Retalix export. Columns are detected automatically for the standard `part_no / desc / price1 / price3 / cost / qty` layout, including sending the derived stock-value column to *Don't import*.

The wizard shows a validation report before anything is written. Warnings never block: export the list to Excel, correct it later, and import again — matching is on item code, so re-importing updates in place rather than duplicating.

Verified against the real Lahore export: 741 rows read, 739 imported, 2 skipped, and every one of the 739 findable by code and sellable after reindex.

**`price1` is retail, `price3` is wholesale.** Where no wholesale price exists (58 items in the Lahore file) the wholesale tier is disabled for that item rather than billing it at zero.

## At the till

Keyboard-first, no mouse required:

| Key | Does |
|---|---|
| `F2` | Jump to the item search |
| `Enter` | Add the highlighted item at **retail** |
| `Shift`+`Enter` | Add it at **wholesale** |
| `F9` | Complete the sale and print |

Receipts render from editable templates in `%APPDATA%\ZZMartsPOS\templates\`. Open `Sale.txt` in Notepad to change the wording — no rebuild needed. A line starting with `>` is switched off; delete the `>` to switch it on.

Overselling is allowed but never silent: if stock says 1 and you sell 4, the sale completes, the till shows the discrepancy in red, and the item is left negative as the stock-take signal.

## Accounts

Customers and suppliers share one ledger and one balance each — the khata model. The screen never says debit or credit; it says **"12,000 — owes you"** or **"8,000 — you owe"**.

Balances are always derived from the entries, never stored, so a sync merge that replays entries out of order cannot leave a stale figure behind. Statements carry a running-balance column ordered by an explicit sequence, so the number beside each line is always correct.

Day-end cash: `opening float + cash sales + cash received − cash paid out`. Sales on account are excluded, since no cash moved. A negative expected balance or any variance is explained in plain language rather than left as a bare number.

## Reports and profit

Profit is **admin only, enforced at the IPC boundary** — the channel refuses a salesperson outright rather than returning a report with the profit column stripped. Stock quantity is visible to everyone; stock value is not.

Cost always comes from `cost_snapshot` on the sale line, never the live product cost, so a purchase next month can't rewrite a margin you already reported.

Day-end cash accounts for cash expenses leaving the drawer:

```
opening float + cash sales + cash received − cash paid out − cash expenses = expected
```

Sales on account and bank-paid expenses are excluded, since no cash moved.

## Quotations and WhatsApp

Build a quotation, share it, convert it to a sale in one click. Conversion **honours the quoted price** even if the catalogue has moved on — the change is reported, not applied silently. An item that has left the catalogue blocks conversion; short stock and price changes only warn.

WhatsApp sharing generates the PDF, saves it to `Documents/ZZMarts/`, and opens a prefilled chat. **A wa.me link cannot attach a file** — WhatsApp has no such API — so you attach the saved PDF yourself. The app says so rather than pretending otherwise.

Phone numbers are normalised from the way staff actually write them: `0300-1234567` becomes `923001234567`, or WhatsApp simply opens an empty chat with no explanation.

## Branches are independent

Each laptop keeps its own database, stock, products and prices. **Nothing merges.** To see another branch's numbers, import their backup zip and view it read-only — a yellow bar names the branch, reports show their figures, and one click switches back. Their data is opened `readonly`, so it cannot be written to and cannot write to yours.

Products and prices are maintained separately at each branch; each imports its own Retalix stock export.

## Backups

Taken automatically once a day and **verified by opening them** — a corrupt backup is worse than none. The last 30 are kept locally, copied to Google Drive when configured, and can be saved anywhere for a USB stick or WhatsApp.

Restore takes a safety backup of the current state first, checks the archive before replacing anything, and requires typing `RESTORE`.

## Roadmap

1. ✅ Core, auth, theme shell
2. ✅ Inventory, import from the legacy `.xls`, reindex
3. ✅ Billing and printing — 80mm thermal, 48 columns
4. ✅ Purchases, ledgers, payments
5. ✅ Reports, dashboard, expenses
6. ✅ Discounts, quotations, WhatsApp
7. ✅ Branch independence and read-only viewing (replaced the sync engine)
8. Backup and restore
9. Security audit and vault completion

Target: a cash sale with a printed receipt in **under 10 seconds**, with the network cable unplugged.
