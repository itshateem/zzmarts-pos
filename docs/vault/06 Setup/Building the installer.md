# Building the installer

## One command

In **PowerShell** (the blue window, and the default on modern Windows):

```powershell
.\build-installer.ps1
```

In **Command Prompt** (the black window):

```
build-installer.bat
```

**PowerShell needs the leading `.\`.** It does not search the current folder for programs, unlike Command Prompt. Without it you get *"The term 'build-installer.bat' is not recognized"* — which looks like a missing file but is not.

If it says there is no `package.json`, you are in the wrong folder. Some unzip tools create a nested `zzmarts-pos\zzmarts-pos` — `cd zzmarts-pos` and try again.

### If PowerShell blocks the script

Windows may refuse to run an unsigned `.ps1`. Either use the `.bat`, or allow it for that one window:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\build-installer.ps1
```

`-Scope Process` applies only to that window and resets when it closes.

It verifies Node.js 20+, warns if the Visual Studio C++ build tools are missing, installs, runs `refcheck`, the security audit, the typecheck and the tests, then builds. `ZZ Marts POS Setup.exe` lands in `release\`.

If any check fails it stops and produces nothing — an installer that failed its own audit should not reach a shop floor.

## It must be built on Windows

`better-sqlite3` and `@node-rs/argon2` are native modules that compile against the **Windows** Electron ABI. They cannot be cross-built from Linux or macOS, and a build that skipped them would produce an installer that fails on launch rather than at build time — the worst possible place to find out.

## The icon

`assets/logo/mark.ico` is generated from the supplied brand file: the circular ZZ mark, cropped square on the near-black background, at seven sizes from 16px to 256px. `electron-builder.yml` already points at it.

`assets/logo/thermal-mono.png` is the dithered monochrome version for the 80mm receipt head.

## Rolling it out

1. Build once.
2. Copy the `.exe` to each branch laptop.
3. Install and start it.
4. **Set a different `ZZ_BRANCH_ID` on every laptop.** Two sharing a number produce clashing bill numbers and reports that cannot tell the branches apart.
5. Create the first admin on each.
6. Import that branch's stock export.
7. Test a sale with the network unplugged, print a receipt, take a backup and confirm it says **checked**.

## Signing

The installer is unsigned, so Windows SmartScreen will warn on first run — *More info → Run anyway*. Signing needs a code-signing certificate; for four known laptops it is not worth the cost.

Related: [[Running it the first time]], [[Adding a branch]]
