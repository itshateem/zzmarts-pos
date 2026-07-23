# Backup and Restore

Phase 8. `electron/backup/`.

With branches independent ([[ADR-006 Independent Branches]]), backups are now the **transport** as well as the safety net. Their integrity check is load-bearing, not merely prudent.

## Never copy the live database file

An open SQLite database has a live WAL. A plain file copy captures a torn state that may not open at all — and you find out months later, on the day you need it.

`VACUUM INTO` writes a consistent, compacted snapshot from inside the engine while the till keeps trading. That snapshot is what gets zipped.

## Verify, or it is not a backup

A corrupt backup is worse than none, because it buys false confidence. Every archive is re-opened before being recorded:

1. SQLite's own `integrity_check`
2. Row counts for users, products and sales — a structurally valid but **empty** database passes `integrity_check` and is still useless

The result is stored on `backup_runs.verified`, and the Settings screen says **FAILED CHECK** in red rather than quietly listing it alongside the good ones.

## Backups travel two ways, deliberately

- **Automatically** into `ZZMartsPOS/backups/` on the Drive folder, when one is configured
- **Manually** via *Save a copy* — a save dialog, for a USB stick or WhatsApp

A branch with no internet for a week still has a way to hand its numbers over. The zip may go to Drive; the live database still never may ([[ADR-003 SQLite Placement and Log Rotation]]).

## Restore has three protections

**1. A safety backup of the current state is taken first, always.** Without it the recovery tool becomes the thing that destroys the data. Pre-restore backups are exempt from pruning — they are the only record of what was there before somebody restored over it.

**2. The archive is extracted and checked before anything is replaced.** A corrupt zip fails while the live database is still untouched. Verified: feeding it a text file renamed `.zip` refuses the restore and leaves all 12 bills in place.

**3. The swap happens with the database closed, then the app restarts.** Replacing a file under a live connection corrupts both. The outgoing `-wal` and `-shm` are deleted first, or SQLite would try to replay them against the incoming file.

Confirmation is **typing the word RESTORE**. A dialog people click through by reflex is not a safeguard on an operation this destructive.

## Verified round trip

```
Monday        7 bills  -> backup verified (1 users, 1 products, 7 sales)
Tuesday      12 bills  -> database damaged
corrupt zip            -> refused; live database still at 12 bills
safety backup          -> 12 bills captured
restore                ->  7 bills, Monday recovered
undo from safety       -> 12 bills, Tuesday recovered
```

The undo step matters as much as the restore. A restore that cannot be reversed is a second way to lose the data.

## Retention

Last 30 local backups, pruned by modification time. Drive copies are left alone — Drive has its own versioning and the local disk is the constrained one.

Related: [[ADR-006 Independent Branches]], [[Database Schema]]
