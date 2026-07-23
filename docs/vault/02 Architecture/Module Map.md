# Module Map

Electron ([[ADR-005 Electron Runtime]]). The **main process** owns data, roles and devices; the **renderer** owns presentation only. Every module is a folder on both sides. No file over ~300 lines.

```
zzmarts-pos/
├── README.md  .gitignore  .env.example  package.json  tsconfig.json
├── .github/workflows/ci.yml          # lint, typecheck, vitest, electron-builder
├── assets/logo/{mark.ico, full-dark.svg, full-light.svg, mono-thermal.png}
├── electron/                # MAIN PROCESS — trusted
│   ├── main.ts  preload.ts  ipc/registry.ts
│   ├── migrations/          # 001_core.sql ... forward-only
│   ├── core/                # db (better-sqlite3), migrate, ulid, config, events
│   ├── auth/                # argon2id, sessions, role guards, audit
│   ├── sales/  inventory/  purchases/  ledgers/  payments/
│   ├── discounts/  quotations/  expenses/  reports/
│   ├── printing/            # escpos.ts (80mm), invoiceA4.ts, spoolerWin.ts
│   ├── importexport/        # SheetJS reader, mapping, validate, reindex, exceljs writer
│   ├── sync/                # transport, outbox, batch, merge, snapshot, status
│   ├── backup/              # archiver zip, restore, prune
│   └── settings/
└── src/                     # RENDERER — untrusted, presentation only
    ├── main.tsx  App.tsx
    ├── ui/                  # tokens.css, primitives, layout, ThemeProvider
    ├── core/                # invoke wrappers, typed commands, query client
    ├── auth/  sales/  inventory/  purchases/  ledgers/  payments/
    ├── discounts/  quotations/  expenses/  reports/  dashboard/
    ├── whatsapp/  importexport/  sync/  backup/  settings/
    └── tests/
```

## The boundary

Every IPC handler takes a session and applies a role guard before touching data. `cost` and profit figures are stripped in the main process for a Salesperson — see [[Database Schema]]. The renderer cannot leak what it was never sent, and is treated as untrusted input: every IPC payload is validated. `contextIsolation` on, `nodeIntegration` off, `sandbox` on.

## Notable module decisions

**printing** — 80mm confirmed, 48 columns at Font A (72mm printable, 576 dots). Raw ESC/POS bytes to the Windows spooler, not HTML. Receipts render from **editable text templates** carried forward from Retalix — see [[Receipt Template Format]]. Logo is a pre-dithered monochrome raster sent as `GS v 0`. A4 invoices and quotations render as HTML → `webContents.printToPDF()` with the full-colour logo, which doubles as the WhatsApp artifact.

**whatsapp** — generates the PDF, saves it, then opens `wa.me/<number>` with a prefilled message. The PDF cannot be attached programmatically through a `wa.me` link; the user attaches the saved file. Set that expectation in [[00 Home]] user docs rather than promising automatic attachment.

**importexport** — SheetJS reads the legacy BIFF8 `.xls` directly, **installed from the vendor CDN, never from npm** ([[ADR-005 Electron Runtime]]). Wizard: preview → column mapping → validation report → confirm → import, with reusable mapping profiles. See [[Import Mapping Profile]].

**sync** — see [[Sync Design]]. Everything behind a `SyncTransport` interface so it tests against a temp directory without Drive.

## Per-module requirements

Each of the modules above gets, in the same commit: its own folder, its tests, and a note in `03 Modules/` recording purpose, public API, files and tests.

Related: [[ADR-005 Electron Runtime]], [[Database Schema]]
