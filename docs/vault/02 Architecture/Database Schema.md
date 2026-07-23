# Database Schema

SQLite per laptop via `better-sqlite3` in the Electron main process. WAL mode. Migrations are numbered, forward-only, applied at startup.

## ID strategy

- **Master data** (products, categories, users, customers, suppliers): integer PK locally, plus a `uid TEXT UNIQUE` ULID that is the identity across branches
- **Transactions** (sales, purchases, payments, ledger entries): ULID PK, prefixed with the branch — `B2-01J2K8P4...`. Never an autoincrement, or two branches will collide on sync
- **Human-facing bill numbers** are per-branch sequences (`B2-000147`) and are display only — never a foreign key

## Tables

### Identity and access
```
branches(id, code, name, address, phone, active)
users(id, uid, username UNIQUE, display_name, password_hash,
      role TEXT CHECK(role IN ('admin','salesperson')),
      branch_id, active, created_at, updated_at, updated_by, rev)
audit_log(id, user_id, branch_id, entity, entity_id, action,
          before_json, after_json, created_at)
```
`password_hash` is argon2id. Never store a plaintext or reversible password. `audit_log` is append-only and has no UPDATE or DELETE path in code.

### Catalogue
```
categories(id, uid, name, parent_id, rev, updated_at, updated_by)
products(id, uid, code UNIQUE, legacy_code, name, description,
         category_id, brand, cost,
         price_retail, price_wholesale,        -- see [[ADR-004 Two-Tier Pricing]]
         active, needs_description INTEGER,
         rev, updated_at, updated_by, updated_branch)
products_fts  -- FTS5 virtual table over (code, legacy_code, name, brand)
```
`legacy_code` preserves the 20-char Retalix code so old codes stay searchable — see [[Legacy Data Findings]]. FTS5 backs the keyboard-first item search and is what "reindex" rebuilds.

### Stock — per branch
```
branch_stock(product_id, branch_id, qty, updated_at, PRIMARY KEY(product_id, branch_id))
stock_adjustments(id ULID, product_id, branch_id, delta, reason, user_id, created_at)
stocktakes(id ULID, branch_id, started_at, closed_at, user_id, status)
stocktake_lines(id, stocktake_id, product_id, counted_qty, system_qty, variance)
```
Products and prices are shared across branches; **quantities are not**.

### Sales
```
sales(id ULID, branch_id, bill_no, customer_id, user_id,
      subtotal, discount_total, grand_total,
      payment_method TEXT CHECK(payment_method IN ('cash','bank','account')),
      status TEXT CHECK(status IN ('completed','void','returned')),
      created_at, voided_by, voided_at, void_reason)
sale_lines(id, sale_id, product_id,
           code_snapshot, name_snapshot,     -- receipt reprints must not drift
           qty, unit_price, cost_snapshot,   -- profit reports need cost AT SALE TIME
           price_tier TEXT CHECK(price_tier IN ('retail','wholesale')),
           line_discount, line_total)
held_bills(id ULID, branch_id, user_id, label, payload_json, created_at)
sale_returns(id ULID, original_sale_id, branch_id, user_id, reason, total, created_at)
sale_return_lines(id, return_id, product_id, qty, unit_price, line_total)
```

**`cost_snapshot` is load-bearing.** Cost changes over time. Without the snapshot, last year's profit report silently rewrites itself every time a purchase price moves. Copy the cost onto the line at the moment of sale.

`name_snapshot` and `code_snapshot` exist so that reprinting a six-month-old bill shows what the customer was actually handed.

### Purchases, ledgers, payments
```
suppliers(id, uid, name, phone, address, opening_balance, rev, updated_at)
customers(id, uid, name, phone, address, opening_balance, default_price_tier, rev, updated_at)
purchases(id ULID, branch_id, supplier_id, invoice_no, user_id, total, created_at)
purchase_lines(id, purchase_id, product_id, qty, unit_cost, line_total)
purchase_returns(id ULID, purchase_id, branch_id, user_id, total, reason, created_at)
ledger_entries(id ULID, party_type CHECK(party_type IN ('customer','supplier')),
               party_id, branch_id, ref_type, ref_id, debit, credit, created_at)
payments(id ULID, branch_id, party_type, party_id,
         direction CHECK(direction IN ('in','out')),
         method CHECK(method IN ('cash','bank')),
         amount, reference, user_id, created_at)
```
One unified `ledger_entries` table for both customers and suppliers. Balance is always derived as `SUM(debit) - SUM(credit)`, never stored — a stored balance drifts out of sync the first time a merge replays out of order.

### Discounts, quotations, expenses
```
discount_schemes(id, uid, name, kind CHECK(kind IN ('percent','flat')),
                 scope CHECK(scope IN ('item','bill')),
                 value, starts_at, ends_at, active, rev, updated_at)
quotations(id ULID, branch_id, customer_id, user_id, total, valid_until,
           status CHECK(status IN ('draft','sent','accepted','expired','converted')),
           converted_sale_id, created_at)
quotation_lines(id, quotation_id, product_id, name_snapshot, qty, unit_price, line_total)
expense_categories(id, uid, name, active)
expenses(id ULID, branch_id, category_id, amount, note, spent_on, user_id,
         approved_by, approved_at, created_at)
```

### Sync
```
outbox(id ULID, entity, payload_json, created_at, batched_at, batch_file)
seen_records(record_id PRIMARY KEY, branch_id, merged_at)   -- idempotent replay
sync_state(branch_id, last_batch_read, last_seen_at, last_heartbeat_at)
```

## Role enforcement

`cost`, `cost_snapshot` and everything in the profit reports are stripped in the **main-process IPC handler** before the response crosses to the renderer. A Salesperson session never receives those bytes. Hiding them in React is not a control — it is a stylesheet.

`price_wholesale` **is** sent to a Salesperson — they are permitted to bill at that tier per [[ADR-004 Two-Tier Pricing]] — but the tier guardrails (zero-price block, below-cost block) are enforced in the main process on every sale line. `cost` stays hidden even though the below-cost rule depends on it: the check runs in the main process and returns a refusal without disclosing the cost.

Related: [[ADR-003 SQLite Placement and Log Rotation]], [[Module Map]], [[Sync Design]]
