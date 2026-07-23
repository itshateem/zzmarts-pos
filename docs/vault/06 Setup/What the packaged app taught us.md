# What the packaged app taught us

Four bugs that only appeared once the installer was built and run. None was visible in development, in the tests, or in the type checker.

## 1. `Cannot find module '@aws-sdk/client-s3'`

The app died the instant it launched.

`unzipper` requires the AWS SDK inside `Open.s3_v3()`, for reading a zip straight out of an S3 bucket — a function this application never calls. Rollup's CommonJS plugin hoisted that require to the top of the bundle anyway, so it ran at startup.

**Fix:** alias it to `electron/stubs/aws-sdk-client-s3.ts`, a few empty classes that throw a clear message if anyone ever does call the S3 helpers. Costs nothing; avoids ~20 MB of SDK.

## 2. `Cannot find module 'archiver-utils'`

The obvious response to (1) is to stop bundling third-party code and let Node resolve it from `node_modules`. That produced a worse failure.

**electron-builder itself depends on `archiver@5.3.2`; this app uses `archiver@7.0.1`.** npm hoists our `archiver-utils@5` to the top of `node_modules`, and electron-builder's packer then re-files it under `archiver/node_modules/` inside the asar — where `zip-stream`, still at the top level, cannot resolve it.

**Fix:** bundle everything that is plain JavaScript and keep only the **native addons** external. No third-party resolution happens at runtime, so a version collision with the build tool cannot reach the packaged app. See `vite.config.ts`, which records both dead ends.

## 3. The first backup of a new laptop reported FAILED CHECK

`verifySnapshot` refused any database with no user accounts. A brand-new install has none — the first admin has not been created yet — so the very first automatic backup declared itself corrupt.

Harmless in itself, corrosive in effect: it teaches the shop to ignore the word *verified* on every backup after it.

**Fix:** the **schema** is what must be intact. An empty database with 9 migrations applied is a valid new install and says so: *"0 users, 0 products, 0 sales — a new install, nothing recorded yet"*. Sales existing with no user accounts is still a failure, because that genuinely cannot happen.

## 4. Backups silently omitted the receipt templates

Two faults at once.

`installTemplates` wrote to `app.getPath('userData')`, while `createBackup` read from `config.dataDir`. Identical **only** while `ZZ_DATA_DIR` is unset — which is exactly the configuration that gets tested. Set it, as `.env.example` invites, and every backup quietly lost the receipt layouts.

And template installation ran **after** `startBackupSchedule`, so the first backup on a new laptop could not have contained them regardless.

**Fix:** templates install to `config.dataDir`, before the backup schedule starts. Verified by opening the zip:

```
templates/Sale.txt            1257 bytes
templates/SaleReturn.txt       675 bytes
zzmarts.db                  499712 bytes
```

## Bonus: `install-app-deps` lies

While chasing the above, `npm run ensure:electron` reported success while changing nothing. `electron-builder install-app-deps` sees a compiled binary already present and reports *finished* without replacing it — so after `npm test` swapped in the Node build, the packaged app shipped a binary it could not load.

**Fix:** `ensure-native.cjs` now forces `electron-rebuild -f` and then **verifies the outcome** by the only reliable signal available — a correct Electron build must *not* be loadable by plain Node. Trusting the tool's own report is what let this through.

## Verified end to end

The packaged application, launched under a virtual display:

```
Branch 2 — Karachi
Applied migrations: 001_core ... 009_backups
[backup] daily ZZMarts-backup-branch2-2026-07-22.zip (verified)

49 tables, 11 triggers, 8 expense categories
backup verified=1, and it contains both receipt templates
```

Related: [[The two native ABIs]], [[Cannot create symbolic link]], [[Backup and Restore]]
