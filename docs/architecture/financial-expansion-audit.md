# Financial & Accounting Expansion — Audit, Feature Matrix and Phase Plan

- **Branch**: `arena/d08fa658-aide` (from `master` @ `c7ae4b8`)
- **Scope of this pass**: Phase 1 (accounting integrity) critical defects, plus the audit and roadmap for every later phase.
- **Status of this document**: Honest inventory. A feature is listed as *complete* only when it is implemented **and** has test coverage for its accounting behaviour. Nothing here is "complete" because a table or screen exists.

---

## 1. Architecture as found

Two accounting tracks exist in the repository:

| Track | Location | Runtime status |
|---|---|---|
| **Native double-entry engine** | `src/lib/accounting/post.ts` (postings, reversal, COA seed, balances), `statements.ts`, `ar.ts`, `ap.ts`, `valuation.ts`, `depreciation.ts`, `yearEnd.ts`; models `Account`, `JournalEntry`, `JournalLine`, `AccountingPeriod` | **Live.** Used by sales, sync, refunds, journal API, depreciation, statements. |
| **Bigcapital bridge** | `src/lib/accountingBridge.mjs`, `accountingOutbox.mjs`, `accountingPostingPolicy.mjs`, `accountingCutover.mjs`, `accountingOfflineSync.mjs`, `accountingBranding.mjs`; `docs/architecture/aide-accounting-*.md` | **Scaffolding only.** Pure libraries with tests. No runtime code posts through the outbox. The internal routes only manage tenants and users. |

The repository therefore has two competing plans: a native ledger and an external Bigcapital service. **This needs a decision from you** (see §6). This pass extends the native ledger, because it is the one that already posts in production.

---

## 2. Defects found in the audit and fixed in this pass

| # | Defect (evidence) | Impact | Fix in this pass |
|---|---|---|---|
| D1 | **POS sale committed, then posted outside the transaction** (`src/app/api/sales/route.ts`). A `postSale` failure was `console.error`-ed and the API still returned 201. | A completed sale could exist with no journal entry, silently. | Posting now runs **inside** the sale transaction. Failure rolls back the sale and returns **422** with the reason. |
| D2 | **Same defect in offline sync** (`src/app/api/sync/route.ts`, `handleSaleMutation`). | Offline sales could lose their ledger entry with no retry. | Posting runs inside the sync transaction. Failure is reported in `failed[]`, so the outbox keeps the item and retries. |
| D3 | **No database guard against duplicate postings.** `JournalEntry` had no unique source reference. | A retried request could double-post revenue or depreciation. | New nullable unique column `JournalEntry.idempotencyKey` (migration `20270102120000_accounting_posting_idempotency`). Sale, reversal and depreciation postings use stable keys; replays return the original entry. |
| D4 | **Concurrent entry-number race.** `generateEntryNumber` reads max+1 without a lock. | Two concurrent postings could collide on `(businessId, entryNumber)`. | `postEntry` takes `pg_advisory_xact_lock(hashtext(businessId))` for the life of its transaction. |
| D5 | **Depreciation non-atomic** (`src/lib/accounting/depreciation.ts`). Journal posted, then `DepreciationEntry` written separately. | A failed second write followed by a re-run would post the same month's expense twice. | Journal entry and schedule row commit in one transaction, with an idempotency key per asset-month. |
| D6 | **Invoice payments: race, no cap, float math** (`src/app/api/invoices/[id]/route.ts`). Read-then-write with no row lock; payment not capped at balance due (overpayment clamped to 0 while `amountPaid` exceeded total); amounts handled as JS numbers. | Concurrent payments could both apply; overpayments silently corrupted balances. | `SELECT … FOR UPDATE` on the invoice row; payment must be positive, ≤4 dp, and ≤ outstanding (else **409**); all arithmetic in `Prisma.Decimal`. |
| D7 | **Partial COA would break sales.** Posting to an account code missing from a tenant's chart would now fail a sale. | New failure mode introduced by D1/D2. | `ensureCoreAccounts()` seeds the core chart (1000, 1010, 1100, 2010, 4001, 5001) whenever any is missing, before the transaction opens. |

### Behaviour changes to be aware of

- A **POS sale now fails (422) when its journal entry cannot be posted**, for example when the sale's accounting period is closed. Before, the sale was saved and the ledger silently diverged. This is the intended fix, but the POS needs to show that error clearly.
- An **offline sale for a closed period will stay in the outbox** and keep failing until the period is reopened or the item is quarantined. Sync Health (Settings → Sync health) will surface it. Quarantine handling for this case still needs a product decision.
- **Invoice overpayments now return 409** instead of being accepted.

