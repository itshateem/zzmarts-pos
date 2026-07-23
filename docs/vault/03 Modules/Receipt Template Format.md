# Receipt Template Format

Retalix drives receipts from **plain-text template files** with token substitution. The new system should adopt the same idea, and largely the same syntax.

## The legacy DSL

Every supplied template opens with its own documentation:

```
> Text starting with ">" is ignored
> Text encapsulated by "<>" are variables
========================================
<COMPANY>
<ADDRESS1>
<ADDRESS2>
```

Three rules, that is the entire language:

1. A line beginning `>` is a **comment**, stripped at print time
2. `<TOKEN>` is substituted with a value
3. Everything else is emitted literally, spacing preserved

Note how `>` doubles as a **toggle**: `>Merchant ID  : <MERCHANT_ID>` is a field that exists, is documented, and is currently switched off. Uncommenting it turns it on. That is why merchant/terminal IDs appear commented in the sale templates but live in the gift-card ones — the shop tuned each receipt by moving a single character.

## Measured layout conventions

| Property | Value |
|---|---|
| Separator rule | **40 characters** of `=` |
| Longest line | 45 characters |
| Label column | **13 chars**, then `: ` — value starts at column 15 |
| Gift-card variant | **15 chars**, then `: ` — value starts at column 17 |
| Blank lines | Load-bearing — used for cut spacing, 4–5 trailing lines |
| Encoding | CP1252, **CRLF** line endings |

Tokens observed: `COMPANY` `ADDRESS1` `ADDRESS2` `MERCHANT_ID` `TERMINAL_ID` `REFERENCE` `DATE` `TIME` `APPROVED` `TRAN_TYPE` `CARD_NO` `CARD_TYPE` `AMOUNT` `BALANCE` `UNIQUE_ID`.

`CrdtSale.txt` is the only one carrying a signature block and the cardholder agreement line — a useful precedent for the A4 invoice's terms area.

## Decision — carry the format forward

Adopt the same template DSL for ZZ Marts receipts, stored as editable `.txt` files in the app data folder rather than compiled into the bundle.

**Why:** the Admin can change wording, add a phone number or a returns policy, or switch a field on by deleting one `>` — with no rebuild, no developer, and no deployment to four laptops. Staff already understand the convention. It costs perhaps 80 lines to implement.

**Changes from the legacy format:**

- **Width becomes 48 columns**, not 40. The confirmed printer is 80mm, which gives 48 columns at Font A (72mm printable, 576 dots). Templates ship at 48; the renderer takes width from settings so a 58mm fallback stays possible.
- **Keep** the 13-character label column. It is what staff read today, and it still fits comfortably inside 48.
- **Add tokens** for the actual business: `BILL_NO` `BRANCH` `CASHIER` `CUSTOMER` `ITEMS` `SUBTOTAL` `DISCOUNT` `TOTAL` `PAYMENT_METHOD` `TIER` `LOGO`.
- **Add a line-item block**, which the legacy card templates never needed:
  ```
  <ITEMS:
  <NAME>
    <QTY> x <PRICE>            <LINE_TOTAL>
  >
  ```
  Repeated once per line, indentation preserved.
- **`<LOGO>`** emits the monochrome raster via ESC/POS `GS v 0`. Templates stay printable as plain text when the token is absent, which keeps them testable without hardware.
- **UTF-8, LF** on disk. Convert to CP1252 + CRLF only at the printer boundary.
- **Unknown token → render empty and log a warning.** Never print a raw `<TOKEN>` on a customer's receipt, and never abort a sale over a template error. A bad template must degrade, not block the till.

## Templates to ship

`Sale.txt` · `SaleReturn.txt` · `Quotation.txt` · `InvoiceA4.html` · `DayEnd.txt` · `LedgerStatement.txt`

Card and gift-card templates are **not** carried forward — payments are cash and bank transfer only.

## Tests

- Every shipped template renders with a full token set and produces no line over 48 characters
- A missing token renders empty and logs, without throwing
- An unparseable template falls back to a built-in minimal receipt so a sale can always complete
- Golden-file snapshot per template, so layout changes are visible in code review

Related: [[Retalix Legacy Stack]], [[Module Map]]
