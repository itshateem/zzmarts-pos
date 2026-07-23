# Sync Design

How four offline branches converge. Transport decided in [[ADR-002 Drive Sync Transport]]; durability rules in [[ADR-003 SQLite Placement and Log Rotation]]. Runtime is Electron — [[ADR-005 Electron Runtime]].

## Folder layout

```
%USERPROFILE%\ZZMartsPOS\        (Drive Desktop, Mirror mode)
├── sync/
│   ├── branch-1/
│   │   ├── heartbeat.json
│   │   └── 2026-07-22/
│   │       ├── 01J2K8P4XR-sales.jsonl
│   │       └── 01J2K8Q1MB-ledger.jsonl
│   ├── branch-2/ ... branch-4/
├── snapshots/2026-06.snapshot.jsonl
├── archive/
└── backups/ZZMarts-backup-branch2-2026-07-22.zip
```

Each branch writes **only** into its own `branch-{n}/` directory and reads all the others. No two machines ever write the same path, so Drive can never produce a conflict copy.

## Write path

1. Every mutation writes to the local SQLite **and** appends a row to `outbox` in the same transaction. If the DB write succeeds the log entry exists — they cannot diverge.
2. A flush task every 60s (or on demand) drains unbatched `outbox` rows into one immutable JSONL batch file named with a fresh ULID.
3. The file is written to a temp name, fsynced, then renamed into place. Drive never sees a partial file.
4. `outbox.batched_at` and `batch_file` are stamped. Rows are retained for 30 days for forensics, then pruned.

## Read path

1. List all `branch-*/` directories, newest snapshot first, then every batch after it.
2. Skip any filename matching ` (\d+)` — a Drive conflict copy. Log it loudly.
3. For each record, check `seen_records`. Already merged, skip. This makes replay idempotent.
4. Apply:
   - **Transactions** (sales, purchases, payments, expenses, adjustments) — insert only, never update. They are immutable facts.
   - **Master data** (products, prices, users, discount schemes) — highest `rev` wins, ties on `updated_at`, then `branchId`. Superseded versions go to `audit_log`.
5. Record in `seen_records`, update `sync_state`.

Merge runs on startup, on a timer, and on demand from the sync indicator.

## Per-branch stock

Stock is deliberately **not** last-write-wins. Each branch owns its own row in `branch_stock` and only its own. Quantities are rebuilt by replaying that branch's own purchases, sales, returns and adjustments. A stale merge from Branch 3 can never overwrite Branch 1's shelf count.

## Sync status indicator

Always visible in the shell:

| State | Meaning |
|---|---|
| 🟢 Synced | All local batches confirmed remote; every branch's heartbeat under 1 hour old |
| 🟡 Pending *n* | *n* local batches not yet visible remotely — normal when offline |
| 🔴 Stale | A branch heartbeat older than 24 hours, or a local batch unsent for 24 hours |

Red must be loud. The failure mode to design against is a branch whose Drive Desktop quietly signed out three weeks ago while the UI showed a comforting timestamp.

## Testing

The whole engine is testable with `SyncTransport` pointed at a temp directory — no network, no Drive, runs in CI under vitest. At minimum:
- Replaying the same batch twice leaves state unchanged
- Two branches editing one product converge to the higher `rev` on both machines
- A branch offline for 7 days catches up in order
- A truncated or malformed JSONL line is skipped without aborting the merge

Related: [[Module Map]], [[Google Drive Folder Setup]]