### Validation performed

- `npm test`: **372 / 372 pass** (357 existing + 15 new).
  - `scripts/tests/accounting-posting-core.test.mjs`: exact decimal arithmetic, rejection of float/over-precision input, balanced sale postings with VAT and COGS, payment-account fallback, VAT-less sales, tax > total rejection, unbalanced-entry detection, idempotency key format.
  - `scripts/tests/accounting-posting-atomicity.test.mjs`: source-level guards that POS and sync post with the transaction client, that postings are serialised and idempotent, that depreciation is atomic, that invoice payments lock and cap, and that the migration is additive.
- `tsc --noEmit`: **0 errors** against a generated Prisma client.
- `next lint` on all touched files: **clean**.

### Not validated (environment limits)

- **No live Postgres and no Prisma query engine** in the sandbox (the engine binary could not be downloaded). The generated client used for typechecking was produced with placeholder engines. The migration has **not** been applied, and the transactional code has **not** been executed against a database.
- Required before merge: apply the migration to a staging Neon branch, then run an end-to-end sale → journal → trial balance check, a concurrent-sale test, a forced-posting-failure test (sale must not persist), and a depreciation re-run test.

---

## 3. Feature matrix

Legend: ✅ implemented and covered by tests · ⚠️ implemented but incomplete or unreliable · ❌ missing · 🔧 needs architectural change

### 3.1 Accounting engine (spec §2)

| Capability | Status | Evidence / gap |
|---|---|---|
| Double-entry posting with balance check | ✅ (logic) | `postEntry` + `assertBalanced`; DB path not executed here. |
| Period lock on posting | ✅ | Rejects non-`OPEN` period in `postEntry`. Note: `seedChartOfAccounts` marks the 12 prior months `CLOSED` by default. |
| Journal reversal | ⚠️ | Original set to `REVERSED`, mirror entry created, idempotent per original. **No link field** between original and reversal, and no reversal reason. |
| Manual journal entries | ⚠️ | Approval-gated. The route's declared shape (`debitAccountCode`/`creditAccountCode`) doesn't match `postEntry` (`account`/`side`). Approval amount computed from `amount`. No attachment support. |
| Configurable COA, hierarchy, numbering | ❌ / ⚠️ | Flat `Account` (code, type, subType). **No parent/child hierarchy.** Codes are free text. |
| General ledger / trial balance / P&L / balance sheet / cash flow | ⚠️ | Derived from `JournalLine` (✅ source), but aggregation converts `Decimal` → JS `number` before summing, and `balanced` uses a float tolerance (`< 0.01`). Fix in Phase 2. |
| Opening balances | ❌ | No dedicated flow found. |
| Financial year / year-end close | ⚠️ | `yearEnd.ts` exists; not reviewed for reopening or audit trail. |
| Recurring journals | ❌ | No model. |
| Journal attachments | ❌ | No model. |
| Audit trail for posting | ⚠️ | `AuditEvent` model exists; posting paths do not write audit events. |
| Idempotent posting | ✅ (new) | `idempotencyKey` on sale, reversal, depreciation. Other paths (refunds, manual journals) are **not** keyed yet. |
| Unique source reference | ✅ (new, partial) | Unique key column exists, but only keyed paths use it. |
| Auto-posting on every financial transaction | ⚠️ | See §3.2 — most financial transactions still do not post. |

### 3.2 Posting coverage — "a transaction exists without its ledger entry"

