# Adding a branch

Branches are independent, so a fifth branch needs no coordination with the others.

## On the new laptop

1. Install as in [[Installing on a new laptop]].
2. Set `ZZ_BRANCH_ID` in `.env` to a number **no other laptop uses**. Two laptops sharing a number will produce clashing bill numbers and confuse every report that compares branches.
3. Set `ZZ_BRANCH_NAME` to something people recognise — "Multan", not "Branch 5".
4. Start the app and create the first admin.

## Stocking the catalogue

Each branch keeps its own products and prices, so the new branch needs its own catalogue:

- **From Retalix** — export that branch's stock and use **Import stock**. Columns are detected automatically for the standard `part_no / desc / price1 / price3 / cost / qty` layout.
- **From another branch** — export the product list to Excel from Inventory, then import it here. Prices come across; **quantities do not** and should not, since stock is per branch.

Run **Reindex** afterwards so everything is searchable.

## Before it trades

- Set the printer under Settings, and print a test receipt.
- Take a manual backup and confirm it says **checked**.
- If Google Drive is being used, confirm the backup appears in `ZZMartsPOS/backups/`.

Related: [[Installing on a new laptop]], [[Viewing another branch]]
