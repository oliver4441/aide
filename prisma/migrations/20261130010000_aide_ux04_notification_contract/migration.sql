-- pragma transaction=false
-- AIDE-UX-04: versioned notification contract, severity, deduplication and
-- durable action/dismissal state. Existing rows remain valid INFO notices.

ALTER TABLE "Notification"
  ADD COLUMN "eventType" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "severity" TEXT NOT NULL DEFAULT 'INFO',
  ADD COLUMN "dedupeKey" TEXT,
  ADD COLUMN "actionUrl" TEXT,
  ADD COLUMN "dismissedAt" TIMESTAMP(3);

-- NULL dedupe keys are not unique in PostgreSQL; legacy rows therefore remain
-- unaffected while new domain events cannot enqueue twice for one tenant.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "Notification_userId_businessId_dedupeKey_key"
  ON "Notification"("userId", "businessId", "dedupeKey");

ALTER TABLE "NotificationPreference"
  ADD COLUMN "minSeverity" TEXT NOT NULL DEFAULT 'INFO';
