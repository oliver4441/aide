ALTER TABLE "Notification"
  ADD COLUMN IF NOT EXISTS "eventType" TEXT,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "severity" TEXT NOT NULL DEFAULT 'INFO',
  ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT,
  ADD COLUMN IF NOT EXISTS "actionUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "Notification_userId_businessId_dedupeKey_key"
  ON "Notification"("userId", "businessId", "dedupeKey");

ALTER TABLE "NotificationPreference"
  ADD COLUMN IF NOT EXISTS "minSeverity" TEXT NOT NULL DEFAULT 'INFO';
