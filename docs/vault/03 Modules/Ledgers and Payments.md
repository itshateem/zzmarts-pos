# Ledgers and Payments

Phase 4. `electron/ledgers/`, `electron/purchases/`, `electron/payments/`.

## One ledger, the khata model

Customers and suppliers share a single `ledger_entries` table and a single balance formula. The sign convention is identical for both:

```
debit  = moves the balance in OUR favour  (they owe us more)
credit = moves it against us              (we owe them more)

balance = SUM(debit) - SUM(credit)
  positive -> the party owes us
  negative -> we owe the party
```

| Event | Side | Effect |
|---|---|---|
| Credit sale to a customer | debit | they owe us more |
| Payment received | credit | they owe us less |
| Sale return | credit | they owe us less |
| Purchase from a supplier | credit | we owe them more |
| Payment made | debit | we owe them less |
| Purchase return | debit | we owe them less |

The balance is **never stored.** A stored figure drifts out of step the first time a sync merge replays entries out of order.

The UI never says "debit" or "credit" to a shopkeeper. It says **"12,000 — owes you"** or **"8,000 — you owe"**.

## The database refuses a malformed entry

```sql
CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
```

Both sides populated, or neither, is a coding error. It is rejected at the storage layer rather than quietly corrupting a balance that nobody notices for six months. Negative amounts are refused too — use the other side.

## The `seq` column, and why it exists

A statement is only useful with a running-balance column beside each line; that is the column a customer reads when disputing a total. Ordering must therefore be **stable**.

Testing with random UUIDs produced this:

```
running:  -1,200  →  3,800  →  -6,200  →  3,000
```

The closing figure was right — addition is commutative — but the column a customer reads was nonsense. Real IDs are ULIDs, which sort by time, so it would have worked *by accident*. That made statement correctness depend on the ID format rather than on anything guaranteed.

`ledger_entries.seq` is an explicit monotonic counter. Statements order by `(created_at, seq)`: chronological across branches after a sync merge, deterministic within one, and independent of how IDs happen to be generated.

## Purchases post to stock and the ledger together

One transaction raises stock, updates the product cost, and credits the supplier. A purchase that raised stock without recording the debt would make the shop look richer than it is.

The latest purchase cost becomes the product cost — but sale lines snapshot cost at their own moment, so **historic profit is unaffected**. Verified: after a purchase moved cost from 2,765 to 2,900, an earlier sale still reported profit against its own snapshot.

## Day-end cash

Expected cash is **recomputed from the underlying rows on every read**, never read back from the stored figure. If a sale is corrected after the count, the variance corrects itself instead of quietly disagreeing.

```
opening float + cash sales + cash received - cash paid out = expected
```

Sales on account are correctly excluded — no cash moved.

Two conditions raise a plain-language warning rather than a bare number:

- **Negative expected cash.** Found in testing: paying a supplier 20,000 from a drawer holding 15,000 gives an expected balance of −5,000, which is physically impossible. Either the opening float is understated or the payment came from the safe. Saying so beats letting someone chase it for an hour.
- **A variance either way**, phrased as what to look for: over suggests a sale rung up short or a payment not recorded; short suggests cash paid out without a record.

Related: [[Database Schema]], [[Billing and Printing]]
