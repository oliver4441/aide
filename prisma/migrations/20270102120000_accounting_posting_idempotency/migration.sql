-- Accounting posting idempotency (additive, non-destructive).
-- Nullable so existing journal entries are untouched; Postgres unique indexes
-- allow many NULLs. Rollback: DROP INDEX "JournalEntry_idempotencyKey_key";
-- ALTER TABLE "JournalEntry" DROP COLUMN "idempotencyKey";

ALTER TABLE "JournalEntry" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "JournalEntry_idempotencyKey_key" ON "JournalEntry"("idempotencyKey");
