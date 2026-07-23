# ============================================================
#  ZZ Marts POS - build the Windows installer (PowerShell)
#
#  Run with:   .\build-installer.ps1
#  PowerShell requires the .\ prefix; it will not run scripts
#  from the current folder without it.
# ============================================================

$ErrorActionPreference = 'Stop'

function Say($msg, $colour = 'White') { Write-Host "  $msg" -ForegroundColor $colour }
function Die($msg) { Say $msg 'Red'; Write-Host ''; exit 1 }

Write-Host ''
Say 'ZZ Marts POS - installer build' 'Cyan'
Say '==============================' 'Cyan'
Write-Host ''

# ---- 0. Are we in the right folder? ------------------------
if (-not (Test-Path 'package.json')) {
    Die "No package.json here. You are in: $PWD`n      Move into the folder that contains package.json and try again."
}

# ---- 1. Node ------------------------------------------------
try { $nodeVersion = (node -v) } catch { Die 'Node.js is not installed. Get the LTS build from https://nodejs.org' }
$major = [int](($nodeVersion -replace '^v', '') -split '\.')[0]
if ($major -lt 20) { Die "Node.js 20 or newer is required. Found $nodeVersion" }
if ($major -gt 22) {
    Write-Host ''
    Say "Node.js $nodeVersion is too new." 'Red'
    Say '' 
    Say 'better-sqlite3 publishes prebuilt binaries only up to Node 22. On a'
    Say 'newer Node it falls back to compiling from source, which then needs'
    Say 'Visual Studio and frequently fails.'
    Say ''
    Say 'Install Node.js 20 LTS from https://nodejs.org (the LTS button, not' 'Yellow'
    Say 'Current), then delete node_modules and package-lock.json and re-run.' 'Yellow'
    Die 'Stopping before wasting your time on a build that will fail.'
}
Say "[ok] Node.js $nodeVersion" 'Green'

# ---- 2. C++ build tools -------------------------------------
# better-sqlite3 and argon2 are native modules and must compile.
# This is by far the most common reason a first build fails.
# On Node 20 nothing compiles, so this is only a fallback check.
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (Test-Path $vswhere) {
    Say '[ok] Visual Studio Build Tools' 'Green'
    if (-not $env:VCINSTALLDIR) {
        Say '     Note: not running in a Developer Command Prompt.' 'DarkGray'
        Say '     If a native module fails to build, reopen this in' 'DarkGray'
        Say '     "Developer Command Prompt for VS" and try again -' 'DarkGray'
        Say '     that sets VCINSTALLDIR and bypasses node-gyp version' 'DarkGray'
        Say '     detection, which does not recognise Visual Studio 18.' 'DarkGray'
    }
} else {
    Write-Host ''
    Say 'Visual Studio Build Tools were not found.' 'Yellow'
    Say 'better-sqlite3 cannot compile without them.' 'Yellow'
    Say 'Install "Build Tools for Visual Studio" with the' 'Yellow'
    Say '"Desktop development with C++" workload:' 'Yellow'
    Say 'https://visualstudio.microsoft.com/visual-cpp-build-tools/' 'Yellow'
    Write-Host ''
    if ((Read-Host '  Continue anyway? (y/N)') -ne 'y') { exit 1 }
}

# ---- 2b. Symlink privilege ----------------------------------
# electron-builder's winCodeSign archive contains macOS symlinks it does not
# need on Windows. Extracting a symlink requires a privilege normal accounts
# lack, so the build dies at the very last step - after downloading 115 MB of
# Electron and packaging the whole app. Worth checking before all that.
$devMode = $false
try {
    $key = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock' -ErrorAction Stop
    $devMode = ($key.AllowDevelopmentWithoutDevLicense -eq 1)
} catch { $devMode = $false }

$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

