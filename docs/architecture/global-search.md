# AIDE-UX-05: System-wide global search

## What landed

A single global search entry point across the web shell, backed by a
tenant-scoped server endpoint — replacing the need to open each module to find
a record.

- **Entry point**: a search button in the dashboard header plus the
  `Ctrl/Cmd+K` keyboard shortcut. The overlay is keyboard-navigable
  (`↑/↓`, `↵`, `Esc`), touch-friendly (full-width on small screens), and
  announces results through a labelled dialog.
- **Entities searched** (server-side): products (name + SKU), customers
  (name + code), suppliers (name + code), sales/receipts (notes, cashier),
  invoices/invoice numbers, purchase orders, employees (employee ID) and
  shifts (shift number).
- **Quick pages**: searching with an empty query shows the most-used pages;
  typing filters pages as well as records, so "notifications", "sync", "team"
  and "settings" resolve to destination pages.
- **Grouped results**: results are grouped by entity with per-group counts,
  ranked so exact identifier matches and prefix matches rank above weaker
  contains-matches. Product/customer/supplier names get highlighted-match
  treatment. Each hit carries identifying metadata (reference, status) and a
  safe internal deep link.
- **States**: clear loading, empty ("no results"), offline/error, and
  idle (quick pages) states.

## Architecture

### Contract (`src/lib/searchContract.mjs`)

Pure, framework-free module shared by the API, the overlay and Node tests:

- `SEARCH_ENTITIES` — the entity registry (products, customers, suppliers,
  sales, invoices, purchase orders, employees, shifts).
- `ENTITY_META` — per-entity label, singular label, deep-link builder (internal
  `/dashboard` paths only) and role.
- `STATIC_PAGES` — the page registry used for quick pages and page matching.
- Normalization — `tokenize()` lowercases and splits on non-alphanumerics;
  `normalizeRef()` strips non-alphanumerics for separator-insensitive
  comparison; `isExactIdentifier()`/`parseExactIdentifier()` recognise exact
  codes (`CUST-001`, `sku_4821`, `INV-2026-0001`, `SH-2026-0001`) and map them
  to their single entity type while preserving separators and leading zeros
  (`INV-2026-0001` ≠ `INV-1`).
- Ranking — `rankResult()` weights exact identifiers, prefix/contains matches
  and inactive-record penalties.
- `capRows()` — per-entity + total caps so a large business cannot return
  unbounded payloads.

### API (`GET /api/search`)

- Resolves the caller's tenant via `requireBusiness()` (session or bearer).
  Every entity query is filtered by `businessId` in SQL — never by client-side
  logic.
- Enforces record-level permissions server-side via
  `resolveRbacContext()`/`hasContextPermission()` and the existing RBAC
  foundation (#62): a role template's granular permissions (or the coarse
  `BusinessRole` matrix) gate each entity type. A user without e.g.
  `PRODUCT_READ` gets no product rows, not a filtered product list.
- Query handling: exact identifiers short-circuit to the single entity type
  with a tight matching rule; otherwise each entity runs an
  `insensitive` `contains` query with an `ENTITY_LIMIT` cap and results are
  ranked/grouped. In-flight requests are cancelled (AbortController) so a
  retype never waits on stale responses.
- Response: `{ version, query, businessId, result: { entity: [...] }, total,
  empty }`. Only the current workspace's data is returned; the client renders
  grouped, ranked hits with internal deep links.

### Overlay (`src/components/search/`)

`GlobalSearchOverlay` is a controlled dialog (open/close from
`GlobalSearchButton`). Debounced requests, sequence-number guarding against
stale responses, `aria-*` combobox semantics, and full keyboard navigation.
`GlobalSearchButton` registers the `Ctrl/Cmd+K` listener in the shell layout
so the shortcut works on every dashboard page.

## Authorization & tenant safety

- No cross-tenant leakage: every query carries the caller's `businessId`;
  cross-business identifiers simply return no rows.
- Server-side permission gating per entity; the client only filters what the
  server already allowed.
- Deep links are restricted to internal `/dashboard` destinations.
- Sensitive fields are never returned — the API selects only display fields
  (`name`, reference, status, `createdAt`, internal route) and never money
  amounts, balances, notes content beyond the matched field, credentials or
  other people's PII.

## Deferred

- Offline/local search for the Android app (out of scope; the web overlay
  already shows an explicit offline state).
- Full-text/FTS indexes and query plans at large scale — current implementation
  uses existing indexes + bounded `contains` per entity; an FTS migration would
  be the measured next step if query latency warrants it.
- Fuzzy matching is intentionally excluded to avoid misleading financial or
  inventory results (issue requirement).
- Search inside the Reporting/Financial pages and deep-linking to filtered
  subviews beyond `?q=`.

## Testing

`scripts/tests/search-contract.test.mjs` covers the contract: registry
integrity, normalization (case/whitespace/punctuation/SKU formats), exact
identifier parsing (including unknown-prefix rejection), ranking order
(exact > prefix > inactive), and deterministic result caps. The API route is
also exercised by `tsc` and the full build.