| Transaction | Posts to GL? | Atomic with record? | Status |
|---|---|---|---|
| POS sale (web) | ✅ | ✅ (fixed) | ✅ |
| Offline sale (sync) | ✅ | ✅ (fixed) | ✅ |
| Refund | ✅ | ✅ (same tx) | ✅ (no idempotency key yet) |
| Depreciation | ✅ | ✅ (fixed) | ✅ |
| Year-end close | ✅ | — | ⚠️ |
| Manual journal | ✅ | ✅ | ⚠️ (shape mismatch) |
| **Customer invoice issue** (`invoices/route.ts`) | ❌ | — | ❌ Dr AR / Cr Revenue / Cr VAT not posted |
| **Customer payment against invoice** (`invoices/[id]`) | ❌ | — | ❌ Dr Cash / Cr AR not posted |
| **Customer payment on account** (`customers/[id]/pay`) | ❌ | — | ❌ only updates `Customer.balance` |
| **Supplier invoice / bill** (`supplier-invoices`) | ❌ | — | ❌ |
| **Supplier payment** (`supplier-payments`) | ❌ | — | ❌ only decrements `Supplier.balance` |
| **Purchase orders / goods received** (`purchase-orders`, `goods-received`) | ❌ | — | ❌ no receipt accrual (Dr Inventory / Cr GRNI) |
| **Stock adjustments** (`stock-adjustments`) | ❌ | — | ❌ inventory value not posted |
| **Stock transfers** (`inventory/transfers`) | ❌ | — | ❌ (correct as no-P&L, but not posted to branch inventory accounts) |
| **Expenses** | ❌ | — | ❌ no API route; one Android screen only |
| **Payroll** (`payroll`) | ❌ | — | ❌ |
| Bank charges, transfers, interest | ❌ | — | ❌ no bank-account model |
| Fixed asset acquisition / disposal / transfer | ❌ / ⚠️ | — | ⚠️ acquisition stored; no acquisition posting found; no disposal or transfer |
| Tax (VAT) on invoices | ❌ | — | ❌ only sales post VAT |
| Credit notes / refunds on invoices | ❌ | — | ❌ no model |

**This is the largest gap.** Most financial records can still be created without accounting entries. Phase 1 closed the POS, sync and depreciation paths; the rest are listed in §4.

### 3.3 Accounts receivable

| Capability | Status | Evidence / gap |
|---|---|---|
| Invoice statuses | ⚠️ | Statuses exist (`PAID`, `PARTIALLY_PAID`, `CANCELLED`, `WRITTEN_OFF`, …). Approval and sent/overdue workflow not verified. |
| Partial payments & allocations | ⚠️ | `PaymentAllocation` model; payment is now locked, capped and decimal-safe (fixed). Not posted to GL. |
| Credit notes | ❌ | No model. |
| Refunds on invoices | ❌ | Refunds are sale-based only. |
| Customer statements / ageing | ⚠️ | `ar.ts` ageing and statement read **operational invoice tables**, not the ledger. They cannot reconcile with account 1200 until invoices post. |
| Opening balances | ❌ | — |
| Credit limits | ⚠️ | `Customer.creditLimit` stored; **not enforced** on any write path. |
| Recurring invoices, templates, attachments | ❌ | — |
| Customer-specific pricing, discounts | ⚠️ | Price books exist (`PriceBook`); discount per invoice line not verified. |
| Reminders / overdue notifications | ❌ | Notifications exist; no AR-specific triggers found. |
| Bad debt provision / write-off | ❌ | Status value only; no posting. |

### 3.4 Accounts payable

| Capability | Status | Evidence / gap |
|---|---|---|
| Supplier bills | ⚠️ | Model and routes exist; no GL posting; duplicate detection limited to exact `(businessId, invoiceNumber)` unique. |
| Supplier payments | ⚠️ | Balance decrement only; no GL posting; no allocation to bills found. |
| Purchase order → GRN → bill → payment | ⚠️ | Models exist; **no accrual posting at any step**. |
| Supplier credit notes / refunds | ❌ | — |
| Ageing / statements | ⚠️ | `ap.ts` reads operational tables; not ledger-reconciled. |
| Payment approval limits | ⚠️ | Approval engine exists (`gateRequest`, 9 call sites); supplier payment route coverage not verified. |
| Separation of duties | ⚠️ | Approval groups/delegations exist; enforcement on payments not verified. |

### 3.5 Banking and cash

| Capability | Status | Evidence / gap |
|---|---|---|
| Bank accounts (multiple, cash, M-Pesa) | ❌ | No bank-account model. Cash/Mobile Money are fixed accounts 1000/1010. |
| Statement import (CSV etc.) | ❌ | — |
| Reconciliation logic | ✅ (pure library) | `bankReconciliation.mjs` + tests. Not connected to real bank lines (none exist). |
| M-Pesa settlement / reconciliation | ❌ | M-Pesa is used for **platform billing** checkout only. No POS settlement reconciliation. |
| Transfers, deposits, withdrawals | ❌ | — |
| Cash position / forecasting | ❌ | — |

### 3.6 Financial reporting (spec §6)

