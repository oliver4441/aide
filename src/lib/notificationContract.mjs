// AIDE-UX-04: typed, versioned notification contract.
// Pure JS (no TS/BigInt) so the same taxonomy can be shared by Node tests,
// Next.js routes and client components without a build step.

export const NOTIFICATION_CONTRACT_VERSION = 1;

export const NOTIFICATION_CATEGORIES = Object.freeze([
  "business", "team", "security", "billing", "integrations",
  "sales", "inventory", "customers", "system",
]);

// Legacy categories kept so existing rows and existing UI code remain valid.
export const LEGACY_CATEGORIES = Object.freeze(["sales", "inventory", "customers", "business", "system"]);

export const SEVERITIES = Object.freeze(["INFO", "WARNING", "CRITICAL"]);

// Critical security and billing notices are policy notices: a user preference
// may never silence them. Everything else is opt-out per category/severity.
export const MANDATORY_CATEGORIES = Object.freeze(["security", "billing"]);

export const EVENT_TYPES = Object.freeze({
  "team.invitation": { category: "team", severity: "INFO", mandatory: false },
  "team.role-changed": { category: "team", severity: "WARNING", mandatory: false },
  "team.access-revoked": { category: "security", severity: "CRITICAL", mandatory: true },
  "security.mfa-enabled": { category: "security", severity: "WARNING", mandatory: true },
  "security.mfa-disabled": { category: "security", severity: "CRITICAL", mandatory: true },
  "security.sessions-revoked": { category: "security", severity: "CRITICAL", mandatory: true },
  "security.new-login": { category: "security", severity: "WARNING", mandatory: false },
  "inventory.low-stock": { category: "inventory", severity: "WARNING", mandatory: false },
  "inventory.out-of-stock": { category: "inventory", severity: "WARNING", mandatory: false },
  "sync.failed": { category: "system", severity: "WARNING", mandatory: false },
  "integration.failed": { category: "integrations", severity: "WARNING", mandatory: false },
  "billing.payment-failed": { category: "billing", severity: "CRITICAL", mandatory: true },
  "billing.subscription-changed": { category: "billing", severity: "WARNING", mandatory: false },
  "sale.completed": { category: "sales", severity: "INFO", mandatory: false },
  "business.daily-summary": { category: "business", severity: "INFO", mandatory: false },
});

export function normalizeCategory(value) {
  return NOTIFICATION_CATEGORIES.includes(value) ? value : "system";
}

export function normalizeSeverity(value) {
  return SEVERITIES.includes(value) ? value : "INFO";
}

/** True when policy requires delivery regardless of user preferences. */
export function isMandatory(category, severity) {
  return normalizeSeverity(severity) === "CRITICAL" && MANDATORY_CATEGORIES.includes(normalizeCategory(category));
}

/**
 * Deterministic idempotency key. Domain events must supply `entityId` (or an
 * explicit `dedupeKey`) so a retry after a network failure cannot create a
 * second notification. The business scope is part of the key so two tenants
 * can never collide.
 */
export function buildDedupeKey({ businessId, type, entityId, dedupeKey }) {
  if (dedupeKey) return `${businessId}:${dedupeKey}`;
  if (!businessId || !type || !entityId) return null;
  return `${businessId}:${type}:${entityId}`;
}

/**
 * Resolve whether a notification should be delivered.
 * `preferences` is a map of category -> { enabled, minSeverity }.
 * Mandatory critical notices always pass.
 */
export function resolveDelivery({ category, severity, preferences = {}, eventType }) {
  const normalizedCategory = normalizeCategory(category);
  const normalizedSeverity = normalizeSeverity(severity);
  if (isMandatory(normalizedCategory, normalizedSeverity)) {
    return { deliver: true, mandatory: true, reason: "policy-required" };
  }
  const pref = preferences?.[normalizedCategory] ?? {};
  if (pref.enabled === false) {
    return { deliver: false, mandatory: false, reason: "category-disabled" };
  }
  const rank = { INFO: 0, WARNING: 1, CRITICAL: 2 };
  const min = rank[normalizeSeverity(pref.minSeverity)] ?? 0;
  if (rank[normalizedSeverity] < min) {
    return { deliver: false, mandatory: false, reason: "below-severity-threshold" };
  }
  const definition = eventType ? EVENT_TYPES[eventType] : undefined;
  if (definition?.mandatory && definition.category === normalizedCategory) {
    return { deliver: true, mandatory: true, reason: "event-required" };
  }
  return { deliver: true, mandatory: false, reason: "allowed" };
}

/**
 * Validate and normalize an incoming domain event. Returns `{ ok, event, error }`
 * and never throws, so route handlers can turn failures into clean 400s.
 */
export function validateEvent(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Event payload must be an object" };
  }
  const { type, title, message } = input;
  if (typeof type !== "string" || type.length < 3 || type.length > 80) {
    return { ok: false, error: "type must be 3-80 characters" };
  }
  if (typeof title !== "string" || title.trim().length === 0 || title.length > 160) {
    return { ok: false, error: "title is required (max 160 characters)" };
  }
  if (typeof message !== "string" || message.trim().length === 0 || message.length > 1000) {
    return { ok: false, error: "message is required (max 1000 characters)" };
  }
  const definition = EVENT_TYPES[type];
  const category = normalizeCategory(input.category ?? definition?.category);
  const severity = normalizeSeverity(input.severity ?? definition?.severity);
  const dedupeKey = buildDedupeKey({
    businessId: input.businessId,
    type,
    entityId: input.entityId,
    dedupeKey: input.dedupeKey,
  });
  return {
    ok: true,
    event: {
      version: NOTIFICATION_CONTRACT_VERSION,
      type,
      category,
      severity,
      title: title.trim(),
      message: message.trim(),
      actionUrl: typeof input.actionUrl === "string" ? input.actionUrl : null,
      entityId: typeof input.entityId === "string" ? input.entityId : null,
      dedupeKey,
      payload: input.payload && typeof input.payload === "object" ? input.payload : null,
    },
  };
}

/** Only allow internal destination paths; never accept arbitrary URLs. */
export function safeActionUrl(url) {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return null;
  return url.slice(0, 500);
}

export const notificationContract = Object.freeze({
  NOTIFICATION_CONTRACT_VERSION,
  NOTIFICATION_CATEGORIES,
  SEVERITIES,
  MANDATORY_CATEGORIES,
  EVENT_TYPES,
  normalizeCategory,
  normalizeSeverity,
  isMandatory,
  buildDedupeKey,
  resolveDelivery,
  validateEvent,
  safeActionUrl,
});
