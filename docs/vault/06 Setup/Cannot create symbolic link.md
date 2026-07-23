# "Cannot create symbolic link"

The last thing that stands between a finished build and an installer.

```
⨯ cannot execute  cause=exit status 2
  ERROR: Cannot create symbolic link : A required privilege is not held by
  the client. : ...\winCodeSign\...\darwin\10.12\lib\libcrypto.dylib
```

## What is actually happening

electron-builder downloads a helper package called **winCodeSign** to run `rcedit`, the tool that stamps the icon and version information onto the `.exe`.

That archive contains **macOS symlinks** — `libcrypto.dylib`, `libssl.dylib` — which a Windows build has no use for whatsoever. Creating a symlink on Windows requires `SeCreateSymbolicLinkPrivilege`, which ordinary accounts do not hold, so 7-Zip fails and takes the build with it.

Everything before this point succeeded. `release\win-unpacked\ZZ Marts POS.exe` already exists; only the icon stamping failed.

## Three fixes, best first

### 1. Turn on Developer Mode — recommended

**Settings → Privacy & security → For developers → Developer Mode: On**

That grants the symlink privilege to your normal account. **Reopen the terminal**, then build again. One toggle, permanent, and the app keeps its icon.

### 2. Build from an Administrator PowerShell

Right-click PowerShell → *Run as administrator*. Administrators hold the privilege already. Works, but running builds as admin is a habit worth not forming.

### 3. Build without the custom icon

```powershell
npm run build:noicon
```

Passes `-c.win.signAndEditExecutable=false`, so electron-builder skips `rcedit` entirely and never downloads winCodeSign. The installer builds and works — Windows just shows the default Electron icon instead of the ZZ mark.

Fine if you need an installer today. Options 1 and 2 give the finished article.

## Both build scripts now check this first

`build-installer.ps1` and `build-installer.bat` read the Developer Mode registry key and check for admin rights **before** installing anything, so you find out in the first ten seconds rather than after downloading 115 MB of Electron and packaging the whole application.

Related: [[Building the installer]], [[When the install fails]]