| Report | Status |
|---|---|
| Profit & loss, balance sheet, cash flow, trial balance | ⚠️ exists; float aggregation (Phase 2 fix). |
| General ledger, journal report | ⚠️ journal list exists; no GL drill-down verified. |
| AR / AP ageing, customer / supplier statements | ⚠️ exist; **not ledger-reconciled**. |
| Sales report | ⚠️ (`reports/*`) — not reviewed in depth. |
| Purchase, expense, COGS, tax/VAT summary | ⚠️ VAT summary exists (`statements/vat`); purchase/expense reports ❌. |
| Inventory valuation | ✅ weighted average (`valuation.ts`) — **FIFO not implemented**. Not reconciled to account 1100. |
| Fixed asset register, depreciation report | ⚠️ exist; declining-balance depreciation ❌. |
| Bank reconciliation report | ⚠️ panel exists; no bank data. |
| Statement of changes in equity | ❌ |
| Branch / department drill-down, PDF/Excel/CSV export | ⚠️ PDF-related code appears in 9 files (export formats not verified end-to-end); branch-level consolidated reporting not found. |
| Report permissions | ⚠️ not verified. |

### 3.7 Tax and Kenya compliance (spec §7)

| Capability | Status |
|---|---|
| Business tax rate | ✅ configurable (`Business.taxRate`) — sales math currently in JS floats (see §3.9). |
| VAT on sales (output VAT) | ✅ posted to 2010 for POS/sync sales. |
| VAT on purchases (input VAT), VAT adjustments | ❌ |
| Zero-rated / exempt supplies | ❌ |
| Withholding tax / WHVAT | ❌ |
| KRA PIN records | ⚠️ partial fields only; not verified. |
| Tax invoice requirements, tax credit notes | ❌ |
| eTIMS | ❌ **Do not claim compliance.** Nothing implemented; requires KRA integration and certification. |

### 3.8 Fixed assets (spec §8)

| Capability | Status |
|---|---|
| Register, straight-line depreciation, monthly journals | ✅ (tests in `depreciation.test.mjs`); now atomic and idempotent (fixed). |
| Declining-balance depreciation | ❌ |
| Disposal, transfer, revaluation, impairment | ❌ |
| Asset categories, book-value history | ⚠️ |

### 3.9 Inventory accounting (spec §9)

| Capability | Status |
|---|---|
| Stock movement ledger | ✅ (`inventoryLedger*`, tests). |
| Weighted-average valuation | ⚠️ exists; not reconciled to GL 1100. |
| FIFO | ❌ |
| COGS on sale | ✅ posted (5001 / 1100). |
| Adjustments, write-offs, damaged stock, returns | ❌ no GL posting. |
| Landed cost | ❌ (3 references, no model). |
| Purchase cost tracking | ⚠️ `GoodsReceivedLine.unitCost` exists; not posted. |

### 3.10 Business CRM (spec §10)

| Capability | Status |
|---|---|
| Customer profiles, contacts, addresses, groups, tags | ⚠️ customer profile exists; multiple contacts/addresses/groups/tags not found as models. |
| Interaction / communication history | ❌ |
| Leads, opportunities, pipeline, stages, conversion | ❌ (no models). |
| Tasks, calls, meetings, reminders | ❌ |
| Supplier CRM (ratings, performance, documents) | ❌ |
| CRM automation | ❌ |

### 3.11 Budgeting (spec §13), multi-currency (spec §14), AI insights (spec §11)

| Area | Status |
|---|---|
| Budgets (annual/monthly/department/branch) | ❌ (one stray reference, no model) |
| Multi-currency (base currency, FX rates, revaluation) | ❌ (`currency` field on `Account`/`Business` only) |
| AI insights, forecasting, anomaly detection | ❌ — any future implementation must expose its data, periods and must not post entries. |

### 3.12 Multi-branch and multi-entity (spec §12)

| Capability | Status |
|---|---|
| Organisations, branches (Warehouse, Terminal, CashDrawer), departments | ✅ models exist. |
| Role-based branch access | ⚠️ membership-scoped; branch-scoped permissions not verified. |
| Branch-level ledger / bank accounts / reports | ❌ the ledger and accounts are per **business**, not per branch. |
| Inter-branch transfers with accounting | ❌ |
| Legal-entity separation and consolidation | ❌ |

### 3.13 Security, approvals and audit (spec §15)

| Capability | Status |
|---|---|
| Role-based permissions (`rbac`, `Permission.*`) | ✅ used on accounting routes. |
| Approval policies, requests, decisions, delegation | ✅ engine exists; journal approval wired; others partial. |
| Separation of duties | ⚠️ not verified. |
| Immutable posted records | ⚠️ status transitions only; no DB trigger preventing UPDATE of posted lines. |
| Audit events | ⚠️ model exists; posting paths do not write. |
| Never hard-delete posted financial records | ⚠️ not verified across all routes. |
| Tenant isolation | ✅ enforced by `requireBusiness` + business filters on accounting queries (spot-checked). |

