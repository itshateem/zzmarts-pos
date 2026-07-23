# Quotations and Sharing

Phase 6. `electron/quotations/`, `electron/discounts/`, `electron/whatsapp/`.

## Prices are negotiated, not looked up

A quotation is a proposal, so **every price and discount on it is editable**. The catalogue price is a starting point that appears in the field; typing over it is normal, and the builder shows the original underneath in yellow so the change is visible.

Consequences that follow:

- An item with **no price for that tier is still quotable** — type the price you are quoting. Previously this was refused, which made the 58 unpriced items un-quotable for no good reason.
- **Custom lines** carry no catalogue entry at all: installation, labour, cable runs. Essential for this trade, where a CCTV quotation is half hardware and half fitting. They have no cost and move no stock.
- The agreed price is carried into the sale explicitly at conversion. See the bug below.

## Quotations never touch stock

Creating, editing or sharing a quotation moves nothing. Stock moves only when a quotation becomes a sale, and only for lines that are real catalogue items — custom lines are skipped. Asserted directly in the tests.

## The price did not reach the sale

Found while making prices editable, and worth recording because the earlier note claimed otherwise.

`convertToSale` passed `submitSale` only `{uid, qty, tier, discount}`. `submitSale` then re-resolved the price from the catalogue through `resolveTier`. **The quoted price never reached the bill** — a quotation converted a month later would silently bill at today's price.

The Phase 6 test asserted the correct behaviour and would have failed, but the vitest suites have never been executed in this environment, so nothing caught it. It was described as verified. It was not.

Fixed by adding `unitPriceOverride` to the submit line and passing the quoted price explicitly.

## Guardrails survive the override

An agreed price bypasses tier resolution by design — that is what makes a quotation binding. But the cost rule still applies at conversion:

- A **salesperson** cannot convert a line priced below cost. The refusal never quotes the cost figure, which they may not see.
- An **admin** can.

## Conversion is the hard part

A quotation is a promise made on a date. By the time the customer says yes, the catalogue has moved on: items get deactivated, costs rise, stock runs out. `checkConversion` is a dry run that never writes, and it decides what blocks and what merely warns:

| Finding | Behaviour |
|---|---|
| Item no longer in the catalogue | **Blocks.** It cannot be sold. |
| Price has changed since quoting | Warns. **The quoted price is honoured** — that is the point of quoting. |
| Not enough stock | Warns. The goods may be arriving; the cashier decides. |
| Quoted price now below cost | Warns **admin only** |

That last row matters. A salesperson may not see cost, so they must not learn it from a warning message. The check takes `isAdmin` and omits the issue entirely for everyone else — tested by asserting the cost figure appears nowhere in the salesperson's payload.

A converted quotation is locked: it cannot be converted twice, and its status cannot be changed afterwards.

## Expiry runs at startup

`expireOverdue` marks any `draft` or `sent` quotation past its validity date as `expired` when the app opens. Without it, a three-month-old quote converts silently at a price the shop no longer honours. Accepted quotations are deliberately left alone — a customer who already agreed should not find their quote expired underneath them.

## Discounts do not stack

One item-scope scheme per line, one bill-scope scheme per bill. Two schemes on one line produces a number nobody can explain to a customer at the counter, which is how disputes start. The cashier picks one.

Every discount is capped at the amount it applies to. An uncapped flat discount on a small line turns a sale into a refund — the kind of error that surfaces at month end, not at the till. The database enforces the bounds too: a percentage over 100, a zero value, or an end date before the start date are all rejected at insert.

## WhatsApp: two honest limitations

**A `wa.me` link cannot attach a file.** WhatsApp offers no such API. The PDF is generated, saved to `Documents/ZZMarts/`, and the person attaches it in the chat that opens. The UI says exactly that rather than implying an automatic send. Saving to a predictable folder means no hunting in the attachment picker.

**Nothing is sent.** The chat opens prefilled; the person presses send.

### Phone numbers needed real work

Staff type numbers the way they are written locally — `0300-1234567`. A `wa.me` link built from that opens an empty chat and nobody knows why: the leading zero is a national trunk prefix and must become the country code.

Verified against every format staff actually use:

```
0300-1234567      -> 923001234567
03001234567       -> 923001234567
0300 123 4567     -> 923001234567
+92 300 1234567   -> 923001234567
92 300 1234567    -> 923001234567
0092 300 1234567  -> 923001234567
3001234567        -> 923001234567
042-35551234      -> 924235551234   (Lahore landline)
```

Unusable input does not fail outright — WhatsApp still opens with the message ready so the person can pick the contact themselves.

## A4 documents

One HTML template renders both invoices and quotations, turned into a PDF by `printToPDF` in an offscreen window so a print never disturbs the till. The same file serves screen, printer and WhatsApp — the clearest place Electron earns its keep over the original Tauri plan.

**Every user-supplied string is HTML-escaped.** A customer named with angle brackets cannot break the invoice or inject anything into the PDF.

Related: [[Billing and Printing]], [[ADR-004 Two-Tier Pricing]]
