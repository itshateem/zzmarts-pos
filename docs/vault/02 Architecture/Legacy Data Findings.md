# Legacy Data Findings

Profile of the real Retalix export `lhe stock r.xls`, analysed 2026-07-22.

**File:** BIFF8 `.xls`, saved by Nasir Latif, 26 Feb 2026. Single sheet `lhe stock r`, 742 rows × 7 columns. Filename suggests **Lahore branch stock** — expect one such file per branch.

## Structure

| Col | Header | Meaning |
|---|---|---|
| 1 | `part_no` | Item code |
| 2 | `desc` | Product name |
| 3 | `price1` | Retail price |
| 4 | `price3` | Second price tier — see [[ADR-004 Two-Tier Pricing]] |
| 5 | `cost` | Purchase cost |
| 6 | `qty` | On-hand quantity |
| 7 | *(blank header)* | `cost × qty`, a stock-value column. Derived — do not import |

741 data rows. Total inventory value at cost: **PKR 3,435,185**.

## Findings that change the build

**Item codes are truncated at 20 characters.** Exactly 17 codes sit at the 20-char ceiling — a Retalix field limit, not a natural length. Those codes are probably cut off (`1 CH RJ45 FIBER 100M`, `UHF GATE READER \`).
→ Store the original as `legacy_code` and allow a longer `code`. Old codes must stay searchable so staff muscle memory survives.

**114 items have no description** — `desc` is identical to `part_no`. These are unreadable on a receipt.
→ The import validation report must list them for the Admin to fill in. Do not block the import.

**No category column. No brand column.** Section 7 requires both.
→ Everything imports as `Uncategorized`. Needs a bulk-categorise screen, or a second data source. See open questions.

**Two price columns**, which the original spec did not account for. Blocking — see [[ADR-004 Two-Tier Pricing]].

## Data quality — the validation report must catch all of these

| Issue | Count |
|---|---|
| `price3` = 0 | 58 |
| `price3` **below cost** | 76 |
| `cost` = 0 | 18 |
| `price1` = 0 | 2 |
| Negative quantity | 1 — `LED CONTROLER SENSOR`, qty −2 |
| Blank row | 1 (row 741) |
| Totals row | 1 (row 742, value 3,435,185.24 in col 7 only) |
| Duplicate codes | 0 |

**Suspicious flat pricing:** 127 items priced at `price1 = 10`, and 97 items at exactly `900 / 850`. These look like untouched defaults rather than real prices. Flag as warnings — the Admin should review before these go live at the till.

The trailing blank row and totals row mean a naïve importer creates two phantom products, one of them worth PKR 3.4M. **Detect and skip both.**

## Import rules derived

1. Skip rows with a blank `part_no`
2. Skip any row where `part_no` and `desc` are both blank but a numeric column is populated (totals row)
3. `desc == part_no` → import the name anyway, flag as `needs_description`
4. Negative qty → import as 0, flag for stock-take
5. Never import column 7

Related: [[Import Mapping Profile]], [[ADR-004 Two-Tier Pricing]]
