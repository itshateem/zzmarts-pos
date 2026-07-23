# Import Pipeline

`electron/importexport/` — preview → map → validate → confirm → reindex.

Verified end-to-end against the real `lhe stock r.xls` (741 rows, Lahore).

## Shape

| File | Job |
|---|---|
| `types.ts` | Shared types and the human wording for every warning. Dependency-free. |
| `readSheet.ts` | SheetJS wrapper. The only file that touches a spreadsheet library. |
| `mapping.ts` | Column → field mapping, header auto-detection, row staging. Pure. |
| `validate.ts` | Every filter and warning rule. **Pure — no database, no I/O.** |
| `importStock.ts` | The commit transaction. Idempotent on `code`. |
| `exportGrid.ts` | exceljs writer, including the warning list as a workbook. |

`validate.ts` is pure by design. It means the rules can be run directly against the real legacy export without a database, an Electron process, or a mock — which is how the numbers below were confirmed rather than estimated.

## Measured on the real file

```
741 rows read · 739 importable · 2 skipped

  Skipped
    row 741   Blank row
    row 742   Totals row at the end of the sheet

  Errors    0
  Warnings  446
     224  Price looks like an untouched default
     115  No description — code used as the name
      58  No wholesale price — tier disabled
      20  Wholesale price below cost
      18  No cost recorded
       8  Retail price below cost
       2  No retail price — cannot be sold
       1  Negative quantity — set to 0

  Stock value at cost   PKR 3,436,185.24
```

Header auto-detection maps all seven columns of the real export with no manual help, including sending the derived stock-value column to *Don't import*.

## Two rules that came out of the real data

**Totals-row detection must run before blank-row detection.** The grand total lives in the derived seventh column. Once that column is mapped to `ignore`, the totals row looks completely blank and gets mis-labelled. Imported naively it becomes a phantom product worth PKR 3.4M.

**The flat-price threshold is 50 repeats, not 20.** At 20 the warning fired on 268 of 739 rows — 36% — which teaches staff to scroll past warnings entirely. At 50 it catches the two genuine defaults (PKR 10 on 127 items, 900/850 on 97) and leaves legitimately common price points like PKR 20 accessories alone. A warning nobody reads is worse than no warning.

## Warnings never block

The shop needs its 741 items in the till. A missing description is a task, not a migration failure. The Admin exports the warning list to Excel, corrects it unhurried, and re-imports — matching is on `code`, so re-import updates in place. Verified: a second import of the same file created 0 and updated 739, leaving 739 products.

Only two things block a row: a duplicate code within the file, and a code that is missing entirely.

## Acceptance, verified

- 739/739 items findable by code through FTS5 after reindex
- 739/739 have a branch stock row, so every item is sellable
- Re-import produces no duplicates
- The negative-quantity item lands at 0 and is flagged for stock-take
- The PKR 3.4M totals row never becomes a product

Related: [[Import Mapping Profile]], [[Legacy Data Findings]], [[ADR-004 Two-Tier Pricing]]
