import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isOnboardingEligible,
  parseOnboardingPreferences,
  resolveOnboardingStatus,
  shouldShowOnboarding,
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
test("client gate fails closed and never stacks over BusinessGate", () => {
  const base = { email: "owner@example.com", role: "user", businessId: "biz_1", status: "ELIGIBLE" };
  assert.equal(shouldShowOnboarding(base), true);
  assert.equal(shouldShowOnboarding({ ...base, businessId: null }), false);
  assert.equal(shouldShowOnboarding({ ...base, status: "NOT_ELIGIBLE" }), false);
  assert.equal(shouldShowOnboarding({ ...base, status: undefined }), false); // API failure
  assert.equal(shouldShowOnboarding({ ...base, role: "admin" }), false);
  assert.equal(shouldShowOnboarding({ ...base, email: "" }), false);
  assert.equal(shouldShowOnboarding({ ...base, localState: "DISMISSED" }), false);
  assert.equal(shouldShowOnboarding({ ...base, localState: "COMPLETED" }), false);
  assert.equal(shouldShowOnboarding(null), false);
});

test("a completed account cannot be reopened by a stale eligible response", () => {
  const stale = { email: "owner@example.com", role: "user", businessId: "biz_1", status: "ELIGIBLE" };
  assert.equal(shouldShowOnboarding({ ...stale, localState: "COMPLETED" }), false);
  assert.equal(resolveOnboardingStatus("COMPLETED", "DISMISSED"), "COMPLETED");
});
