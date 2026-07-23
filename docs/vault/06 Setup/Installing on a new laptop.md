# Installing on a new laptop

## What the laptop needs

- Windows 10 or 11
- The WebView2 runtime — already present on current Windows; the installer adds it if missing
- Roughly 500 MB free, plus room for backups

## Install

1. Run `ZZ Marts POS Setup.exe`.
2. Start it. On first run it asks you to **create the first admin**. There is no default password — write the one you choose somewhere safe, because nobody can recover it.

## Settings that matter on day one

Edit `.env` beside the application, or use Settings:

| Setting | Notes |
|---|---|
| `ZZ_BRANCH_ID` | **Must be unique across laptops.** Clashes produce duplicate bill numbers. |
| `ZZ_BRANCH_NAME` | Appears on receipts and reports |
| `ZZ_PRINTER_NAME` | The Windows share name of the thermal printer — see [[Printer setup]] |
| `ZZ_SYNC_FOLDER` | The Google Drive folder, if backups are shared that way. Leave blank for standalone. |
| `ZZ_RECEIPT_COLS` | `48` for 80mm. Leave alone unless the printer is 58mm. |

**The database must never live inside the Google Drive folder.** The app refuses to start if it detects this — Drive corrupts an open database. Only the zip backups belong there.

## Checks before it trades

- Sign in and complete a test sale with the network cable unplugged. It must work.
- Print a receipt and check nothing is cut off at the right edge.
- **Settings → Back up now**, and confirm it says **checked**.

## For developers

```bash
npm install        # builds native modules
npm run dev
npm test           # vitest
npm run audit      # security audit
npm run refcheck   # undefined-reference scan
```

If `npm install` fails on `better-sqlite3`, the Visual Studio C++ build tools are missing. Install them and run `npm run rebuild`. This is the most common first-day problem.

Related: [[Printer setup]], [[Google Drive Folder Setup]], [[Adding a branch]]
