# Retalix Legacy Stack

Reverse-engineered from `regdll.bat`, `Expand.txt` and the receipt templates supplied 2026-07-22. Install root is **`C:\retalix\`**.

## What the DLL registrations reveal

`regdll.bat` registers twelve components. Read together they identify the platform:

| Component | Tells us |
|---|---|
| **`vfpres.dll`** | **Visual FoxPro runtime.** This is the headline finding — see below. |
| `VBAME.dll` | VBA runtime — customisations/macros exist somewhere |
| `MSCOMM32.ocx` | Serial COM port control — card terminal, pole display, scale or serial scanner |
| `ChilkatFtp2.dll` | **FTP** — almost certainly how branch data moved to head office |
| `ChilkatMail2.dll`, `dbxsmtp.dll` | Emailing reports out |
| `ChilkatZip2.dll`, `XZip.dll` | Archiving, probably nightly backup |
| `ePDFDirector.dll`, `ereports.dll` | PDF report generation |
| `OneCrypt.dll` | Encryption — licence key and/or card data |
| `dbximage.dll` | Image handling |

`Expand.txt` refers to an **`Rman` folder** — Report Manager, the reporting subsystem.

## The headline: Visual FoxPro means DBF tables

`vfpres.dll` places Retalix on Visual FoxPro. VFP applications store data in **`.dbf` tables**, with `.cdx` indexes and `.fpt` memo files alongside.

This changes the migration strategy materially. The `.xls` stock export analysed in [[Legacy Data Findings]] is a *report output* — a flattened snapshot of six columns. The `.dbf` tables underneath hold the live schema, and very likely:

- Full product master with **category and brand fields** — the two columns missing from the Excel export that currently force every item to import as `Uncategorized`
- Customer and supplier masters
- Sales history with line detail
- Ledger and payment history
- Purchase history

DBF is a simple, well-documented, fully readable format. Reading it is straightforward in Node (`node-dbf`, `dbf-reader`) or Python (`dbfread`) — no Retalix licence, no VFP install required.

**Action: obtain the `.dbf` / `.fpt` / `.cdx` files from `C:\retalix\`** (or its data subfolder). Copy them out read-only; never open them with Retalix running. This is now the highest-value outstanding item — it is the difference between migrating a stock snapshot and migrating the business's history.

## Out of scope, but useful

The supplied receipt templates are all **card/EFT and gift-card** flows: `CrdtSale`, `CrdtRtrn`, `DebtSale`, `DebtRtrn`, `Void`, `GiftAdd`, `GiftBal`, `GiftRedm`. The spec limits payments to **cash and bank transfer**, so none of these transaction types carry forward.

They remain valuable as **layout reference** — see [[Receipt Template Format]].

The main cash-sale receipt template was **not** among the uploads. Still needed for genuine layout parity.

## ⚠️ `ZAM ZAM TRADERS.txt` is a credential

The file contains a company name and a 30-character hex string — the shape of a licence or activation key, consistent with `OneCrypt.dll` being present.

- **Add it to `.gitignore`.** It must not enter the repository, the vault, or any backup that leaves the premises.
- The licensee reads **"ZAMZAM TRADERS"**, not ZZ Marts. Current receipts may therefore print `ZAM ZAM TRADERS` in the `<COMPANY>` slot. Open question: which name should the new system print?
- Flag for the Phase 9 security audit.

## Display convention

`Fido.jpg` and `7up.JPG` are both 812×616 — idle/attract screens, indicating the legacy terminal ran at roughly **800×600**. `Retalix.png` (112×616, actually JPEG data despite the extension) is a vertical sidebar banner; `ezi_blue.jpg` (308×140) a UI panel texture.

Not binding on the new UI, but it explains why staff are used to large, sparse screens — which happens to align with the "big readable numbers, generous targets" direction in the brand brief.

Related: [[Receipt Template Format]], [[Legacy Data Findings]], [[Import Mapping Profile]]
