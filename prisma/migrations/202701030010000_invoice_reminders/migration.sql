-- AIDE-AR-01: Invoice reminders (Phase 2).
-- Additive only. Nothing is dropped or rewritten.
--
-- Adds:
--   * CustomerDeliveryPreference — per-customer, per-channel consent/opt-out.
--   * StatementDelivery — per-attempt statement send log (aged balances).
--
-- ReminderSchedule, InvoiceDelivery, DeliveryChannel/DeliveryStatus enums and
-- the INVOICE_SEND / INVOICE_DELIVERY_READ permissions landed in the Phase 1
-- migration (20270103000000_invoice_delivery).
--
-- Rollback (no data loss for existing rows):
--   DROP TABLE "StatementDelivery";
--   DROP TABLE "CustomerDeliveryPreference";

CREATE TABLE "CustomerDeliveryPreference" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "channel" "DeliveryChannel" NOT NULL,
  "optOut" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerDeliveryPreference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerDeliveryPreference_businessId_customerId_channel_key" ON "CustomerDeliveryPreference"("businessId", "customerId", "channel");
CREATE INDEX "CustomerDeliveryPreference_businessId_customerId_idx" ON "CustomerDeliveryPreference"("businessId", "customerId");

ALTER TABLE "CustomerDeliveryPreference" ADD CONSTRAINT "CustomerDeliveryPreference_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerDeliveryPreference" ADD CONSTRAINT "CustomerDeliveryPreference_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StatementDelivery" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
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
  CONSTRAINT "StatementDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StatementDelivery_idempotencyKey_key" ON "StatementDelivery"("idempotencyKey");
CREATE INDEX "StatementDelivery_businessId_customerId_idx" ON "StatementDelivery"("businessId", "customerId");
CREATE INDEX "StatementDelivery_status_idx" ON "StatementDelivery"("status");
CREATE INDEX "StatementDelivery_queuedAt_idx" ON "StatementDelivery"("queuedAt");

ALTER TABLE "StatementDelivery" ADD CONSTRAINT "StatementDelivery_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StatementDelivery" ADD CONSTRAINT "StatementDelivery_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
