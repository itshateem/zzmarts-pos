# Spec Source

The authoritative spec is the brief supplied by the user on 2026-07-22, covering: mission, legacy Retalix reference, deployment and sync architecture, tech stack, 18 modules, roles, Retalix-parity POS features, added features, import/export, backup, branding, documentation and build order.

To be formalised here via `product-management:write-spec` at the start of Phase 1 completion, with these amendments already agreed:

- Runtime confirmed as **Electron + better-sqlite3** ([[ADR-005 Electron Runtime]]; [[ADR-001 Tauri over Electron]] superseded)
- Thermal printer width fixed at **80mm**
- Sync via **Drive Desktop, Mirror mode** ([[ADR-002 Drive Sync Transport]])
- Product pricing carries **two tiers**, not one, and a Salesperson may use both ([[ADR-004 Two-Tier Pricing]])
- Category and brand have **no source data** and require a post-import workflow ([[Legacy Data Findings]])

Related: [[00 Home]]
