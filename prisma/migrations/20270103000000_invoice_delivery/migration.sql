-- AIDE-AR-01: Invoice delivery, payment links and automated collections (Phase 1 foundation).
-- Additive only. Nothing is dropped or rewritten.
--
-- Adds:
--   * Invoice.etimsReference — carried through to delivered copies so a
--     delivered document never diverges from the issued invoice.
--   * InvoiceDelivery — append-only per-attempt delivery log (email/SMS) with
--     idempotency, provider message ids and manual-override audit fields.
--   * ReminderSchedule — configurable reminder schedule relative to due date,
--     with quiet hours (Phase 2 core).
--   * Permission.INVOICE_SEND / INVOICE_DELIVERY_READ.
--
-- Rollback (no data loss for existing rows):
--   ALTER TABLE "Invoice" DROP COLUMN "etimsReference";
--   DROP TABLE "ReminderSchedule";
--   DROP TABLE "InvoiceDelivery";
--   ALTER TYPE "Permission" DROP VALUE 'INVOICE_SEND';
--   ALTER TYPE "Permission" DROP VALUE 'INVOICE_DELIVERY_READ';

ALTER TABLE "Invoice"
  ADD COLUMN "etimsReference" TEXT;

-- New permission values. Postgres enums are append-only-safe: adding values
-- never locks writers, and the rollback drops only these two.
ALTER TYPE "Permission" ADD VALUE IF NOT EXISTS 'INVOICE_SEND';
ALTER TYPE "Permission" ADD VALUE IF NOT EXISTS 'INVOICE_DELIVERY_READ';

CREATE TYPE "DeliveryChannel" AS ENUM ('EMAIL', 'SMS');

CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SUPPRESSED');

CREATE TABLE "InvoiceDelivery" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "channel" "DeliveryChannel" NOT NULL,
  "recipient" TEXT NOT NULL,
  "subject" TEXT,
  "body" TEXT NOT NULL,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "providerMessageId" TEXT,
  "providerEvent" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "idempotencyKey" TEXT NOT NULL,
  "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "overridden" BOOLEAN NOT NULL DEFAULT false,
  "overrideReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InvoiceDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InvoiceDelivery_idempotencyKey_key" ON "InvoiceDelivery"("idempotencyKey");
CREATE INDEX "InvoiceDelivery_businessId_invoiceId_idx" ON "InvoiceDelivery"("businessId", "invoiceId");
CREATE INDEX "InvoiceDelivery_businessId_customerId_idx" ON "InvoiceDelivery"("businessId", "customerId");
CREATE INDEX "InvoiceDelivery_status_idx" ON "InvoiceDelivery"("status");
CREATE INDEX "InvoiceDelivery_queuedAt_idx" ON "InvoiceDelivery"("queuedAt");

ALTER TABLE "InvoiceDelivery" ADD CONSTRAINT "InvoiceDelivery_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvoiceDelivery" ADD CONSTRAINT "InvoiceDelivery_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvoiceDelivery" ADD CONSTRAINT "InvoiceDelivery_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ReminderSchedule" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "offsetDays" INTEGER NOT NULL,
  "channel" "DeliveryChannel" NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "quietStart" TEXT,
  "quietEnd" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReminderSchedule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReminderSchedule_businessId_offsetDays_channel_key" ON "ReminderSchedule"("businessId", "offsetDays", "channel");
CREATE INDEX "ReminderSchedule_businessId_idx" ON "ReminderSchedule"("businessId");

ALTER TABLE "ReminderSchedule" ADD CONSTRAINT "ReminderSchedule_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
