-- Ledger provider cutover + transactional outbox for Bigcapital.
-- Additive only. Default provider is NATIVE, so existing tenants are unaffected.
-- Rollback: set "ledgerProvider" back to 'NATIVE' (no data loss), then
--   DROP TABLE "LedgerOutboxEvent"; DROP TYPE "LedgerEventStatus";
--   ALTER TABLE "Business" DROP COLUMN "ledgerProvider", DROP COLUMN "ledgerAccountMap", DROP COLUMN "bigcapitalOrgId";
-- Postgres cannot drop enum values; the two ApprovalActionType values are left in place on rollback.

ALTER TYPE "ApprovalActionType" ADD VALUE IF NOT EXISTS 'OFFLINE_SALE_CLOSED_PERIOD';
ALTER TYPE "ApprovalActionType" ADD VALUE IF NOT EXISTS 'BACKDATED_INVOICE_CLOSED_PERIOD';

ALTER TABLE "Business"
  ADD COLUMN "ledgerProvider" TEXT NOT NULL DEFAULT 'NATIVE',
  ADD COLUMN "ledgerAccountMap" JSONB,
  ADD COLUMN "bigcapitalOrgId" TEXT;

CREATE TYPE "LedgerEventStatus" AS ENUM (
  'GATE_PENDING', 'PENDING', 'AWAITING_APPROVAL', 'PROCESSING', 'DELIVERED', 'REJECTED', 'DEAD_LETTER'
);

CREATE TABLE "LedgerOutboxEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "reasonCode" TEXT,
  "eventDate" TIMESTAMP(3) NOT NULL,
  "postDate" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(19,4) NOT NULL,
  "approvalAction" "ApprovalActionType",
  "approvalRequestId" TEXT,
  "payload" JSONB NOT NULL,
  "status" "LedgerEventStatus" NOT NULL DEFAULT 'GATE_PENDING',
  "retries" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "externalId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "processedAt" TIMESTAMP(3),
  CONSTRAINT "LedgerOutboxEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LedgerOutboxEvent_idempotencyKey_key" ON "LedgerOutboxEvent"("idempotencyKey");
CREATE INDEX "LedgerOutboxEvent_status_nextAttemptAt_idx" ON "LedgerOutboxEvent"("status", "nextAttemptAt");
CREATE INDEX "LedgerOutboxEvent_businessId_createdAt_idx" ON "LedgerOutboxEvent"("businessId", "createdAt");

ALTER TABLE "LedgerOutboxEvent" ADD CONSTRAINT "LedgerOutboxEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
