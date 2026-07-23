# Viewing another branch

Each branch is completely independent. Its own stock, its own products, its own prices, its own ledgers. **Nothing is ever merged.**

To see another branch's figures, you look at a copy of their backup.

## Getting their backup

Whichever is easier:

- **Google Drive** — if a sync folder is set, each branch's daily backup lands in `ZZMartsPOS/backups/` automatically.
- **By hand** — on their laptop, **Settings → Save a copy**, onto a USB stick or sent over WhatsApp.

## Viewing it

1. **Import a branch backup** in the bar at the top, and choose their zip.
2. Click **View Karachi** (or whichever branch).
3. A yellow bar appears across the top naming the branch. **Reports now show their figures, not yours.**
4. **Back to my branch** returns you.

An imported branch stays available, so switching between branches later is one click.

## What is safe about this

Their data is opened **read-only**. It cannot be written to, and it cannot write into yours — enforced by the database engine, not by care.

Only reports read from a view. Billing, inventory, ledgers and purchases always use your own data, whatever is on screen. You cannot sell against another branch's stock because you forgot to switch back. Recording an expense while viewing is refused outright.

## What it does not do

**It is a snapshot, not a live feed.** You are seeing their figures as of the backup you imported. For today's numbers, get today's backup.

**One branch at a time.** There is no combined all-branches total; compare by switching.

**Prices will drift.** Since products are maintained separately at each branch, the same item may be priced differently in Lahore and Karachi. Switching between views is the way to spot it.

Related: [[Restoring a backup]], [[ADR-006 Independent Branches]]
