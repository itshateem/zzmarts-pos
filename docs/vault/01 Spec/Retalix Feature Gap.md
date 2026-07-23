# Retalix Feature Gap

Read from the **actual Retalix tables** in `BU20260218.zip`, not from memory. A table with records is a feature the shop uses; a table at zero is one Retalix offers and ZZ Marts never adopted.

## Retalix has it, we use it, we do not have it

### 1. Quick-button menu — `quickmnu.dbf`, **3,660 records**

```
BTN_CAP  BTN_PIC  BTN_ROW  BTN_COL  BTN_NFCLR  BTN_NBCLR  BTN_BOLD  BTN_FONT
```

A configurable grid of **coloured, pictured buttons** for touch selling: caption, image, grid position, foreground and background colour, bold, font. 3,660 of them, arranged in menus and sub-menus.

**This is almost certainly what "the old one looks more modern" refers to.** It is a wall of colour; our billing screen is a search box and a list. See [[UI Direction]].

### 2. Repair / job tracking — the `ski*` tables

`skistock.dbf` (41), `skidebtr.dbf` (23), `skinotes.dbf` (21), `skispplr.dbf` (17). Items taken in for repair, the customer they belong to, notes against the job, and the supplier a part was ordered from. **In active use.** Entirely absent from our system and never mentioned in the spec.

### 3. Cash drawer and printer control — `printers.dbf` (18)

```
LOGO  DBL_ON  DBL_OFF  COLOR_ON  COLOR_OFF  AUTOCUTTER  CASHDRAWER
BC_TYPE  BC_HUMAN  BC_HEIGHT  BC_FONT
```

Per-printer escape sequences, including **kicking the cash drawer open** and barcode printing parameters. We emit ESC/POS but never open the drawer — a real daily annoyance.

### 4. Multiple barcodes per product — `barcode.dbf` (6)

A separate barcode → part number table, with its own price fields. One product can carry several barcodes — different suppliers' labels for the same item. Our search matches code, legacy code, name and brand, but there is no barcode table.

### 5. Period stock history — `stkhist.dbf` (19)

```
SHOP  INTERNAL  PERIOD(202601)  SOLD  QTY_SOLD  BUY  QTY_BUY  ADJUSTMENT  QTY_ADJ
```

Monthly per-product aggregates. We compute reports live from transactions, which is more accurate — but slower over years, and it means no pre-close snapshot.

### 6. Granular per-screen permissions — `staff.dbf`

The `SECURITY`, `S0`, `S1`, `S2` fields encode per-function rights, far finer than our two roles. Whether ZZ Marts actually used that granularity is worth asking; **7 staff records** exist.

## Retalix has it, ZZ Marts does not use it

`serial.dbf` (0), `points.dbf` (0), `pointstr.dbf` (0), layby tables (0). Serial/IMEI tracking and loyalty points are supported by Retalix and empty here — consistent with the spec explicitly excluding serial tracking.

`tax.dbf` (6) exists but the spec says no tax lines on receipts.

## We have it, Retalix does not

- WhatsApp sharing
- Charted dashboard (Retalix has `GRAPHS.FPT`, a 5 MB memo file, so some charting existed)
- Editable receipt templates as plain text — actually Retalix had this too, and we adopted it ([[Receipt Template Format]])
- Verified backups that check themselves ([[Backup and Restore]])
- Read-only viewing of another branch ([[ADR-006 Independent Branches]])
- Argon2id password hashing; Retalix stores an obfuscated `CPASS` string

## Gaps against our own spec, not Retalix

Found while auditing: **printing is barely wired up.** The spec asks for printable statements and printable reports. The application has exactly **one** print button — *Print again*, on the post-sale screen.

| Screen | Spec says | Reality |
|---|---|---|
| Billing | thermal receipt | ✅ prints, and reprints |
| Ledgers | "printable statement" | ❌ no print button |
| Reports | "exportable to Excel/CSV **and printable**" | ⚠️ exports only |
| Inventory | stock report printable | ❌ no print button |
| Quotations | print/share A4 | ⚠️ saves PDF, no direct print |

## Suggested order

1. **Print buttons** — a spec requirement, and small work
2. **Cash drawer kick** — one ESC/POS sequence, daily benefit
3. **Quick-button grid** — the biggest visible change, see [[UI Direction]]
4. **Barcode table** — real if suppliers' labels differ
5. **Repair jobs** — a whole module; needs a conversation about how the shop actually works
6. Period history — only if reports become slow

Related: [[UI Direction]], [[Retalix Backup Import]], [[Spec Source]]
