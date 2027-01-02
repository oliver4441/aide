# Aide financial feature matrix (2027-01-02)

Status key: **Exists** = code present and covered by tests; **Partial** = code present with known gaps; **Missing** = no code; **Unverified** = code present, not exercised against a database. "Exists" does not mean production-ready. Source of truth for each row is the audit in `aide-accounting-audit.md` plus the Phase 1 commit `e197ef0`.

| Area | Status | Notes |
|---|---|---|
| Double-entry journal, balance check | Partial | `assertBalanced` in posting path. Statements tolerance is 0.01 rather than exact. |
| Chart of accounts | Partial | Codes fixed in `postingCore`/`postSale`. Not configurable per tenant. Native cash 1000 vs the conflicting policy chart (1010). |
| General ledger and trial balance | Partial | Built from `journalLine` in `statements.ts`. Unverified at runtime. |
| Posting idempotency | Partial (Phase 1) | `JournalEntry.idempotencyKey` unique, advisory lock per business. Migration not applied. |
| Atomic sale posting | Partial (Phase 1) | Sales and sync roll back with the journal. Invoices, bills, payments, POs, GRNs, stock, transfers: Missing. |
| Invoice payments | Partial (Phase 1) | Row-locked, capped at balance, Decimal math. **No journal entry.** |
| Reversals | Partial | Reversal uses `reversal:<id>` key. No reversal link field on `JournalEntry`. |
| Period locks | Partial | Exists. Uses UTC month, not Nairobi. Closed-period routing is designed and tested in `closedPeriodPolicy.mjs`, not wired. |
| Approvals and separation of duties | Exists | `ApprovalPolicy`, `gateAction`, `executeApproval`. Only STOCK_ADJUSTMENT and replay have executors. |
| Outbox and retry for posting | Partial | `LedgerOutboxEvent` schema added (unapplied). Worker Missing. Older `accountingOutbox.mjs` is on no runtime path. |
| AR: invoice statuses, partial payments | Partial | Status and payments exist. AR report reads operational tables, not the ledger. |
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
| Bigcapital integration | Design only | See `accounting-decisions.md` §6. AGPL review pending. |
| Expenses API | Missing | Approval action type exists. No route. |

## Phase status
- Phase 1 (integrity): committed `e197ef0`. Needs a database run to verify.
- Closed-period routing, outbox schema, eTIMS skeleton: added in this pass. Not wired to routes.
- Phases 2–6: not started.
