-- Receipt reversal, customer-deposit application, closed-period audit fields, per-tenant policy.
-- Additive only. Nothing is dropped or rewritten.
-- Rollback (no data loss for existing rows):
--   DROP TABLE "DepositApplication";
--   ALTER TABLE "JournalEntry" DROP COLUMN "eventDate", DROP COLUMN "reasonCode";
--   ALTER TABLE "PaymentAllocation" DROP COLUMN "reversedAt", DROP COLUMN "reversalJournalEntryId";
--   ALTER TABLE "Business" DROP COLUMN "closedPeriodPolicy";

ALTER TABLE "JournalEntry"
  ADD COLUMN "eventDate" TIMESTAMP(3),
  ADD COLUMN "reasonCode" TEXT;

ALTER TABLE "PaymentAllocation"
  ADD COLUMN "reversedAt" TIMESTAMP(3),
  ADD COLUMN "reversalJournalEntryId" TEXT;

ALTER TABLE "Business"
  ADD COLUMN "closedPeriodPolicy" JSONB;

CREATE TABLE "DepositApplication" (
  "id" TEXT NOT NULL,
  "amount" DECIMAL(19,4) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT,
  "journalEntryId" TEXT,
  "businessId" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  CONSTRAINT "DepositApplication_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DepositApplication_receiptId_idx" ON "DepositApplication"("receiptId");
CREATE INDEX "DepositApplication_invoiceId_idx" ON "DepositApplication"("invoiceId");
CREATE INDEX "DepositApplication_businessId_idx" ON "DepositApplication"("businessId");

ALTER TABLE "DepositApplication" ADD CONSTRAINT "DepositApplication_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DepositApplication" ADD CONSTRAINT "DepositApplication_receiptId_fkey"
  FOREIGN KEY ("receiptId") REFERENCES "PaymentAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DepositApplication" ADD CONSTRAINT "DepositApplication_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
