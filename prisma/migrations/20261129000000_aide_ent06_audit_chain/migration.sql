-- AIDE-ENT-06: tamper-evident audit hash chain.
-- Existing rows get a placeholder hash so the columns become NOT NULL for new
-- inserts; the backfill of real hashes is a one-off data job (see audit docs).

ALTER TABLE "AuditEvent" ADD COLUMN "hash" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "prevHash" TEXT;

UPDATE "AuditEvent" SET "hash" = '0', "prevHash" = '0';

ALTER TABLE "AuditEvent" ALTER COLUMN "hash" SET NOT NULL;
ALTER TABLE "AuditEvent" ALTER COLUMN "prevHash" SET NOT NULL;
