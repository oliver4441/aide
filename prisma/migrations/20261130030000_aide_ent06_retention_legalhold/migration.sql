-- AIDE-ENT-06 (phase 2): retention & legal-hold policies for audit evidence,
-- plus DB-level append-only enforcement for the audit trail.

-- 1) Retention / legal-hold tables ---------------------------------------------

CREATE TABLE "AuditRetentionPolicy" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "organizationId" TEXT,
    "minRetentionDays" INTEGER NOT NULL DEFAULT 2555,
    "maxRetentionDays" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditRetentionPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AuditRetentionPolicy_businessId_key" ON "AuditRetentionPolicy"("businessId");
CREATE INDEX "AuditRetentionPolicy_organizationId_idx" ON "AuditRetentionPolicy"("organizationId");

CREATE TABLE "LegalHold" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "businessId" TEXT,
    "organizationId" TEXT,
    "actorId" TEXT,
    "scope" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "dateFrom" TIMESTAMP(3),
    "dateTo" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "LegalHold_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LegalHold_businessId_active_idx" ON "LegalHold"("businessId", "active");
CREATE INDEX "LegalHold_organizationId_active_idx" ON "LegalHold"("organizationId", "active");
CREATE INDEX "LegalHold_entityType_entityId_idx" ON "LegalHold"("entityType", "entityId");
CREATE INDEX "LegalHold_dateFrom_dateTo_idx" ON "LegalHold"("dateFrom", "dateTo");

CREATE TABLE "BreakGlassGrant" (
    "id" TEXT NOT NULL,
    "grantorId" TEXT,
    "granteeId" TEXT,
    "targetRole" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reasonCode" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "usedBy" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "businessId" TEXT,

    CONSTRAINT "BreakGlassGrant_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BreakGlassGrant_businessId_active_idx" ON "BreakGlassGrant"("businessId", "active");
CREATE INDEX "BreakGlassGrant_granteeId_active_idx" ON "BreakGlassGrant"("granteeId", "active");

ALTER TABLE "LegalHold" ADD CONSTRAINT "LegalHold_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LegalHold" ADD CONSTRAINT "LegalHold_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LegalHold" ADD CONSTRAINT "LegalHold_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BreakGlassGrant" ADD CONSTRAINT "BreakGlassGrant_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BreakGlassGrant" ADD CONSTRAINT "BreakGlassGrant_grantorId_fkey" FOREIGN KEY ("grantorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BreakGlassGrant" ADD CONSTRAINT "BreakGlassGrant_granteeId_fkey" FOREIGN KEY ("granteeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2) DB-level append-only enforcement on AuditEvent ----------------------------
--
-- The application already treats the trail as write-once (recordAudit has no
-- update/delete path, and rows are hash-chained). This step makes that a
-- hard Postgres guarantee so an application bug or a privileged-but-mistaken
-- query cannot silently rewrite or purge evidence:
--   * Rows may only ever be INSERTed.
--   * UPDATE / DELETE without an explicit, audited override is rejected.
--
-- An escrow function keeps table-level privileges (Prisma's connection needs
-- them to run its own statements), but every write is first passed through the
-- trigger, which throws for any UPDATE/DELETE unless the caller set
--   SET LOCAL "aide.allow_audit_override" = 'true'
-- inside the same transaction (used only by retention/legal-hold jobs that
-- themselves write an audit event afterwards).

CREATE OR REPLACE FUNCTION aide_audit_append_only()
RETURNS trigger AS $$
DECLARE
    override_ok boolean;
BEGIN
    IF (TG_OP = 'INSERT') THEN
        RETURN NEW;
    END IF;

    -- Allow a deliberate, in-transaction override only when the caller proves
    -- intent by setting the custom GUC. Anything else is rejected.
    BEGIN
        override_ok := current_setting('aide.allow_audit_override', true) = 'true';
    EXCEPTION WHEN OTHERS THEN
        override_ok := false;
    END;

    IF (override_ok) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'AuditEvent is append-only: % not permitted without an in-transaction aide.allow_audit_override=true', TG_OP
        USING HINT = 'Use the audited retention or legal-hold job; it performs the override and records an audit event in the same transaction.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS aide_audit_append_only_trigger ON "AuditEvent";

CREATE TRIGGER aide_audit_append_only_trigger
    BEFORE UPDATE OR DELETE ON "AuditEvent"
    FOR EACH ROW
    EXECUTE FUNCTION aide_audit_append_only();
