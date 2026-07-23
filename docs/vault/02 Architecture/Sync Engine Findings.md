# Sync Engine Findings

Phase 7. Two faults found by **running** a real two-branch sync with `better-sqlite3`, not by reading the code. Both would have corrupted every report in the business.

## Fault 1 — the echo loop

Merging Branch 2's records fired Branch 1's own outbox triggers. Branch 1's outbox after a merge:

```
sale        B2-AAA     insert
sale_line   B2-AAA:1   insert
sale        B2-BBB     insert
...
```

Branch 1 would have re-broadcast Branch 2's sales **as its own**. Four branches then ping-pong the same sale forever, every merge inflating totals, with no obvious cause — the data looks legitimate at every step.

**Fix:** a `sync_control.applying` flag, set for the duration of a merge, that every trigger consults:

```sql
CREATE TRIGGER sync_sales_insert AFTER INSERT ON sales
WHEN (SELECT applying FROM sync_control) = 0 BEGIN ...
```

Safe by construction: the flag is set and cleared *inside* the merge transaction, so a failed merge rolls the flag back to 0 along with everything else. There is no path that leaves triggers permanently disabled.

## Fault 2 — invisible stock

Sales synced as facts, but the stock deduction that follows was a purely local side effect. Branch 1 could see that Karachi sold five cameras and still had no idea how many Karachi had left. A combined stock report silently omitted every other branch.

**Fix:** `branch_stock` now syncs as a per-branch value, keyed on `(product_id, branch_id)`.

This is **not** last-write-wins, and there is no contest to resolve: only the owning branch ever writes its own row, so Branch 1 receiving Branch 2's row cannot touch Branch 1's. The payload carries `product_uid` rather than the local `product_id`, since row ids differ between laptops. If the product has not merged yet, the stock row is skipped and arrives on the next pass.

## Verified end to end, with the real code

```
Branch 2 sells offline: 2 bills, PKR 20,000 · 9 pending records
Branch 2 flushes       -> 01KY4KKYGNCD84YFAGYM82ABX7.jsonl
Branch 1 merges        -> 1 file, 9 records, 9 applied

CONSOLIDATED ON BRANCH 1
  Lahore    0 bills   PKR 0
  Karachi   2 bills   PKR 20,000

idempotent    second merge applied 0, bills still 2
rev conflict  stale rev-1 edit dated 2099 rejected; price stays 4,500 at rev 2
branch stock  Lahore 20 untouched, Karachi 15 now visible
echo          pending outbox unchanged across the merge
```

## What is still assumed rather than proven

The engine has run against a **local folder**, which is what `FolderTransport` abstracts. It has not run against Google Drive Desktop itself. The behaviours that remain untested on real hardware:

- Whether Drive ever exposes a `.writing` temp file mid-rename
- Real conflict-copy naming (the pattern is a documented guess)
- Latency between one branch writing and another seeing the file
- Whether Mirror mode holds up over weeks on a laptop that sleeps

These need one week of two real branches before the other two go live.

Related: [[Sync Design]], [[ADR-002 Drive Sync Transport]], [[ADR-003 SQLite Placement and Log Rotation]]
