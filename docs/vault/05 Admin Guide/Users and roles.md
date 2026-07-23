# Users and roles

## The two roles

**Admin** — everything: prices, costs, profit, users, backups, restore, importing another branch's data, approving below-cost sales.

**Salesperson** — billing, quotations, stock levels, recording payments received, their own branch's daily sales.

## What a salesperson cannot see, and why it holds

A salesperson never receives cost or profit figures. This is enforced in the main process, before the data crosses to the screen — not by hiding a column, which anyone could unhide.

Two consequences worth knowing:

- **Profit reports refuse outright** rather than appearing with the profit blanked. A report with its numbers removed is confusing, not safe.
- **There is no live "below cost" warning while a salesperson types a price.** That is deliberate. A warning that appears exactly at the cost boundary would let anyone find the exact cost of every item in the shop in about a dozen keystrokes. The check happens when the sale is submitted.

## Creating accounts

**Settings → Users.** Passwords are at least 8 characters and are stored hashed with argon2id — nobody, including you, can read them back. If someone forgets theirs, set a new one.

Five failed sign-ins lock an account for 15 minutes. A wrong password and an unknown username give the same message and take the same time, so nobody can discover which usernames exist by guessing.

**The last active admin cannot be deactivated.** Otherwise one careless click locks everyone out of a shop with no internet and no password reset.

## The audit trail

Every sale, edit, deletion, price change, login, backup and restore is recorded with who, when, and which branch. The trail is append-only — there is no path in the software to change or delete an entry.

Worth checking periodically: **Reports → wholesale sales**, and any `oversold` entries.

Related: [[Restoring a backup]], [[Viewing another branch]]
