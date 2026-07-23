# ADR-004 — Two-Tier Pricing

**Status:** ✅ Accepted · Raised 2026-07-22 · Resolved 2026-07-22

## Decision

- `price1` → **`price_retail`** — the default tier at the till
- `price3` → **`price_wholesale`** — the second tier
- **A Salesperson may select the wholesale tier**, subject to the guardrails below

(The user referred to the wholesale column as "price 2". The source file has no `price2`; the second populated tier is `price3`. Mapping is by position, not by name — see [[Import Mapping Profile]].)

## Consequence the spec did not anticipate

Section 6 grants a Salesperson "no price editing". A tier selector is price editing by another name — it is a discount with two settings. Combined with the real data, that opens a hole:

| | Items | Effect if a Salesperson picks wholesale |
|---|---|---|
| `price_wholesale` = 0 | **58** | **Bills the item at zero. Free.** |
| `price_wholesale` > 0 but below cost | 20 | Sells at a loss, PKR 2,692 total across all 20 |
| `price_wholesale` ≥ cost | 645 | Fine — median margin 30.3% (retail is 40.0%) |

The 58 zero-priced items are the real exposure, not the below-cost ones. Nothing in the spec as written would stop a salesperson handing over a `GATE BARRIER`-class item for nothing, and the audit trail would record a legitimate-looking completed sale.

## Guardrails — required, not optional

1. **Zero-price block.** If `price_wholesale` is null or 0, the wholesale tier is unselectable for that line. The UI shows "no wholesale price set" and stays on retail. This must be enforced in the backend command, not just greyed out in React.
2. **Below-cost block for Salespersons.** If `price_wholesale < cost`, a Salesperson cannot select it. An Admin can, with a confirmation dialog. The Salesperson never sees *why* — the reason references cost, which they may not see.
3. **Every wholesale-tier line is audited** with user, branch, item, both prices and timestamp. The Admin gets a "wholesale sales" report so the tier is reviewable without being blocked.
4. **Tier is per line, not per bill.** Mixed baskets are normal in this trade.
5. **Customers carry `default_price_tier`.** A known dealer defaults to wholesale on selection, which removes most of the manual toggling and most of the opportunity for error.

## Follow-up for the Admin, not a blocker

The 58 items with no wholesale price and the 20 below-cost items should be reviewed and corrected before or shortly after go-live. The import validation report lists both sets — see [[Import Mapping Profile]].

Related: [[Legacy Data Findings]], [[Database Schema]]
