# Google Drive Folder Setup

Do this on all four laptops **before** first sync. Decision and rationale: [[ADR-002 Drive Sync Transport]].

## 1. Install Google Drive for desktop

Sign in with the ZZ Marts business account — the same account on all four machines.

## 2. Set Mirror mode — this step is mandatory

Drive Desktop → Settings → Google Drive → **Mirror files**, not *Stream files*.

Streaming keeps files in a virtual drive and may not hold them on disk. That breaks offline-first outright: a branch with no internet would be unable to read its own sync folder. **Mirror is not optional.**

Confirm: the folder must be reachable at a real path such as `C:\Users\<user>\My Drive\ZZMartsPOS`, and must still open with the network cable unplugged.

## 3. Create the shared structure

Once, from any machine:

```
My Drive/ZZMartsPOS/
├── sync/branch-1/  branch-2/  branch-3/  branch-4/
├── snapshots/
├── archive/
└── backups/
```

Wait for all four laptops to show the folders before continuing.

## 4. Point the app at it

Settings → Sync → *Sync folder path* → browse to `ZZMartsPOS`. Settings → Branch → set this laptop's branch number. **Each laptop must have a different branch number.** Two laptops sharing a number will interleave their transaction logs and corrupt both branches' stock.

## 5. Verify

1. Make a test sale on Branch 2
2. Wait for the sync indicator to turn 🟢
3. On Branch 1, run merge — the sale must appear in the consolidated report
4. Unplug Branch 2's internet, make another sale — it must complete normally with the indicator showing 🟡 Pending 1
5. Reconnect, wait, confirm it reaches Branch 1

## Ongoing checks

- The sync indicator goes 🔴 after 24 hours without a heartbeat from any branch. Red means someone must physically check that laptop — Drive Desktop signs itself out more often than anyone expects.
- Never place the SQLite database inside this folder. See [[ADR-003 SQLite Placement and Log Rotation]].
- Never rename or delete files inside `sync/`. They are immutable by design.
