# Aide financial feature matrix (2027-01-02)

Status key: **Exists** = code present and covered by tests; **Partial** = code present with known gaps; **Missing** = no code; **Unverified** = code present, not exercised against a database. "Exists" does not mean production-ready. Source of truth for each row is the audit in `aide-accounting-audit.md` plus the Phase 1 commit `e197ef0`.

| Area | Status | Notes |
|---|---|---|
| Double-entry journal, balance check | Partial | `assertBalanced` in posting path. Statements tolerance is 0.01 rather than exact. |
| Chart of accounts | Partial | Codes fixed in `postingCore`/`postSale`. Not configurable per tenant. Native cash 1000 vs the conflicting policy chart (1010). |
| General ledger and trial balance | Partial | Built from `journalLine` in `statements.ts`. Unverified at runtime. |
| Posting idempotency | Partial (Phase 1) | `JournalEntry.idempotencyKey` unique, advisory lock per business. Migration not applied. |
| Atomic sale posting | Partial (Phase 1) | Sales and sync roll back with the journal. Invoices, bills, payments, POs, GRNs, stock, transfers: Missing. |
| Invoice receipts (cash basis) | Implemented, unverified | Receipt posts Dr cash / Cr revenue + VAT in the payment transaction (`invoice_payment:<id>`). Cumulative VAT split. 422 and rollback on failure. |
| Customer receipts not tied to an invoice | Implemented, unverified | Dr cash / Cr `2200` Customer Deposits. |
| Deposit application to invoices | Implemented, unverified | `POST /api/invoices/[id]/apply-deposit`. Releases 2200, recognises revenue and VAT. |
| Receipt reversal | Implemented, unverified | `POST .../payments/[paymentId]/reverse`. Mirror journal; receipt kept and marked. Requires `REFUND_CREATE` and a reason. |
| Back-dated receipts and closed-period routing | Implemented, unverified | `receivedOn` on receipts. Approval returns 202; approved replay posts. Reason codes on journals. |
| Manual PAID status / cancel with receipts | Blocked | `PATCH` returns 409 for PAID, and for CANCELLED when receipts exist. |
| Historic unposted receipts | Partial | `GET/POST /api/accounting/receipts/unposted`. Posts only open-period items on their original date. Closed-period and deposit-affected items are manual. |
| Reversals | Partial | Reversal uses `reversal:<id>` key. No reversal link field on `JournalEntry`. |
| Period locks | Implemented, unverified | Posting keys periods on the Nairobi calendar (`nairobiPeriod`). Payroll and statements readers still use UTC. |
| Approvals and separation of duties | Exists | `ApprovalPolicy`, `gateAction`, `executeApproval`. Only STOCK_ADJUSTMENT and replay have executors. |
| Offline sync sales | Partial | Routed on the device event time (closed-period rules). Approval hold for offline sales is not built: such a sale fails with a named error and is not persisted. |
| Outbox and retry for posting | Partial | `LedgerOutboxEvent` schema added (unapplied, unused by the native path). Worker Missing. Older `accountingOutbox.mjs` is on no runtime path. |
| AR: invoice statuses, partial payments | Partial | Status and payments exist. Receipts now post to the GL. AR report still reads operational tables. Under cash basis there is no GL AR. |
| AR: allocations, credit notes, refunds | Missing / Partial | Refunds route exists. Credit notes and allocations Missing. |
| AR: statements, ageing, credit limits | Partial / Missing | Ageing exists from operational tables. Credit limits not enforced on any write path. |
| AR: recurring invoices, write-offs | Missing | |
| AP: bills, payments, PO→GRN→bill→approval→payment→bank-rec | Partial / Missing | Supplier payments route exists. Bills do not post to GL. GRN and bank-rec workflow not end-to-end. Duplicate detection Missing. |
| Banking: statement import, matching, reconciliation | Partial | `bankReconciliation.mjs` present, not audited. Statement import Missing. |
| M-Pesa Till/PayBill/settlement | Unverified | Not audited in this pass. |
| Financial reports (21 mandatory) | Partial / Unverified | The 21-item list was not supplied in this session, so the inventory is incomplete. Drill-down and CSV/Excel/PDF not verified. |
| Kenyan VAT / WHT / KRA PIN | Partial | Tax rates are partly hardcoded. Must move to configuration. No compliance claim. |
| eTIMS | Skeleton only | `src/lib/etims/`. Not compliant. See `etims-skeleton.md`. |
| Fixed assets: straight-line | Exists | `depreciationCore.mjs`; posting now transactional (Phase 1). |
| Fixed assets: declining balance, disposal, revaluation, impairment | Missing | Declining balance absent from `depreciationCore.mjs`. |
| Inventory: weighted average | Exists | `valuation.ts`. |
| Inventory: FIFO, COGS, write-offs, landed costs | Missing | Landed cost module in Bigcapital EE is off-limits. |
| CRM: customers | Exists | Basic. |
| CRM: leads, opportunities, pipeline, activities, supplier CRM, automation | Missing | |
| AI insights | Unverified | Not audited. Must stay read-only. |
| Multi-branch / multi-entity isolation | Partial | Business-scoped queries. Consolidated-report branch logic absent. Tenant-isolation tests for financial routes not yet written. |
| Budgets | Unverified | Not audited. |
| Multi-currency, FX realized/unrealized, revaluation | Missing / Unverified | Schema references exist. Not audited. |
| RBAC and separation of duties | Exists | `rbac.ts` permissions and approval separation. |
| Immutable audit | Partial | Audit logging exists. Not verified as immutable. |
| Payroll posting | Missing | |
| Bigcapital integration | Paused | Native ledger is the system of record (decision reversed). See `accounting-decisions.md` §1 and §7. |
| Expenses API | Missing | Approval action type exists. No route. |

## Phase status
- Cash-basis receipts, customer receipts, deposits, reversal, closed-period routing, Nairobi periods: implemented 2027-01-02. Unverified against a database.
- Not built from the full spec: see `accounting-decisions.md` §8.
- Phase 1 (integrity): committed `e197ef0`. Needs a database run to verify.
- Closed-period routing, outbox schema, eTIMS skeleton: added in this pass. Not wired to routes.
- Phases 2–6: not started.
