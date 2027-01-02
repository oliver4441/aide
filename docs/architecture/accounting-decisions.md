# Accounting decisions (updated 2027-01-02)

Status key: **decided** = confirmed by the user; **chosen** = assistant default, documented and configurable; **implemented** = code exists and is unit-tested; **unverified** = not run against a database; **pending** = not yet built.

## 1. System of record: Aide native ledger — decided (reverses the earlier Bigcapital decision)
The earlier decision (2027-01-02, morning) made Bigcapital the system of record. The user reversed it later the same day. The native Aide ledger (`JournalEntry` / `JournalLine`) is the system of record for every tenant.

- `Business.ledgerProvider` stays in the schema. Only `NATIVE` is supported. It is not removed, to keep the migration reversible.
- The Bigcapital adapter design (section 6) is paused. No Bigcapital code is written.
- `LedgerOutboxEvent` (migration `20270102140000_ledger_provider_outbox`) was added for the Bigcapital path. It is unused by the native path. It is kept because it is additive and may serve a later external-sync need. Removing it is a separate decision.

## 2. Revenue recognition: cash basis — decided, implemented (unverified against a database)
- Issuing an invoice creates **no** GL entry.
- Each receipt against an invoice posts in the same transaction as the payment row:
  - Dr cash/bank (`1000` Cash for CASH/CARD/OTHER; `1010` Mobile Money for MOBILE_MONEY)
  - Cr `4001` Sales Revenue for the net part
  - Cr `2010` VAT Payable for the VAT part, when the invoice has tax
- The VAT part of each receipt is `floor(tax × paidAfter / total) − floor(tax × priorPaid / total)`. This cumulative rounding makes receipts sum exactly to the invoice tax and revenue, with no drift. Tests: `scripts/tests/invoice-cash-basis-posting.test.mjs`.
- Idempotency key: `invoice_payment:<PaymentAllocation.id>`.
- Posting failure: the payment and the invoice balance change roll back. The route returns 422.
- Back-dating an invoice therefore changes AR ageing only. The GL effect comes from the receipt.

**Open tax question (not decided here):** whether cash-basis VAT on receipts matches KRA's treatment for this business. This must be confirmed by a tax adviser. The implementation follows the user's cash-basis instruction and makes no compliance claim.

## 3. General customer receipts (not tied to an invoice) — implemented (unverified)
- `POST /api/customers/[id]/pay` posts Dr cash/bank, Cr `2200` Customer Deposits. No revenue is recognised.
- `2200` is added to the standard chart and to the core-account list. `ensureCoreAccounts` creates it for existing tenants on the next sale or receipt. The change is additive.
- **Not implemented:** applying a deposit to an invoice (Dr 2200, Cr revenue/VAT). Until that exists, deposits accumulate in 2200.
- The amount is now validated as a Decimal with at most 4 dp (was float).

## 4. Manual invoice status — implemented
`PATCH /api/invoices/[id]` refuses `status: "PAID"` with 409. The only route to PAID is recording a receipt, so every paid invoice has a posted receipt. This is a behaviour change, and it is documented here.

## 5. Closed-period rules — decided that they are separate; defaults chosen; routing implemented (not wired)
| Case | Reason code | Approval action | Default |
|---|---|---|---|
| Offline sale synced into a closed period | `OFFLINE_SALE_CLOSED_PERIOD` | `OFFLINE_SALE_CLOSED_PERIOD` | Auto-post to the current open period when amount ≤ KES 50,000 and age ≤ 7 days. Otherwise approval. |
| Back-dated invoice/receipt into a closed period | `BACKDATED_INVOICE_CLOSED_PERIOD` | `BACKDATED_INVOICE_CLOSED_PERIOD` | Always approval (threshold KES 0). Older than 31 days is rejected. |
| Online event in a closed period | none | none | Rejected. |

- Period keys use the Nairobi calendar (EAT, UTC+3).
- Thresholds are configurable per business through `ApprovalPolicy.threshold`. The defaults live in `src/lib/accounting/closedPeriodPolicy.mjs`. The two thresholds are independent.
- `routeLedgerEvent` is pure and tested (`scripts/tests/closed-period-policy.test.mjs`). **It is not yet called by the invoice-receipt route.** Receipts currently post to the event date, and `postEntry` rejects closed periods outright. Wiring it in is the next step.

## 6. Approval and separation of duties — existing engine reused
`ApprovalPolicy`, `gateAction`, and `executeApproval` already provide thresholds, minimum approvals, and requester/approver separation. The two new action types plug into them. Nothing is posted by AI.

## 7. Bigcapital adapter — paused (superseded by section 1)
Retained for reference only. Not built.
- Licence: Bigcapital is AGPL-3.0. Any integration needs legal review first.
- Do not depend on `packages/server/src/modules/EE/*`. It has no licence file in the pinned source.

## 8. Known limitations and open items
- **Unverified at runtime.** No Postgres with the Prisma engine is available. The invoice route, customer route, and the new posting code are covered by pure tests and static guards, not by DB integration tests.
- **Migrations.** `20270102120000_accounting_posting_idempotency` and `20270102140000_ledger_provider_outbox` were applied to a minimal schema in PGlite, a real Postgres engine, and behaved correctly. The repository's full migration chain cannot be replayed from empty: `20261127000000_aide03_role_templates` references a `Terminal` table that no migration creates. That predates this work, and the chain relies on a baseline (`20261119034407_full_schema_baseline`) and/or `db push`.
- **Period key is UTC.** `postEntry` checks `accountingPeriod` by UTC year and month. Nairobi is UTC+3, so a receipt between 00:00 and 03:00 EAT on the 1st lands in the previous month's period. This is a real cut-off error. It is **not fixed here**, because changing it changes the period of every posting. Fixing it requires a documented decision and a test.
- **Historic receipts are unposted.** Receipts recorded before this change have no journal entries. Run `docs/architecture/queries/unposted-receipts.sql` (read-only) to list them. They must not be auto-backfilled. Each needs a decision about its period.
- **Customer deposit application** is not implemented (section 3).
- **Cancelled or written-off invoices with receipts** have no reversal flow. Cancelling after a receipt leaves the receipt posted.
- **Payroll, expense, and other sources** are outside this change.
