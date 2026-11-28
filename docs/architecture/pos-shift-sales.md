# AIDE-11 — Multi-terminal POS (first increment: shift-aware sales)

This increment wires the existing cashier-shift scaffolding into the sale flow.

## What landed

- **`Sale.shiftId` is now populated** by both sale creation paths:
  - `POST /api/sales`: resolves the caller's `OPEN` shift server-side from the session and attaches it. Clients cannot choose an arbitrary shift over REST.
  - `POST /api/sync` (`sales` mutations): an offline sale carrying `shiftId` is attached only if `isAssignableShift()` confirms it belongs to the authenticated cashier + business and is still `OPEN`. Legacy queued sales with no valid `shiftId` still sync (unattributed).
- **Client (`POSPageInner`, `useOpenShift`)**: locally-created sales carry the open shift id (read from Dexie) so the sync path can attribute them. This is a convenience; the server re-validates it.
- **`src/lib/shiftMath.mjs`** — exact (BigInt 4dp) reconciliation:
  - `expectedCash = openingCash + cash sales + cash tips − cash refunds`
  - `variance = countedCash − expectedCash` (string, 4dp; `null` until counted)
  - Card/mobile-money sales and their tips do not enter the drawer; only `COMPLETED` refunds reduce it.
- **`GET/PATCH /api/shifts/[id]`** now use `shiftMath.reconcileShift()` instead of float `Number()` math, include refunds, and return a structured `reconciliation` summary (`cashSales`, `cashRefunds`, `totalSales`, `totalRefunds`, `expectedCash`, `variance`). Close accepts an optional `pendingSaleCount` from the client and echoes a warning that unsynced sales are not yet in the till.

## Tests

`scripts/tests/shift-math.test.mjs` (6 tests): opening-only float, cash vs card tips, refund reduction, null/exact variance, 0.1+0.2 float-drift, summary field shape.

## Deferred (still open for #50)

- Barcode-scanner-first checkout UX and split-tender UI.
- Manager override / void / discount approvals with audit events.
- Concurrent checkout lanes and terminal assignment enforcement at `POST /api/sales`.
- True "pending sync" accounting (client-reported count is advisory only).
- Terminal/cash-drawer system integration into the close flow.
