@echo off
REM ============================================================
REM  ZZ Marts POS - build the Windows installer
REM
REM  Run this on the Windows laptop. It checks what is needed,
REM  installs, builds, and leaves the installer in release\.
REM ============================================================
setlocal

echo.
echo   ZZ Marts POS - installer build
echo   ==============================
echo.

REM ---- 1. Node -------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo   [X] Node.js is not installed.
  echo       Get the LTS installer from https://nodejs.org
  goto :fail
)
for /f "tokens=1 delims=v." %%a in ('node -v') do set NODEMAJOR=%%a
for /f "tokens=2 delims=v." %%a in ('node -v') do set NODEMAJOR=%%a
if %NODEMAJOR% LSS 20 (
  echo   [X] Node.js 20 or newer is required. Found:
  node -v
  goto :fail
)
if %NODEMAJOR% GTR 22 (
  echo.
  echo   [X] Node.js is too new. Found:
  node -v
  echo.
  echo       better-sqlite3 publishes prebuilt binaries only up to Node 22.
  echo       On a newer Node it compiles from source, needs Visual Studio,
  echo       and usually fails.
  echo.
  echo       Install Node.js 20 LTS from https://nodejs.org - the LTS
  echo       button, not Current. Then delete node_modules and
  echo       package-lock.json and run this again.
  goto :fail
)
echo   [ok] Node.js
node -v

REM ---- 2. C++ build tools -------------------------------------
REM  better-sqlite3 and argon2 are native modules and must compile.
REM  This is the single most common reason a first build fails.
if not exist "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" (
  echo.
  echo   [!] Visual Studio Build Tools were not found.
  echo       better-sqlite3 cannot compile without them.
  echo.
  echo       Install "Build Tools for Visual Studio" and tick
  echo       "Desktop development with C++":
  echo       https://visualstudio.microsoft.com/visual-cpp-build-tools/
  echo.
  echo       Continuing anyway - stop now if the install fails.
  echo.
  pause
) else (
  echo   [ok] Visual Studio Build Tools
)

REM ---- 2b. Symlink privilege -----------------------------------
REM electron-builder needs to extract macOS symlinks from its winCodeSign
REM archive. Without Developer Mode or admin rights that fails at the very
REM last step, after packaging the entire app.
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" /v AllowDevelopmentWithoutDevLicense 2>nul | find "0x1" >nul
if errorlevel 1 (
  net session >nul 2>&1
  if errorlevel 1 (
    echo.
    echo   [!] Developer Mode is off and this is not an admin prompt.
    echo       electron-builder will fail at the final step with
    echo       "Cannot create symbolic link".
    echo.
    echo       Fix: Settings ^> Privacy ^& security ^> For developers
    echo            ^> Developer Mode ON, then reopen this window.
    echo.
    echo       Or after it fails, run:  npm run build:noicon
    echo.
    pause
  ) else (
    echo   [ok] Running as administrator
  )
) else (
  echo   [ok] Developer Mode is on
)

REM ---- 3. Install ----------------------------------------------
echo.
echo   Installing dependencies. This takes 3-8 minutes and
echo   compiles native modules. Needs an internet connection.
echo.
call npm install
if errorlevel 1 (
  echo.
  echo   [X] npm install failed.
  echo.
  echo       If the error mentions node-gyp or MSBuild, the C++
  echo       build tools are missing - see step 2 above.
  echo.
  echo       If it mentions cdn.sheetjs.com, that package comes
  echo       from the vendor CDN on purpose. Check the connection
  echo       and run this again. Do NOT install xlsx from npm -
  echo       that version has a known vulnerability on the exact
  echo       file-reading path the stock importer uses.
  goto :fail
)

REM ---- 4. Checks before building -------------------------------
echo.
echo   Running checks...
for %%S in (refcheck audit typecheck test) do (
  call npm run %%S > build-%%S.log 2>&1
  type build-%%S.log
  if errorlevel 1 (
    echo.
    echo   [X] 'npm run %%S' failed. Nothing was built.
    echo       Full output saved to build-%%S.log
    goto :fail
  )
  del build-%%S.log 2>nul
)

REM ---- 5. Build ------------------------------------------------
echo.
echo   Building the installer...
call npm run build
if errorlevel 1 goto :fail

echo.
echo   ==============================================
echo   Done. The installer is in:  release\
echo.
dir /b release\*.exe 2>nul
echo.
echo   Copy that .exe to each branch laptop and run it.
echo   Remember to set a different ZZ_BRANCH_ID on each one.
echo   ==============================================
echo.
goto :end

:fail
echo.
echo   Build stopped. Nothing was produced.
echo.
exit /b 1

:end
endlocal
