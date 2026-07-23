# ADR-003 — SQLite Placement and Log Rotation

**Status:** Accepted · **Date:** 2026-07-22

## Context

The system keeps a local SQLite database per laptop and shares append-only JSONL logs through a Drive-synced folder. Two failure modes need designing out before any code is written.

## Decision 1 — The database never lives in the synced folder

```
%APPDATA%\ZZMartsPOS\
  ├── zzmarts.db            ← SQLite. NEVER inside Drive.
  ├── zzmarts.db-wal
  └── backups/              ← last 30 daily zips, local

%USERPROFILE%\ZZMartsPOS\   ← the Drive-mirrored folder
  ├── sync/branch-{1..4}/   ← immutable JSONL batches
  └── backups/              ← daily zip copies
```

Google Drive Desktop syncs files it believes are idle. An open SQLite database with a live WAL is not idle. Drive will either produce a conflict copy of a half-written database or corrupt the WAL. This is the single most likely way to lose the shop's data, and it is entirely avoidable.

The **zip backup** may go to Drive — a closed, immutable artifact is exactly what Drive handles well.

Enable WAL mode (`PRAGMA journal_mode=WAL`) plus `synchronous=NORMAL`, and set `busy_timeout` to 5000ms.

## Decision 2 — Snapshots with log compaction

Naïve replay of every branch's entire history at startup gets slower every month. At roughly 200 sales/day/branch, four branches produce ~290,000 sale records a year, before purchase, ledger and expense logs.

**Monthly snapshots:**

- On the 1st of each month, Branch 1 (designated snapshot owner) writes `/ZZMartsPOS/snapshots/2026-07.snapshot.jsonl` — the consolidated state as of month end
- Batches older than the newest snapshot move to `/ZZMartsPOS/archive/` and are excluded from routine merge
- Startup replays: newest snapshot + everything after it
- The archive is never deleted, so a full rebuild from genesis is always possible

Merge is idempotent: replaying the same batch twice must produce the same state. Every record carries `branchId + ULID`, and the merge module keeps a `seen_records` table keyed on that ID.

## Decision 3 — Ordering does not trust wall clocks

Four Windows laptops drift, and some will have wrong timezones. Last-write-wins on `updated_at` alone means a stale admin edit can silently overwrite a newer price.

Every mutable master-data row carries a monotonic `rev` counter:

```
products(id, ..., rev INTEGER, updated_at, updated_by, updated_branch)
```

Conflict resolution: **highest `rev` wins**; ties break on `updated_at`, then on `branchId` for determinism. A device that has been offline for a week comes back with a low `rev` and correctly loses. Every superseded version is kept in `audit_log`, so nothing is ever silently lost.

Related: [[Sync Design]], [[Database Schema]], [[ADR-002 Drive Sync Transport]]
