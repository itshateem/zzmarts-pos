# Running it the first time

## What the machine needs

| | |
|---|---|
| **Node.js 20 or newer** | nodejs.org — the LTS installer |
| **Visual Studio Build Tools** | With the **"Desktop development with C++"** workload ticked |
| **Internet, once** | `npm install` fetches packages, including SheetJS from its own CDN |

The C++ build tools are not optional. `better-sqlite3` and the argon2 binding are native modules that compile during install. Nearly every failed first install is this.

## Steps

```bash
unzip zzmarts-pos.zip
cd zzmarts-pos

npm install          # 3-8 minutes; compiles native modules

copy .env.example .env
notepad .env         # set ZZ_BRANCH_ID for THIS laptop

npm run dev
```

The window opens and asks you to create the first admin. There is no default password.

## Set the branch number before the first sale

`ZZ_BRANCH_ID` must be different on every laptop — 1, 2, 3, 4. Two laptops sharing a number produce clashing bill numbers and reports that cannot tell them apart.

## When it goes wrong

**`npm install` fails on `better-sqlite3`, mentions `node-gyp`, `MSBuild` or `Visual Studio`**
The C++ build tools are missing. Install them, reopen the terminal, then `npm install` again.

**`npm install` fails on `xlsx`**
It comes from `cdn.sheetjs.com`, not npm — deliberately, because the npm copy is abandoned and carries a known vulnerability on the file-reading path. Check the connection and retry. Do **not** "fix" it with `npm install xlsx`; see [[ADR-005 Electron Runtime]].

**A blank window, or "Cannot find module"**
Stop, delete `dist-electron`, and run `npm run dev` again.

**"ZZ_DATA_DIR is inside ZZ_SYNC_FOLDER"**
Refusing to start on purpose. Google Drive corrupts an open database — only the zip backups belong in the Drive folder.

**Electron version changed**
`npm run rebuild`.

## Checking it works

1. Sign in and open **Import stock**; bring in a Retalix export.
2. Take a test sale with the network cable **unplugged**. Everything must work.
3. Print a receipt; check nothing is cut off at the right edge.
4. **Settings → Back up now**; it must say **checked**.

## Building the installer

```bash
npm run build        # produces release/ZZ Marts POS Setup.exe
```

Add `assets/logo/mark.ico` first (256×256, converted from the square ZZ mark) and uncomment the `icon:` line in `electron-builder.yml`, or Windows shows the default Electron icon.

Related: [[Installing on a new laptop]], [[Printer setup]]
