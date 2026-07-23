# When the install fails

Nearly every failed `npm install` on Windows is one of three things. The error text points at Visual Studio in all three cases, which is misleading in two of them.

## 1. Node.js is too new

```
prebuild-install warn install No prebuilt binaries found (target=24.18.0 ...)
```

**`better-sqlite3` publishes prebuilt binaries only up to Node 22.** On anything newer, npm falls back to compiling from source — which drags in Visual Studio, node-gyp and Python, and usually fails.

**Fix:** install **Node.js 20 LTS** from nodejs.org — the *LTS* button, not *Current*. Then:

```powershell
Remove-Item -Recurse -Force node_modules
Remove-Item package-lock.json
.\build-installer.ps1
```

On Node 20 the binary downloads and **nothing compiles**, so none of the toolchain matters.

`package.json` now declares `"engines": { "node": ">=20 <23" }` and both build scripts stop with this explanation rather than letting the install run for five minutes and fail.

## 2. node-gyp does not recognise Visual Studio 18

```
gyp sill find VS - unsupported version: 18
gyp sill find VS - invalid versionYear: undefined
gyp ERR! find VS could not find a version of Visual Studio 2017 or newer
```

Confusing, because the log immediately above it shows the install **was found**, with `VC.Tools.x86.x64` and the Win11 SDK present. The tools are fine; the bundled node-gyp (10.2.0) predates VS 18 and rejects it.

**Fix:** open **"Developer Command Prompt for VS"** from the Start menu and run the build from there. It sets `VCINSTALLDIR`, and node-gyp then uses Visual Studio directly instead of trying to detect a version it does not know. The log names this exact gap:

```
gyp verb find VS VCINSTALLDIR not set, not running in VS Command Prompt
```

Fixing 1 usually makes this irrelevant, since nothing compiles on Node 20.

## 3. The C++ tools really are missing

```
gyp ERR! find VS You need to install the latest version of Visual Studio
             including the "Desktop development with C++" workload.
```

with **no** `processing installation:` line above it.

**Fix:** install [Build Tools for Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **"Desktop development with C++"** ticked, open a *new* terminal, and try again.

## Telling them apart

Search the log for `processing installation:`.

- **Present** → Visual Studio is installed. Your problem is 1 or 2.
- **Absent** → your problem is 3.

## Not a failure

```
npm error 403 Forbidden - GET https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
```

That package comes from the vendor CDN deliberately; the npm copy is abandoned and carries a known flaw on exactly the file-reading path the stock importer uses. Check the connection and retry. **Do not** install `xlsx` from npm — see [[ADR-005 Electron Runtime]].

Related: [[Running it the first time]], [[Building the installer]]
