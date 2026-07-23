# ADR-006 — Independent Branches, Read-Only Viewing

**Status:** ✅ Accepted · **Date:** 2026-07-22 · **Supersedes the merge half of** [[ADR-002 Drive Sync Transport]]

## Decision

Branches do not sync. Each laptop is completely independent: its own database, its own stock, its own products, prices and ledgers. **Nothing is ever written from another branch's data.**

To see another branch's numbers, import their backup zip and view it. Reports read from the imported copy; everything else keeps using your own database. One click switches back.

## Why this replaces merging

The merge engine worked — the two-branch run passed every rule — but building it surfaced two faults that would each have corrupted every report in the business ([[Sync Engine Findings]]): an echo loop that re-broadcast other branches' sales as local, and stock movements that never left their branch.

Both were found by running it. Neither was visible on inspection. That is the shape of the risk: distributed merge failures are silent, look legitimate at every step, and are discovered months later when a total is wrong and nobody can say since when.

Against that, the shop's actual requirement is modest — the owner wants to see what each branch did. Read-only viewing meets it with a fraction of the failure surface.

## The three guarantees

1. **The imported database is opened `readonly`.** Verified: a write attempt fails with SQLite's own `attempt to write a readonly database`. This is enforced by the storage engine, not by convention.
2. **Only reports read from a view.** Billing, inventory, ledgers, purchases and payments always call `getDatabase()` and always get this laptop's own data. Recording an expense while viewing is refused outright with an explanation. It must be impossible to sell against another branch's stock because somebody forgot to switch back.
3. **The view is impossible to miss** — a full-width yellow bar naming the branch, with the way back one click away.

## What this costs

**Master data is no longer shared.** The original spec said products and prices would be the same everywhere. With no merging, a product added in Lahore does not appear in Karachi. Prices can drift between branches.

This is the real trade and it needs a decision — see the open question in [[07 Changelog]]. The likely answer is to export the product list to Excel and import it at each branch, reusing the [[Import Pipeline]] that already exists and is already tested against the real data.

**No live consolidated report.** A combined figure requires importing each branch's backup. It is as current as the newest backup, not as current as the till.

## What was kept

- The **backup format** and its verification. Backups are now the transport as well as the safety net, which makes their integrity check load-bearing rather than merely prudent.
- The **outbox triggers** and merge engine remain in the codebase, unwired at startup. They cost nothing dormant and the ADRs record why they exist, should four-branch consolidation ever be wanted.
- **`ADR-003`'s rule still stands:** the live database never goes in the Drive folder. Only closed zip archives do.

Related: [[Sync Engine Findings]], [[ADR-002 Drive Sync Transport]], [[Import Pipeline]]
