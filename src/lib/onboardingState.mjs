const SOURCES = new Set([
  "Google Search",
  "Social Media",
  "Friend or Colleague",
  "App Store / Play Store",
  "YouTube",
  "Other",
]);

const GOALS = new Set([
  "Manage inventory & stock",
  "Process sales (POS)",
  "Track revenue & profits",
  "Print receipts",
  "Manage multiple businesses",
  "Work offline",
]);

const BUSINESS_TYPES = new Set([
  "Salon / Beauty",
  "Grocery / Supermarket",
  "Electronics",
  "Restaurant / Café",
  "Pharmacy",
  "Clothing / Fashion",
  "General Shop",
  "Other",
]);

export const ONBOARDING_STATUSES = Object.freeze({
  NOT_ELIGIBLE: "NOT_ELIGIBLE",
  ELIGIBLE: "ELIGIBLE",
  DISMISSED: "DISMISSED",
  COMPLETED: "COMPLETED",
});

export function isOnboardingEligible(status) {
  return status === ONBOARDING_STATUSES.ELIGIBLE;
}

/**
 * Single source of truth for the client gate.
 * @param {{ email?: string, role?: string | null, businessId?: string | null,
 *   status?: string, localState?: string | null }} input server state plus the
 *   browser-only suppression cache.
 * @returns {boolean} true only when an eligible account with a business should
 *   be prompted. Fails closed on API errors (`status` undefined).
 */
export function shouldShowOnboarding(input) {
  if (!input || typeof input !== "object") return false;
  if (!input.email || input.role === "admin") return false;
  if (!input.businessId) return false;
  if (!isOnboardingEligible(input.status)) return false;
  return input.localState !== ONBOARDING_STATUSES.DISMISSED
    && input.localState !== ONBOARDING_STATUSES.COMPLETED;
}

export function resolveOnboardingStatus(currentStatus, requestedStatus) {
  if (currentStatus === ONBOARDING_STATUSES.COMPLETED) return ONBOARDING_STATUSES.COMPLETED;
  if (
    requestedStatus === ONBOARDING_STATUSES.DISMISSED ||
    requestedStatus === ONBOARDING_STATUSES.COMPLETED
  ) return requestedStatus;
  return currentStatus === ONBOARDING_STATUSES.ELIGIBLE
    ? ONBOARDING_STATUSES.ELIGIBLE
    : ONBOARDING_STATUSES.NOT_ELIGIBLE;
}

export function parseOnboardingPreferences(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const allowedKeys = new Set(["source", "goals", "businessType"]);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) return null;

  const preferences = {};
  if (Object.hasOwn(value, "source")) {
    if (typeof value.source !== "string" || !SOURCES.has(value.source)) return null;
    preferences.source = value.source;
  }
  if (Object.hasOwn(value, "goals")) {
    if (
      !Array.isArray(value.goals) ||
      value.goals.length > GOALS.size ||
      value.goals.some((goal) => typeof goal !== "string" || !GOALS.has(goal)) ||
      new Set(value.goals).size !== value.goals.length
    ) return null;
    preferences.goals = value.goals;
  }
  if (Object.hasOwn(value, "businessType")) {
    if (typeof value.businessType !== "string" || !BUSINESS_TYPES.has(value.businessType)) return null;
    preferences.businessType = value.businessType;
  }
  return preferences;
}