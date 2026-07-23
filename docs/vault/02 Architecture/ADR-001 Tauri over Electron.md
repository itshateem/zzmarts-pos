# ADR-001 — Tauri over Electron

**Status:** ⛔ **SUPERSEDED by [[ADR-005 Electron Runtime]]** · **Date:** 2026-07-22

> Tauri was selected on RAM grounds, then reversed in favour of Electron + better-sqlite3. This note is retained as a record of the reasoning; **it is not the current architecture.** The RAM concern it raises is still valid and is carried forward as mitigations in ADR-005.

## Context

The spec defaulted to Electron, with Tauri as the fallback for low-spec machines. The branch laptops are older, ~4GB RAM. Four of them run the POS all day alongside a browser and WhatsApp.

## Decision

Use **Tauri v2** with a **Rust** backend and a React + TypeScript frontend.

## Consequences

This is not a drop-in swap. The backend language changes, so every Node library assumed by the original spec needs a Rust equivalent.

| Concern | Electron plan | Tauri plan |
|---|---|---|
| Installer size | ~150 MB | ~10 MB (uses the WebView2 runtime already on Win 10/11) |
| Idle RAM | ~250–400 MB | ~80–150 MB |
| SQLite | better-sqlite3 | `rusqlite` (bundled SQLite) behind an r2d2 pool |
| Password hashing | bcrypt (JS) | `argon2` crate — argon2id |
| Reading the legacy `.xls` | SheetJS | `calamine` — reads BIFF8 `.xls` natively |
| Writing Excel | exceljs | `rust_xlsxwriter` |
| PDF (A4 invoice, WhatsApp) | pdfkit / print-to-PDF | `printpdf` |
| Thermal receipt | HTML → `webContents.print()` | **Raw ESC/POS bytes to the printer** |
| ZIP backup | archiver | `zip` crate |

### Wins beyond RAM

- **`calamine` reads the actual `.xls` file** the shop exports from Retalix, natively and fast. See [[Legacy Data Findings]].
- **Raw ESC/POS beats HTML printing** for the 10-second acceptance criterion. Rendering an HTML receipt through a print dialog costs 2–5 seconds; writing ESC/POS bytes straight to the spooler is effectively instant. This was going to be the right call on Electron too — Tauri just forces the good decision.
- Role enforcement lives in Rust command handlers. A Salesperson session physically cannot receive a `cost` field over the IPC boundary, rather than relying on the frontend to hide it.

### Costs, accepted

- Build machine needs the **Rust toolchain** plus the MSVC build tools. Branch laptops need only the WebView2 runtime.
- Smaller ecosystem, fewer copy-paste answers, slower for a developer who only knows JS.
- WebView2 version differences across the four laptops can cause subtle CSS differences. Pin a tested WebView2 Evergreen version and verify on one branch laptop before rolling out.

## Alternatives rejected

- **Electron** — rejected on RAM against 4GB machines running other software.
- **Tauri with a Node sidecar** — reintroduces the memory cost it was chosen to avoid.

Related: [[ADR-003 SQLite Placement and Log Rotation]], [[Module Map]]
