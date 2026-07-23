# Retalix Backup Import

The `.dbf` files predicted in [[Retalix Legacy Stack]] finally arrived, as `BU20260218.zip` — a Retalix backup, 101 entries, **94 DBF tables**. The import wizard rejected it because it only accepted spreadsheets.

## What is in a backup

| Table | Records | Holds |
|---|---|---|
| `stock.dbf` | 641 | Product master — code, description, **GROUP**, PRICE1–5, COST |
| `sgroup.dbf` | 89 | **Group names — the categories** |
| `stk_qty.dbf` | 4,798 | Quantity per product per shop |
| `invname.dbf` | 4,854 | Invoice headers back to 2017 |
| `tr_pos.DBF` | 258 | POS transactions |
| `acctrans.dbf` | 210 | Accounting transactions |

## The categories were there all along

`stock.GROUP` holds the `INTERNAL` id of a row in `sgroup`. Resolving it gives **640 of 640 products a real category**:

```
149  PARTS            29  Group 01
145  SECURITY         20  ACCESS CONTROLL
112  SWITCH & VR      20  CABLE & CONECTOR
 43  SOLDERING        19  CCTV
 36  LED BRACKET      19  TSCFVR
```

This is the data whose absence made every import land as `Uncategorized` and left the dashboard's category chart empty ([[Legacy Data Findings]]).

`PRICE1` and `PRICE3` are populated exactly as in the spreadsheet, confirming [[ADR-004 Two-Tier Pricing]] against the source tables rather than an export.

## The two sources are complementary — import both

```
DBF backup  : 640 codes   categories yes, quantities all zero
Excel export: 739 codes   categories no,  quantities yes
in both     : 395
```

Only 395 overlap, so neither is a superset: they are different snapshots. **Import the backup first, then the spreadsheet.** Matching is on item code, so the second pass fills in quantities rather than duplicating.

`stk_qty` in this particular backup has 4,798 rows across 2 shops with **every quantity zero** — a catalogue backup, not a stock-count backup. The importer reports this so nobody assumes their stock came across.

## Why the DBF reader is hand-written

`electron/importexport/dbf.ts`, about 150 lines, supporting only the field types these tables use: character, numeric, float, date, logical, memo.

Every third-party package added to this project has cost a day of packaging trouble — see the two dead ends recorded in `vite.config.ts`. DBF is a stable, documented format, so this is one fewer dependency in the packaged app.

**Validated against a mature reference library on the real data: 41,024 field values across `stock.dbf`, zero mismatches.** Record counts match exactly on all five tables tested.

Details that matter and are covered by tests:
- Records flagged deleted (`*`) are excluded but counted
- An empty numeric reads as `null`, not `0` — reading a blank COST as zero would report 100% margin on every uncosted item
- Dates become ISO strings, immune to timezone
- A truncated file yields the records it does have rather than throwing
- Retalix keeps a header-ish first row whose `PART_NO` is literally `part_no`; it is skipped

Related: [[Retalix Legacy Stack]], [[Import Pipeline]], [[Legacy Data Findings]]
