# Import Mapping Profile

Reusable mapping for the Retalix stock exports. Derived from the real file — see [[Legacy Data Findings]]. Read via SheetJS, CDN build only — [[ADR-005 Electron Runtime]].

## Profile: `retalix-stock-v1`

| Source column | Target field | Transform |
|---|---|---|
| `part_no` | `code` **and** `legacy_code` | trim; keep both, `legacy_code` is immutable |
| `desc` | `name` | trim; collapse repeated spaces |
| `price1` | `price_retail` | to decimal; 0 → null + warn |
| `price3` | `price_wholesale` | to decimal; **0 → null**, which makes the wholesale tier unselectable for that item — [[ADR-004 Two-Tier Pricing]] |
| `cost` | `cost` | to decimal; 0 → null + warn |
| `qty` | `branch_stock.qty` for the selected branch | negative → 0 + flag for stock-take |
| *(col 7)* | — | **ignore**, it is `cost × qty` |
| — | `category_id` | no source column in the Excel export → `Uncategorized`. **The DBF tables likely hold this** — see [[Retalix Legacy Stack]] |
| — | `brand` | as above |

Branch is chosen in the wizard, not read from the file. `lhe stock r.xls` is Lahore; expect one export per branch.

## Row filters — apply in order

1. **Skip** if `part_no` is blank and `desc` is blank → catches the blank row and the totals row
2. **Skip** if every numeric column is blank
3. **Flag `needs_description`** if `desc` equals `part_no` after trimming — 114 rows in the sample
4. **Warn** if `price_retail` is below `cost`
5. **Warn** if `price_wholesale` is below `cost` — 20 rows in the sample, plus 58 rows with no wholesale price at all
6. **Warn** on suspicious flat pricing: `price1 = 10` (127 rows) or `900/850` (97 rows) look like untouched defaults

## Validation report

Shown before the user confirms, never after:

```
741 rows read · 739 importable · 2 skipped

  Skipped        2   blank row, totals row
  Errors         0
  Warnings     181
    ├ no description        114
    ├ no wholesale price     58   wholesale tier disabled for these
    ├ wholesale below cost   20   admin-only tier
    ├ cost missing           18
    ├ retail price missing    2
    └ negative quantity       1   LED CONTROLER SENSOR (-2)

  Duplicate codes 0
  Total cost value  PKR 3,435,185
```

Warnings never block. Errors do. The Admin exports the warning list to Excel, fixes it in the shop's own time, and re-imports — the importer is idempotent on `code`.

## Reindex, run after every import

1. Rebuild the `products_fts` FTS5 index over code, legacy_code, name, brand
2. Deduplicate on `code`, keeping the highest `rev`
3. Rebuild per-branch stock aggregates
4. `ANALYZE`

Acceptance: after import and reindex, **every one of the 741 items is findable and sellable** by old code, new code, or name.

Related: [[Legacy Data Findings]], [[Database Schema]]
