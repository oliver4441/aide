-- AIDE-UX-02: server-authoritative onboarding state.
-- The schema fields were added without a migration; existing accounts must be
-- explicitly NOT_ELIGIBLE so the first-run questionnaire is never shown to a
-- returning user after rollout.

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "onboardingStatus" TEXT NOT NULL DEFAULT 'NOT_ELIGIBLE',
  ADD COLUMN IF NOT EXISTS "onboardingPreferences" JSONB,
  ADD COLUMN IF NOT EXISTS "onboardingUpdatedAt" TIMESTAMP(3);

-- Defensive backfill: any pre-existing row is a returning account.
UPDATE "User" SET "onboardingStatus" = 'NOT_ELIGIBLE' WHERE "onboardingStatus" IS NULL;
