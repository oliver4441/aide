import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOTIFICATION_CONTRACT_VERSION,
  NOTIFICATION_CATEGORIES,
  SEVERITIES,
  buildDedupeKey,
  isMandatory,
  normalizeCategory,
  normalizeSeverity,
  resolveDelivery,
  safeActionUrl,
  validateEvent,
} from "../../src/lib/notificationContract.mjs";

const event = (overrides = {}) => ({
  type: "security.sessions-revoked",
  businessId: "biz_a",
  title: "Sessions revoked",
  message: "All sign-ins were ended.",
  ...overrides,
});

test("event contract is versioned and validates required fields", () => {
  assert.equal(NOTIFICATION_CONTRACT_VERSION, 1);
  assert.equal(validateEvent(event()).ok, true);
  assert.equal(validateEvent(event()).event.version, 1);
  assert.equal(validateEvent({}).ok, false);
  assert.equal(validateEvent(event({ title: "" })).ok, false);
  assert.equal(validateEvent(event({ message: 42 })).ok, false);
  assert.equal(validateEvent(event({ type: "x".repeat(200) })).ok, false);
});

test("unknown categories and severities normalize to safe defaults", () => {
  assert.equal(normalizeCategory("security"), "security");
  assert.equal(normalizeCategory("../../admin"), "system");
  assert.equal(normalizeSeverity("CRITICAL"), "CRITICAL");
  assert.equal(normalizeSeverity("nonsense"), "INFO");
  assert.deepEqual(SEVERITIES, ["INFO", "WARNING", "CRITICAL"]);
  assert.ok(NOTIFICATION_CATEGORIES.includes("integrations"));
});

test("mandatory critical security and billing notices cannot be disabled", () => {
  assert.equal(isMandatory("security", "CRITICAL"), true);
  assert.equal(isMandatory("billing", "CRITICAL"), true);
  assert.equal(isMandatory("security", "WARNING"), false);
  assert.equal(isMandatory("sales", "CRITICAL"), false);
  const blocked = { security: { enabled: false, minSeverity: "CRITICAL" }, billing: { enabled: false } };
  assert.deepEqual(resolveDelivery({ category: "security", severity: "CRITICAL", preferences: blocked }),
    { deliver: true, mandatory: true, reason: "policy-required" });
  assert.equal(resolveDelivery({ category: "billing", severity: "CRITICAL", preferences: blocked }).deliver, true);
});

test("opt-out preferences and severity thresholds are enforced", () => {
  assert.equal(resolveDelivery({ category: "sales", severity: "INFO", preferences: { sales: { enabled: false } } }).deliver, false);
  assert.equal(resolveDelivery({
    category: "inventory", severity: "INFO",
    preferences: { inventory: { enabled: true, minSeverity: "WARNING" } },
  }).reason, "below-severity-threshold");
  assert.equal(resolveDelivery({
    category: "inventory", severity: "WARNING",
    preferences: { inventory: { enabled: true, minSeverity: "WARNING" } },
  }).deliver, true);
});

test("dedupe keys are tenant-scoped and deterministic", () => {
  const a = buildDedupeKey({ businessId: "biz_a", type: "team.invitation", entityId: "inv_1" });
  const b = buildDedupeKey({ businessId: "biz_a", type: "team.invitation", entityId: "inv_1" });
  const c = buildDedupeKey({ businessId: "biz_b", type: "team.invitation", entityId: "inv_1" });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(buildDedupeKey({ businessId: "biz_a", type: "team.invitation" }), null);
  assert.equal(buildDedupeKey({ businessId: "biz_a", dedupeKey: "manual-1" }), "biz_a:manual-1");
  assert.equal(validateEvent(event({ entityId: "evt_1" })).event.dedupeKey, "biz_a:security.sessions-revoked:evt_1");
});

test("action URLs are restricted to internal paths", () => {
  assert.equal(safeActionUrl("/dashboard/inventory"), "/dashboard/inventory");
  assert.equal(safeActionUrl("//evil.example.com"), null);
  assert.equal(safeActionUrl("https://evil.example.com"), null);
  assert.equal(safeActionUrl("javascript:alert(1)"), null);
  assert.equal(safeActionUrl(undefined), null);
});

test("producers default category and severity from the typed catalogue", () => {
  const parsed = validateEvent(event({ type: "inventory.low-stock", category: undefined, severity: undefined }));
  assert.equal(parsed.event.category, "inventory");
  assert.equal(parsed.event.severity, "WARNING");
  assert.equal(parsed.event.mandatory, undefined);
  assert.equal(isMandatory(parsed.event.category, parsed.event.severity), false);
});
