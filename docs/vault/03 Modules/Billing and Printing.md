# Billing and Printing

Phase 3. `electron/sales/` and `electron/printing/`.

## The 10-second target drives the design

Two decisions follow directly from it:

**Raw ESC/POS, not HTML.** A Chromium print job costs 2–5 seconds before a dot hits paper. Bytes to the Windows spooler are effectively instant. 80mm paper gives 72mm printable, 576 dots, **48 columns in Font A**.

**Keyboard-first, no mouse.** Type or scan a code, `Enter` adds at retail, `Shift+Enter` adds at wholesale, `F9` completes the sale, `F2` returns to the search box. Focus returns to search after every add — `Field` is a `forwardRef` component specifically so this works.

## The template DSL, carried forward

Receipts render from editable `.txt` files in app data, using the Retalix syntax staff already know — see [[Receipt Template Format]]. Three rules: `>` comments a line, `<TOKEN>` substitutes, everything else prints literally.

The elegant part is inherited: **`>` doubles as an on/off switch.** `>Customer     : <CUSTOMER>` is a field that exists and is currently disabled. Delete one character and it prints. The Admin adds a phone number or changes the returns policy with Notepad — no rebuild, no reinstall across four laptops.

Two additions the legacy card templates never needed:

```
<TOKEN:12>    pad or truncate to 12 columns, right-aligned (money)
<TOKEN:-20>   same, left-aligned (names)
<ITEMS> ... </ITEMS>   repeated once per line on the bill
```

Verified: the shipped `Sale.txt` renders a three-line bill with a 51-character product name, wraps it on a word boundary, resolves every token, and never exceeds 48 columns.

### Failure is never allowed to block a sale

- An **unknown token renders empty** and is logged. A raw `<TOKEN>` must never appear on a customer's receipt.
- An **unreadable or missing template falls back** to a built-in plain receipt.
- **Printing happens after the transaction commits.** A jammed printer cannot roll back a completed sale.

## Prices, quantities and discounts are editable at the till

Every line on the bill is editable — quantity, unit price, discount. The catalogue price fills the field as a starting point; typing over it shows the original underneath in yellow so the change is visible to whoever is watching.

An untouched line sends no override at all, so it still goes through normal tier resolution on the server. Only a genuinely changed price is sent as `unitPriceOverride`.

### The guardrail survives, and deliberately gives no live feedback

A salesperson can discount down to cost but **cannot complete a sale below it** — the server refuses, without naming the cost figure they are not permitted to see. An admin can.

There is no live "below cost" indicator for a salesperson as they type, and that omission is deliberate: an indicator that flips at the cost boundary lets anyone binary-search the exact cost of every item in the shop in about a dozen keystrokes. The check therefore happens only on submit. Admins, who can see cost anyway, lose nothing by this.

## Data captured at sale time, and why

| Column | Reason |
|---|---|
| `cost_snapshot` | Cost changes. Without the snapshot, last year's profit report silently rewrites itself every time a purchase price moves. |
| `name_snapshot`, `code_snapshot` | A reprint six months on must show what the customer was handed, not what the catalogue says today. |
| `price_tier` | Makes "which sales went out at wholesale?" a query rather than an investigation. |

Bill numbers are per-branch, sequential, and **display only** — `B1-000001`. Four branches each counting from 1 would collide instantly, so the primary key is `B{branch}-{ULID}`.

## Prices are never trusted from the renderer

`sales:submit` re-reads every product and re-applies the [[ADR-004 Two-Tier Pricing]] guardrails in the main process before writing. Whatever the renderer sends is a *request*, never a price. Verified against the real catalogue:

```
GATE BARRIER    wholesale  salesperson  -> BLOCKED (no wholesale price)
GATE BARRIER    retail     salesperson  -> PKR 110,000
EL-55 BRACKET   wholesale  salesperson  -> BLOCKED (below cost)
EL-55 BRACKET   wholesale  admin        -> PKR 40
A1055           wholesale  salesperson  -> PKR 3,500
```

A refusal never quotes the cost figure — a salesperson is not permitted to see it, and an error message is a leak like any other.

## Overselling: allowed, never silent

Found while testing a real sale: `202A BALUN` had 1 in stock, 4 were sold, and the quantity went to **−3 with no indication**. Every stock report downstream would have been quietly wrong.

Blocking the sale is the wrong fix. The goods are in the customer's hand and shop counts drift constantly; refusing to sell stock that physically exists is worse than a bad number. So the sale completes, and:

- Each oversold item is returned to the till and shown in red: *"1 recorded, 4 sold"*
- A separate `oversold` audit entry is written, so "which sales drove this branch negative?" is one query
- The negative balance stands as the signal for a stock-take

This mirrors the importer's treatment of the negative quantity in the legacy file: repair, flag, never hide.

Related: [[Receipt Template Format]], [[ADR-004 Two-Tier Pricing]], [[Database Schema]]
