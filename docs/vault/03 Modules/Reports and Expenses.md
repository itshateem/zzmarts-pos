# Reports and Expenses

Phase 5. `electron/reports/`, `electron/expenses/`.

## Profit is admin-gated, not admin-redacted

Cost redaction ([[Database Schema]]) strips cost fields from any payload sent to a salesperson. That is the right backstop, but it is the wrong control for a profit report: a profit report with its profit column stripped is not safe, it is confusing.

So `reports:profit` and `reports:branches` are declared `access: 'admin'` at the IPC boundary and refuse outright. Stock **value** works the same way — a salesperson gets quantities, an admin gets quantities and value.

## Cost comes from the sale line, never the product

```sql
SUM(COALESCE(l.cost_snapshot, 0) * l.qty)
```

`cost_snapshot` is written at the moment of sale. A purchase next month that moves the product cost from 2,765 to 3,900 leaves every previously reported margin untouched. Tested explicitly.

`linesMissingCost` is reported alongside. 18 items in the legacy import have no cost, and a sale of one of those would otherwise show as **100% margin** — a flattering number that is simply wrong. The dashboard says so rather than letting it pass.

## The expense/cash integration

Phase 4 built day-end cash before expenses existed. Adding expenses exposed the gap:

```
opening float + cash sales + cash received − cash paid out − CASH EXPENSES = expected
```

Measured on a realistic day: 5,000 float, 41,550 cash sales, 1,650 of cash expenses (tea 450, transport 1,200).

- With the fix: expected **44,900**
- Without it: expected **46,550**

The drawer would read 1,650 short **every single day**, and the cashier would be blamed for a gap the software created. Bank-paid expenses are correctly excluded — no cash left the drawer.

## Honest empty states

Two charts have nothing to show, for reasons that are not the user's fault. Both say so plainly instead of rendering an empty box:

- **Sales by category** — every product is still `Uncategorized`, because the legacy Excel export has no category column ([[Legacy Data Findings]]). The panel explains this and points at the fix.
- **Branch comparison** — other branches hold no data on this laptop until the sync engine runs (Phase 7). Without the note, a manager would read Karachi's zero as a quiet day rather than as missing data.

## Reports available

| Report | Access |
|---|---|
| Sales summary, split by payment method | all |
| Sales trend | all |
| Top products | all |
| Sales by category | all |
| Stock, per branch or combined | all — **value is admin only** |
| Expenses, by category and detail | all |
| **Profit and net profit** | **admin only** |
| **Branch comparison** | **admin only** |

Sales, stock and expense reports export to `.xlsx` through the same writer as the import validation report.

Related: [[Ledgers and Payments]], [[Billing and Printing]], [[Database Schema]]
