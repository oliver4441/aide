-- AIDE-UX-06: public status page persistence (services, incidents, maintenance, heartbeat)

CREATE TABLE "ServiceStatus" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'OPERATIONAL',
    "note" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceStatus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ServiceStatus_key_key" ON "ServiceStatus"("key");
CREATE INDEX "ServiceStatus_state_lastCheckedAt_idx" ON "ServiceStatus"("state", "lastCheckedAt");

CREATE TABLE "PlatformIncident" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MINOR',
    "status" TEXT NOT NULL DEFAULT 'INVESTIGATING',
    "components" JSONB NOT NULL DEFAULT '[]',
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "published" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PlatformIncident_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlatformIncident_status_severity_createdAt_idx" ON "PlatformIncident"("status", "severity", "createdAt");

CREATE TABLE "IncidentUpdate" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncidentUpdate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IncidentUpdate_incidentId_createdAt_idx" ON "IncidentUpdate"("incidentId", "createdAt");
ALTER TABLE "IncidentUpdate" ADD CONSTRAINT "IncidentUpdate_incidentId_fkey"
    FOREIGN KEY ("incidentId") REFERENCES "PlatformIncident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MaintenanceWindow" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "components" JSONB NOT NULL DEFAULT '[]',
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceWindow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MaintenanceWindow_status_scheduledStart_idx" ON "MaintenanceWindow"("status", "scheduledStart");

CREATE TABLE "StatusHeartbeat" (
    "id" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusHeartbeat_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StatusHeartbeat_checkedAt_idx" ON "StatusHeartbeat"("checkedAt");

-- Seed the canonical service components.
INSERT INTO "ServiceStatus" ("id", "key", "label", "state", "updatedAt")
SELECT id, key, label, 'OPERATIONAL', CURRENT_TIMESTAMP FROM (VALUES
  ('status-svc-webapp', 'web-app', 'Web application & API'),
  ('status-svc-auth', 'auth', 'Authentication'),
  ('status-svc-db', 'database', 'Database'),
  ('status-svc-jobs', 'background-jobs', 'Background jobs'),
  ('status-svc-files', 'file-storage', 'File storage & images'),
  ('status-svc-notif', 'notifications', 'Notifications'),
  ('status-svc-int', 'integrations', 'Integrations & webhooks'),
  ('status-svc-sync', 'sync', 'Synchronization')
) AS s(id, key, label);
