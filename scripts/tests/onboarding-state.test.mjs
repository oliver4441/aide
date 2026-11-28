import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isOnboardingEligible,
  parseOnboardingPreferences,
  resolveOnboardingStatus,
} from "../../src/lib/onboardingState.mjs";

test("only explicitly eligible accounts receive automatic onboarding", () => {
  assert.equal(isOnboardingEligible("ELIGIBLE"), true);
  assert.equal(isOnboardingEligible("NOT_ELIGIBLE"), false);
  assert.equal(isOnboardingEligible("DISMISSED"), false);
  assert.equal(isOnboardingEligible("COMPLETED"), false);
  assert.equal(isOnboardingEligible(null), false);
});

test("completion is terminal while dismissed accounts may complete an explicit replay", () => {
  assert.equal(resolveOnboardingStatus("ELIGIBLE", "DISMISSED"), "DISMISSED");
  assert.equal(resolveOnboardingStatus("ELIGIBLE", "COMPLETED"), "COMPLETED");
  assert.equal(resolveOnboardingStatus("DISMISSED", "COMPLETED"), "COMPLETED");
  assert.equal(resolveOnboardingStatus("NOT_ELIGIBLE", "COMPLETED"), "COMPLETED");
  assert.equal(resolveOnboardingStatus("COMPLETED", "DISMISSED"), "COMPLETED");
  assert.equal(resolveOnboardingStatus("ELIGIBLE", "ELIGIBLE"), "ELIGIBLE");
});

test("accepts only known onboarding preference values", () => {
  const preferences = {
    source: "Google Search",
    goals: ["Manage inventory & stock", "Work offline"],
    businessType: "General Shop",
  };
  assert.deepEqual(parseOnboardingPreferences(preferences), preferences);
  assert.deepEqual(parseOnboardingPreferences({}), {});
  assert.equal(parseOnboardingPreferences({ source: "Unknown source" }), null);
  assert.equal(parseOnboardingPreferences({ goals: ["Manage inventory & stock", "Other"] }), null);
  assert.equal(parseOnboardingPreferences({ extra: "unexpected" }), null);
  assert.equal(parseOnboardingPreferences(null), null);
});