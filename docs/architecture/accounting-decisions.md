# Accounting decisions (2027-01-02)

Status key: **decided** = user-confirmed; **chosen** = assistant default, documented and configurable; **pending** = not yet implemented.

## 1. System of record: Bigcapital — decided
Bigcapital is the accounting system of record for tenants marked `ledgerProvider = BIGCAPITAL`. Aide's native engine stays in place for `NATIVE` tenants until cutover. No existing module is deleted.

## 2. Revenue recognition: cash basis — decided
Invoice revenue is recognised when a payment is received. Issuing an invoice creates no GL entry. Back-dating an invoice therefore changes AR ageing only. The GL effect comes from the receipt, and the receipt's post date is governed by the closed-period rules in section 3.

## 3. Closed-period rules — decided that they are separate; defaults chosen
Two separate reason codes and approval action types keep the cases distinguishable in the ledger, audit trail, and approvals queue.

| Case | Reason code | Approval action | Default |
|---|---|---|---|
| Offline sale synced into a closed period | `OFFLINE_SALE_CLOSED_PERIOD` | `OFFLINE_SALE_CLOSED_PERIOD` | Auto-post to the current open period when amount ≤ KES 50,000 and age ≤ 7 days. Otherwise approval. |
| Back-dated invoice/receipt into a closed period | `BACKDATED_INVOICE_CLOSED_PERIOD` | `BACKDATED_INVOICE_CLOSED_PERIOD` | Always approval (threshold KES 0). Older than 31 days is rejected. |
| Online event in a closed period | none | none | Rejected. |

Rules:
- Period keys use the Nairobi calendar (EAT, UTC+3), not UTC.
- The original event date is kept on the ledger event. Posting to the current period never rewrites the original date.
- Thresholds are configurable per business through `ApprovalPolicy` (`threshold`) and the defaults in `src/lib/accounting/closedPeriodPolicy.mjs`. The two thresholds are independent.
- Implemented as a pure function with tests (`scripts/tests/closed-period-policy.test.mjs`). Not yet wired into a posting route.

## 4. Approval and separation of duties — existing engine reused
`ApprovalPolicy`, `gateAction`, and `executeApproval` already provide thresholds, minimum approvals, and requester/approver separation. The two new action types plug into them. Approved events are released from the outbox by the worker. Nothing is posted by AI.

## 5. Ledger outbox — schema added, worker pending
`LedgerOutboxEvent` (migration `20270102140000_ledger_provider_outbox`, additive, not applied) is written in the same transaction as the business record. Its unique `idempotencyKey` prevents duplicate delivery. Status flow: `GATE_PENDING → PENDING/AWAITING_APPROVAL → PROCESSING → DELIVERED | REJECTED | DEAD_LETTER`. No worker exists yet.

## 6. Bigcapital adapter design — pending, unverified against a running instance
- Auth: API key as `Authorization: Bearer <key>`, tenant via `organization-id` header. Keys stored encrypted per tenant. Never in code.
- Receipts: create the sale invoice in Bigcapital, then `POST /payments-received` with `depositAccountId` from `ledgerAccountMap.cash` or `.mobileMoney` and entries linking `invoiceId`.
- Cash sales without an invoice: `POST /manual-journals` with `basis: "cash"`. Bigcapital manual journals have no approval step, so Aide's gate must run first.
- Amounts: Aide stores integer minor units. Bigcapital takes decimal numbers, so the conversion is explicit and tested at the boundary.
- Idempotency: the pinned source shows no client-supplied idempotency key on these endpoints. Retries must first look up by `reference` (the Aide `idempotencyKey`) before re-sending. **Unverified.**
- Licence: Bigcapital is AGPL-3.0. Calling its HTTP API from a separate service is not a code copy, but this needs legal review before production. **Pending.**
- Do not depend on `packages/server/src/modules/EE/*`. Those modules have no licence file in the pinned source.
- Dual posting guard: routes that post natively must refuse to run for `BIGCAPITAL` tenants.

## 7. Known limitations
- No database was available. Migrations are unapplied and unverified at runtime.
- Prisma engines could not be downloaded, so DB-backed tests are not run.