if ($devMode -or $isAdmin) {
    Say '[ok] Can create symbolic links' 'Green'
} else {
    Write-Host ''
    Say 'Windows Developer Mode is off and this is not an admin shell.' 'Yellow'
    Say 'electron-builder will fail at the final step with:' 'Yellow'
    Say '  "Cannot create symbolic link : A required privilege is not held"' 'DarkGray'
    Write-Host ''
    Say 'Fix it one of these ways:' 'Yellow'
    Say '  1. Settings > Privacy ^& security > For developers > Developer Mode ON'
    Say '     (then reopen this terminal)  <- recommended, keeps the app icon'
    Say '  2. Run this script in an Administrator PowerShell'
    Say '  3. Continue, and if it fails use:  npm run build:noicon'
    Say '     (builds fine, but Windows shows the default Electron icon)'
    Write-Host ''
    if ((Read-Host '  Continue anyway? (y/N)') -ne 'y') { exit 1 }
}

# ---- 3. Install ---------------------------------------------
Write-Host ''
Say 'Installing dependencies (3-8 minutes, needs internet)...'
npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Say 'npm install failed.' 'Red'
    Say 'If the error mentions node-gyp or MSBuild, the C++ build tools are missing.' 'Yellow'
    Say 'If it mentions cdn.sheetjs.com, that package comes from the vendor CDN on' 'Yellow'
    Say 'purpose. Check the connection and run this again. Do NOT install xlsx from' 'Yellow'
    Say 'npm - that version has a known flaw on the exact path the importer uses.' 'Yellow'
    exit 1
}

# ---- 4. Checks ----------------------------------------------
Write-Host ''
Say 'Running checks...'
foreach ($step in @('refcheck', 'audit', 'typecheck', 'test')) {
    $log = "build-$step.log"

    # Redirect through cmd rather than a PowerShell pipeline.
    #
    # `npm run x 2>&1 | Tee-Object` looks equivalent and is not: with
    # $ErrorActionPreference = 'Stop', PowerShell treats a native command's
    # stderr as a terminating error. vitest writes its progress to stderr, so
    # the step died producing no output whatsoever — the logging swallowed the
    # very thing it existed to capture. cmd redirection has no such opinion,
    # and $LASTEXITCODE stays the exit code of npm.
    cmd /c "npm run $step > `"$log`" 2>&1"
    $code = $LASTEXITCODE

    if (Test-Path $log) { Get-Content $log | ForEach-Object { Write-Host $_ } }

    if ($code -ne 0) {
        Write-Host ''
        Say "'npm run $step' failed. Nothing was built." 'Red'
        Say "Full output saved to: $log" 'Yellow'
        Write-Host ''
        $errors = Get-Content $log -ErrorAction SilentlyContinue |
                  Select-String -Pattern 'error|FAIL|✕|×|Expected|Received'
        if ($errors) {
            Say 'The relevant lines:' 'Yellow'
            $errors | Select-Object -First 12 | ForEach-Object { Say "  $_" 'DarkGray' }
        } else {
            Say "No obvious error lines. Send $log and I can read it." 'Yellow'
        }
        exit 1
    }
    Remove-Item $log -ErrorAction SilentlyContinue
}

# ---- 5. Build -----------------------------------------------
Write-Host ''
Say 'Building the installer...'
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Say 'The build failed.' 'Red'
    Say ''
    Say 'If the error mentions "Cannot create symbolic link", turn on' 'Yellow'
    Say 'Developer Mode (Settings > Privacy ^& security > For developers),' 'Yellow'
    Say 'reopen the terminal and run this again.' 'Yellow'
    Say ''
    Say 'Or build without the custom icon, which avoids the problem entirely:' 'Yellow'
    Say '  npm run build:noicon' 'White'
    exit 1
}

Write-Host ''
Say '==============================================' 'Green'
Say 'Done. The installer is in release\' 'Green'
Get-ChildItem release\*.exe -ErrorAction SilentlyContinue | ForEach-Object { Say "   $($_.Name)" 'Green' }
Write-Host ''
Say 'Copy it to each branch laptop and run it.'
Say 'Set a DIFFERENT ZZ_BRANCH_ID in .env on every laptop.' 'Yellow'
Say '==============================================' 'Green'
Write-Host ''
