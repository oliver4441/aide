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
`PATCH /api/invoices/[id]` refuses `status: "PAID"` (409), because only a receipt may make an invoice paid. It also refuses `CANCELLED` while the invoice has receipts (409), so posted revenue cannot sit behind a cancelled invoice. `WRITTEN_OFF` is allowed and has no GL effect under cash basis.

## 5. Closed-period rules — decided that they are separate; defaults chosen; implemented and wired
| Case | Reason code | Approval action | Default |
|---|---|---|---|
| Offline sale synced into a closed period | `OFFLINE_SALE_CLOSED_PERIOD` | `OFFLINE_SALE_CLOSED_PERIOD` | Auto-post to the current open period when amount ≤ KES 50,000 and age ≤ 7 days. Otherwise approval. |
| Back-dated invoice receipt into a closed period | `BACKDATED_INVOICE_CLOSED_PERIOD` | `BACKDATED_INVOICE_CLOSED_PERIOD` | Always approval (threshold KES 0). Older than 31 days is rejected. |
| Any event while the current period is closed | none | none | Rejected, before any approval is requested. |
| Online event in a closed period | none | none | Rejected. |

- Period keys use the Nairobi calendar (EAT, UTC+3). `postEntry` now uses `nairobiPeriod` (previously UTC; see §8).
- Thresholds are configurable per business through `Business.closedPeriodPolicy` (JSON, validated by `mergeClosedPeriodPolicy`; bad values are refused, not loosened). `ApprovalPolicy` rows exist for both action types with no amount threshold, so the gate always finds a policy.
- **Invoice receipts** (`POST /api/invoices/[id]/pay`) accept `receivedOn` (back-dating). Approval-required receipts return `202` with a request. Nothing is written until the request is approved. Approval replays the original request through the existing `executeApproval` path. A replayed request is allowed through routing only because it was approved.
- **Offline sales** (`POST /api/sync`) route on the device's own `createdAt`. Open periods post on the event date. Closed periods post to the current period with a reason code, or fail with a named error. Held sales are never persisted. See §8 for the open approval-hold gap.
- Pure routing is tested in `scripts/tests/closed-period-policy.test.mjs`. Wiring is checked in `scripts/tests/receipts-reversal-deposits.test.mjs`.


Offline-sale approval hold (implemented): a sale that needs closed-period approval writes nothing. `/api/sync` returns `APPROVAL_PENDING:<requestId>` in `failed[]` and the device keeps it queued. Approval replays the one held mutation through the `/api/sync` route (`replayHandler`). A retry reuses the existing approval. A rejected approval returns `APPROVAL_REJECTED` (terminal).

## 6. Approval and separation of duties — existing engine reused
`ApprovalPolicy`, `gateAction`, and `executeApproval` already provide thresholds, minimum approvals, and requester/approver separation. The two new action types plug into them. Nothing is posted by AI.

## 7. Bigcapital adapter — paused (superseded by section 1)
Retained for reference only. Not built.
- Licence: Bigcapital is AGPL-3.0. Any integration needs legal review first.
- Do not depend on `packages/server/src/modules/EE/*`. It has no licence file in the pinned source.

## 8. Open items and limitations (after this pass)

**Resolved in this pass**
- Period cut-off: posting now uses the Nairobi calendar (`nairobiPeriod`). **This changes which period a posting lands in for receipts between 00:00 and 03:00 EAT on the 1st of a month.** Existing entries are not moved.
- Historic receipts: `GET/POST /api/accounting/receipts/unposted`. GET is a read-only plan. POST posts only receipts whose period is open, on their original date. Closed-period and deposit-affected items are returned as `manual`.
- Deposit application to invoices: `POST /api/invoices/[id]/apply-deposit`. Releases 2200 and recognises revenue and VAT. It serialises on the invoice and customer rows, checks the deposit's remaining balance, and does not change the customer balance a second time.
- Receipt reversal: `POST /api/invoices/[id]/payments/[paymentId]/reverse`. Requires `REFUND_CREATE` and a reason. It posts a mirror journal, marks the receipt reversed, and restores the invoice and customer balances. It refuses receipts that were never posted.
- Cancelling an invoice that has receipts is refused (409). Reverse the receipts first. Write-off carries no GL effect under cash basis, because revenue was never recognised, and it is allowed.
- Offline sales route on the device's event time. They were previously posted to the current period with no closed-period rule.
- `closedPeriodPolicy` validation, and the ordering fix: a closed current period rejects before approval.

**Still open**
- **Offline-sale approval hold is not built.** A sale that needs approval fails with a named error and is not persisted. It stays queued on the device. No approval request is created for it, so it will not release by itself. This needs a design for batch replay, and is a gap.
- **Approval flows are unverified end to end.** The replay path is existing code and is not exercised against a database here.
- **Historic `REQUIRE_APPROVAL` and `REJECT` receipts** must be handled by hand through the journal flow, with the original date and a reason code. The backfill deliberately does not post them.
- **Cash-basis VAT treatment** needs a tax adviser's confirmation. No compliance claim is made.
- **Statements, payroll, and other period readers** still use UTC in places (`src/app/api/payroll/route.ts` and the statements reader). Audit each before changing it.
- **Unverified at runtime.** No Postgres with the Prisma engine is available. Migrations were checked on PGlite against stand-in tables, not the full chain. The repository's full chain cannot be replayed from empty: `20261127000000_aide03_role_templates` references a `Terminal` table that no migration creates. That predates this work.
- **Build:** `next build` exits 0. It logs a `PrismaClientInitializationError` during prerender, because the query engine cannot be downloaded in this sandbox.
- **Not built (from the full spec):** credit notes, AR allocations, bad-debt write-off as a GL event, AP workflow (PO→GRN→bill→approval→payment→bank rec), FIFO and landed cost, CRM, multi-currency and FX revaluation, declining-balance depreciation and asset disposal, bank statement import, budgets, and AI insights. None of these is claimed as done.