### 3.14 Database & money handling (spec §17)

| Capability | Status |
|---|---|
| Decimal storage for money | ✅ `Decimal(19,4)` across financial models. |
| Decimal arithmetic in code | ⚠️ **Partial.** Fixed in posting core, depreciation and invoice payments. **Still float:** sales totals and cost in `sales/route.ts` and `sync/route.ts` (`price * quantity`), invoice creation (`invoices/route.ts`), statements aggregation, VAT calculation, AR/AP ageing. |
| Unique transaction references | ⚠️ partial (idempotency key, new). |
| Idempotency keys on API writes | ❌ only ledger posting. |
| Pagination on reports | ⚠️ not verified. |
| Background jobs for heavy reports | ❌ |

---

## 4. Phase plan (remaining work)

The spec asks for controlled phases. This pass completed the **Phase 1 critical defects** listed in §2. Remaining work, in order:

**Phase 1 — finish accounting integrity** (next)
1. Post **invoice issue** (Dr 1200 AR / Cr 4001 revenue / Cr 2010 VAT) and **invoice payment** (Dr cash-or-MM / Cr 1200) inside their transactions, keyed `invoice:<id>` and `payment:<id>`.
2. Post **supplier bill** (Dr 5001/1100/expense / Cr 2000) and **supplier payment** (Dr 2000 / Cr bank) atomically.
3. Post **customer/supplier payments on account** through the same path.
4. Convert **sales and invoice money math** to `Prisma.Decimal` (removes float `price * quantity`).
5. Convert **statements** aggregation to `Decimal`; replace the float tolerance with an exact zero check.
6. Add an **idempotency key** to refunds and manual journals; add a link from reversal to original.
7. Add a **reconciliation job** that compares `sales`, `invoices`, `supplier invoices`, and `Depreciation` totals to ledger totals and reports variance.
8. Decide behaviour for **offline sales rejected by a closed period** (quarantine vs. period override by an authorised user).

**Phase 2 — core accounting:** hierarchical COA and numbering, opening balances, period close/reopen with audit trail, AR/AP ageing from ledger-linked sub-ledgers, credit notes, customer credit-limit enforcement, customer/supplier statements from the ledger.

**Phase 3 — banking and inventory accounting:** bank-account model (multiple accounts, M-Pesa Till/PayBill/settlement), statement import and matching, FIFO option, GRN accrual, stock adjustment/write-off/transfer posting, landed cost.

**Phase 4 — advanced:** fixed-asset disposal/transfer/revaluation/impairment and declining-balance, budgets, multi-currency with realised/unrealised FX, recurring journals and invoices, attachments.

**Phase 5 — CRM:** contacts/addresses/groups/tags, interactions, leads, opportunities, pipeline, tasks and reminders, supplier CRM, automation.

**Phase 6 — Kenya compliance and intelligence:** input/output VAT with zero-rated and exempt classes, withholding tax, credit-note tax treatment, eTIMS (only after KRA integration and certification are verified), AI insights that expose their data and never post.

---

## 5. Required decisions before Phase 2

1. **Native ledger vs Bigcapital.** The repo contains a plan (`aide-accounting-*.md`) to run Bigcapital as an external service, and an outbox/bridge library that nothing calls. This pass extended the native ledger. Choose one. If Bigcapital stays, the outbox must be wired into posting, and the native ledger becomes a mirror.
2. **Posting policy for invoices:** revenue recognised on issue (accrual, as proposed above) or on payment (cash basis). This changes reported profit.
3. **Closed-period behaviour** for offline sales and for back-dated invoices.
4. **Approval thresholds** for supplier payments and journals (amounts, roles, separation of duties).
5. **eTIMS:** credentials and certification path with KRA, before any compliance claim.

---

## 6. Summary for reviewers

- Fixed: POS and offline sales could persist without journal entries; depreciation could double-post; invoice payments could race and over-apply; the ledger had no duplicate guard.
- Not fixed: most financial transactions still don't post to the ledger (invoices, supplier bills, payments, purchases, stock adjustments, payroll, expenses). Reports built on operational tables therefore won't reconcile to the ledger yet.
- Unverified: all database-level behaviour (needs staging Neon run), because no database or Prisma engine is available in this sandbox.
