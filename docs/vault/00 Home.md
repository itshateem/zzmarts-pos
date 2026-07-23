# ZZ Marts POS — Documentation Vault

Offline-first, multi-branch Point of Sale for **ZZ Marts** (electronics, home automation, security, appliances — Pakistan). Replaces the legacy Retalix POS.

## Status

| | |
|---|---|
| Phase | **9 of 9 complete** |
| Stack | Electron + React + TypeScript + better-sqlite3 |
| Branches | 4 Windows laptops, **fully independent — nothing merges** |
| Currency | PKR, no tax lines, English only |
| Thermal printer | 80mm, 48 columns |
| Backups | Daily, verified, local + Drive + manual copy |

## Start here

- **Using it day to day** → [[Taking a sale]], [[Quotations]], [[Day end]], [[Reading a statement]]
- **Running it** → [[Users and roles]], [[Restoring a backup]], [[Viewing another branch]], [[Adding a branch]]
- **Installing it** → [[Running it the first time]], [[Building the installer]], [[When the install fails]], [[Cannot create symbolic link]], [[The two native ABIs]], [[What the packaged app taught us]], [[Installing on a new laptop]], [[Printer setup]], [[Google Drive Folder Setup]]

## Architecture

**Decisions**
- [[ADR-005 Electron Runtime]] — the runtime, and why the npm `xlsx` package is banned
- [[ADR-006 Independent Branches]] — **the current model**: no merging, read-only viewing
- [[ADR-004 Two-Tier Pricing]] — retail and wholesale, and the guardrails
- [[ADR-003 SQLite Placement and Log Rotation]] — the database never goes in Drive
- [[ADR-002 Drive Sync Transport]] — superseded in part by ADR-006
- [[ADR-001 Tauri over Electron]] — superseded, kept for the reasoning

**Design**
- [[Database Schema]] · [[Module Map]] · [[Security Audit]]
- [[Sync Design]] — the dormant engine
- [[Sync Engine Findings]] — two faults found by running it

**Modules**
- [[Import Pipeline]] · [[Billing and Printing]] · [[Receipt Template Format]]
- [[Ledgers and Payments]] · [[Reports and Expenses]]
- [[Quotations and Sharing]] · [[Backup and Restore]]

**Legacy system**
- [[Retalix Legacy Stack]] — what `C:\retalix\` actually is
- [[Legacy Data Findings]] — the real stock export, profiled
- [[Retalix Backup Import]] — reading the .dbf backup directly
- [[Import Mapping Profile]]

**Where we are**
- [[Retalix Feature Gap]] — what Retalix does that we do not
- [[UI Direction]] — why the old screen feels richer

**Other**
- [[Spec Source]] · [[07 Changelog]]

## The rules that do not bend

- Billing, stock and reporting work with **zero internet**
- A cash sale with a printed receipt in **under 10 seconds**
- A salesperson **never** receives cost or profit — enforced in the main process
- The live database **never** goes in the Google Drive folder
- A backup is not a backup until it has been **opened and checked**
- Nothing merges between branches
