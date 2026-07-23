# ADR-005 — Electron Runtime

**Status:** ✅ Accepted · **Date:** 2026-07-22 · **Supersedes:** [[ADR-001 Tauri over Electron]]

## Decision

**Electron + React + TypeScript + better-sqlite3.** Main process is Node. Confirmed explicitly by the user after the Tauri option was raised.

## The concern this reverses, and how it is handled

Tauri was originally selected because the branch laptops are ~4GB. Electron's baseline is roughly 250–400 MB against Tauri's 80–150 MB. That gap is real and does not disappear because the decision changed — it has to be engineered around.

Mitigations, all mandatory on 4GB machines:

- **One `BrowserWindow`.** Every extra window is another renderer process at ~80 MB. Modals and the receipt preview stay in-window.
- **`app.disableHardwareAcceleration()`** — test this early. On the older Intel GPUs likely in these laptops it usually *lowers* memory and fixes rendering glitches, contrary to intuition.
- **Cap the renderer heap:** `--max-old-space-size=512`.
- **Virtualise every long grid** (`@tanstack/react-virtual`). 741 products is nothing; two years of sales history is not.
- **Never hold result sets in renderer state.** Query, render a page, discard. All data lives in SQLite in the main process.
- **Measure on a real branch laptop at the end of Phase 3**, not at the end of the build. If billing exceeds ~500 MB resident with the app warm, stop and fix before Phase 4.

## Library map

| Concern | Package | Note |
|---|---|---|
| SQLite | `better-sqlite3` | Synchronous, main process only. Needs `@electron/rebuild` against the Electron ABI — the classic first-day build failure. Pin the Electron version. |
| Password hashing | `@node-rs/argon2` | argon2id. Ships prebuilt binaries, avoiding a second native rebuild. Plain `argon2` works but adds rebuild pain. |
| Read legacy `.xls` | **SheetJS from `cdn.sheetjs.com`** | ⚠️ **Do not `npm install xlsx`** — see below. |
| Write `.xlsx` | `exceljs` | Write path only. Cannot read BIFF8 `.xls`, so it cannot replace SheetJS. |
| A4 PDF | `webContents.printToPDF()` | Render the invoice as HTML, print to PDF. A genuine Electron advantage over the Tauri plan — same template serves screen, print and WhatsApp. |
| Thermal receipt | hand-rolled ESC/POS buffers | Unchanged from the Tauri plan. Raw bytes to the spooler, not HTML. See [[Module Map]]. |
| ZIP backup | `archiver` | Streaming, keeps memory flat on large backups. |

## ⚠️ SheetJS must not come from npm

The `xlsx` package on the public npm registry is abandoned at **0.18.5** and carries **CVE-2023-30533**, a prototype-pollution flaw triggered *when reading specially crafted spreadsheet files*. The fix landed in 0.19.3 and was never published to npm; a later issue (CVE-2024-22363) was fixed in 0.20.2. Both are available only from the vendor CDN.

The import wizard reads arbitrary `.xls` files supplied by shop staff. That is exactly the affected code path, so this is not a theoretical audit finding.

```jsonc
// package.json
"dependencies": {
  "xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"
}
```

Pin the exact version. `npm audit` will keep reporting the CVE against the package *name* regardless of the installed version — document that here so nobody "fixes" it later by reinstalling from npm and silently reintroducing the vulnerability. The community fork `@e965/xlsx` is a fallback if CDN access is blocked.

Flag this for the Phase 9 security audit.

## Electron-specific security posture

Electron adds attack surface Tauri would not have. The Phase 9 audit must confirm:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- A strict CSP; the app never loads remote content
- **Every IPC handler validates its payload and re-checks the session role.** The renderer is untrusted.
- App packaged as asar with integrity checking
- No auto-updater — the app is offline by design

## Role enforcement moves to IPC

`cost`, `cost_snapshot` and profit figures are stripped **in the main-process IPC handler** before the response crosses to the renderer, exactly as they would have been stripped in a Rust command. A Salesperson session never receives those bytes. See [[Database Schema]].

Related: [[Module Map]], [[ADR-004 Two-Tier Pricing]]
