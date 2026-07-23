# Restoring a backup

Restore replaces **everything** on this laptop. Read this before using it.

## Before you start

A backup of the current state is taken automatically first. If the restore turns out to be a mistake, that safety backup brings you straight back — it is kept forever and is never pruned.

## Steps

1. **Settings → Restore from a backup**
2. Choose the zip. It is opened and checked **before anything is replaced**. A damaged file is refused with the live data untouched.
3. Read what it says the backup contains — how many products and sales, and the date of the last sale in it.
4. **Anything recorded since that date will be gone.**
5. Type `RESTORE` to confirm. A button alone is not enough for this.
6. The app restarts.

## Undoing a restore

Restore again, choosing the file named `...-pre-restore.zip` taken just before. Everything from before the restore comes back.

## What a backup contains

The database and the receipt templates. Not the app itself — reinstall that normally, then restore.

## Reading the backup list

Each backup shows **checked** or **FAILED CHECK**. Checked means the archive was opened, its integrity verified, and its contents counted.

**Never rely on one marked FAILED CHECK.** Take a fresh backup and find out why — usually a full disk. A backup nobody has opened is a hope, not a backup.

Related: [[Users and roles]], [[Viewing another branch]]
