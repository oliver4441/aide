-- AIDE-UX-08 (#162): server-side device enrollment + heartbeat telemetry.
--
-- Tracks every device that has pushed mutations to /api/sync so a workspace
-- owner can see which devices are syncing, their last success/error and stale
-- state. The client already sends a stable deviceId; this table finally
-- persists it (previously discarded).

CREATE TABLE "SyncDevice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "deviceName" TEXT,
    "platform" TEXT NOT NULL DEFAULT 'web',
    "appVersion" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSuccessAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastError" TEXT,
    "status" TEXT NOT NULL DEFAULT 'unknown',
    "mutationCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SyncDevice_businessId_deviceId_key" ON "SyncDevice"("businessId", "deviceId");
CREATE INDEX "SyncDevice_businessId_status_idx" ON "SyncDevice"("businessId", "status");
CREATE INDEX "SyncDevice_businessId_lastSeenAt_idx" ON "SyncDevice"("businessId", "lastSeenAt");

ALTER TABLE "SyncDevice" ADD CONSTRAINT "SyncDevice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
