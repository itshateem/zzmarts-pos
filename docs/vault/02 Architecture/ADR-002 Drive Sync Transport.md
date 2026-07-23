# ADR-002 — Drive Sync Transport

**Status:** Accepted · **Date:** 2026-07-22

## Context

Four branches must share transactions and master data over intermittent internet. The spec offered two routes: the Google Drive **desktop synced folder**, or the **Drive API**. The user asked for a recommendation.

## Decision

Use the **Google Drive Desktop app in Mirror mode**. The POS reads and writes an ordinary local folder; Drive moves the bytes.

Wrap it behind a `SyncTransport` trait so the Drive API can be substituted later without touching merge logic.

```rust
trait SyncTransport {
    fn push(&self, batch: &LogBatch) -> Result<()>;
    fn list_remote(&self, branch: BranchId, since: Ulid) -> Result<Vec<RemoteFile>>;
    fn pull(&self, file: &RemoteFile) -> Result<Vec<u8>>;
    fn heartbeat(&self) -> Result<SyncHealth>;
}
```

## Why the folder, not the API

- **No OAuth on shop-floor machines.** The API route means storing refresh tokens on four laptops that staff use daily. Those tokens are a credential to the business Google account. A synced folder stores nothing.
- **No token expiry surprises.** Refresh tokens fail eventually, and they will fail on a Friday evening at the branch furthest from you. Drive Desktop re-authenticates through its own UI that staff already recognise.
- **No API project, consent screen, quotas, or verification.**
- **Trivially testable.** Point the sync folder at any local directory and the whole engine is testable offline, in CI, with no network.
- The app stays honestly offline-first: writing a file always succeeds, whether or not there is internet.

## Traps this creates — design around all four

**1. Mirror mode is mandatory.** Drive Desktop's default *Streaming* mode keeps files in a virtual drive and may not hold them on disk. That breaks offline-first outright. Setup must set the ZZMartsPOS folder to **Mirror** ("Available offline") on every laptop. See [[Google Drive Folder Setup]].

**2. Never append to a large file.** Drive re-uploads a whole file on every change. Appending to one growing JSONL means re-sending megabytes over a weak connection all day. Instead write **immutable batch files**, closed once written:

```
/ZZMartsPOS/sync/branch-1/2026-07-22/01J2K8P4-sales.jsonl
```

Each file is written once and never touched again. Small, cheap, and a partially-synced file can never corrupt an existing one.

**3. No completion callback exists.** Drive gives the app no signal that a file has uploaded. Sync status must be *inferred*:
- Each branch writes `branch-{n}/heartbeat.json` every 5 minutes with its clock and last-written batch ULID
- The UI reports "Branch 3 last seen 14 minutes ago" from other branches' heartbeats
- Pending count = local batches not yet confirmed present in the remote listing

**4. Conflict copies.** When two machines write the same filename Drive silently creates `file (1).jsonl`. Per-branch directories plus ULID filenames make collisions impossible. The merge module should still log and skip any file matching ` (\d+)` as a defensive measure.

## Consequences

- Sync latency is whatever Drive gives, typically seconds to minutes. Acceptable — the spec asks for end-of-day consolidation.
- A branch that never opens Drive Desktop silently stops syncing. The sync-status indicator must go **red after 24 hours** without a heartbeat, not merely show a stale timestamp.

Related: [[Sync Design]], [[ADR-003 SQLite Placement and Log Rotation]], [[Google Drive Folder Setup]]
