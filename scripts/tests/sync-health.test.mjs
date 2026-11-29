import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYNC_STATE,
  ERROR_CATEGORY,
  redactMessage,
  classifyError,
  summarizeQueue,
  safeRetryCandidates,
  diagnosticRef,
} from "../../src/lib/syncHealth.mjs";

test("classification distinguishes auth, expiry, validation, conflict, server and network", () => {
  assert.equal(classifyError({ status: 401, message: "no" }).category, ERROR_CATEGORY.AUTH);
  assert.equal(classifyError("Forbidden").category, ERROR_CATEGORY.AUTH);
  assert.equal(classifyError({ status: 410, message: "gone" }).category, ERROR_CATEGORY.EXPIRED_SESSION);
  assert.equal(classifyError("session expired").category, ERROR_CATEGORY.EXPIRED_SESSION);
  assert.equal(classifyError("unsupported schema version").category, ERROR_CATEGORY.UNSUPPORTED_SCHEMA);
  assert.equal(classifyError("version mismatch").category, ERROR_CATEGORY.CONFLICT);
  assert.equal(classifyError("Invalid sale item").category, ERROR_CATEGORY.VALIDATION);
  assert.equal(classifyError({ status: 503 }).category, ERROR_CATEGORY.SERVER);
  assert.equal(classifyError("Failed to fetch").category, ERROR_CATEGORY.NETWORK);
  assert.equal(classifyError("something odd").category, ERROR_CATEGORY.UNKNOWN);
});

test("only retryable categories are marked retryable", () => {
  assert.equal(classifyError("Failed to fetch").retryable, true);
  assert.equal(classifyError({ status: 500 }).retryable, true);
  assert.equal(classifyError({ status: 401 }).retryable, false);
  assert.equal(classifyError("Invalid product").retryable, false);
  assert.equal(classifyError("version mismatch").retryable, false);
});

test("redaction removes emails, bearer tokens, API keys and data URLs", () => {
  const msg = "Request failed for owner@example.com with Authorization: Bearer abc.def-123 and api_key=supersecret";
  const clean = redactMessage(msg);
  assert.ok(!clean.includes("owner@example.com"));
  assert.ok(!clean.includes("abc.def-123"));
  assert.ok(!clean.includes("supersecret"));
  assert.ok(clean.includes("[EMAIL]"));
  assert.ok(clean.includes("[REDACTED]"));

  const data = redactMessage(`image data:image/png;base64,${"A".repeat(80)}`);
  assert.ok(!data.includes("A".repeat(80)));
  assert.ok(data.includes("[DATA_REDACTED]"));

  assert.equal(redactMessage(null), "");
  assert.equal(redactMessage({ message: "boom" }), "boom");
  assert.equal(redactMessage(`x${"y".repeat(500)}`).length, 400);
});

test("summarizeQueue counts states/categories and separates quarantined from retryable", () => {
  const items = [
    { table: "products", status: "pending", timestamp: "2026-01-01T00:00:00Z" },
    { table: "sales", status: "retry", error: "Failed to fetch", updatedAt: "2026-01-02T00:00:00Z" },
    { table: "categories", status: "quarantined", error: "Invalid name", updatedAt: "2026-01-03T00:00:00Z" },
    { table: "products", status: "conflict", error: "version mismatch", updatedAt: "2026-01-04T00:00:00Z" },
  ];
  const s = summarizeQueue(items);
  assert.equal(s.total, 4);
  assert.equal(s.byState[SYNC_STATE.PENDING], 1);
  assert.equal(s.byState[SYNC_STATE.RETRY], 1);
  assert.equal(s.byState[SYNC_STATE.QUARANTINED], 1);
  assert.equal(s.byState[SYNC_STATE.CONFLICT], 1);
  assert.equal(s.byCategory[ERROR_CATEGORY.NETWORK], 1);
  assert.equal(s.byCategory[ERROR_CATEGORY.VALIDATION], 1);
  assert.equal(s.byCategory[ERROR_CATEGORY.CONFLICT], 1);
  assert.equal(s.retryableCount, 2); // pending + network retry
  assert.equal(s.quarantinedCount, 1);
  assert.equal(s.failedCount, 2);
  assert.equal(s.lastAttemptAt, "2026-01-04T00:00:00Z");
  assert.equal(s.oldestPendingAt, "2026-01-01T00:00:00Z");
});

test("safeRetryCandidates excludes quarantined, conflicts and permanent failures", () => {
  const items = [
    { table: "products", status: "pending" },
    { table: "sales", status: "retry", error: "Failed to fetch" },
    { table: "categories", status: "quarantined", error: "Failed to fetch" },
    { table: "products", status: "conflict", error: "version mismatch" },
    { table: "products", status: "retry", error: "Invalid name" },
  ];
  const safe = safeRetryCandidates(items);
  assert.equal(safe.length, 0); // sales is sensitive; only plain product pending remains
  const withAck = safeRetryCandidates(items, { acknowledgeSensitive: true });
  assert.equal(withAck.length, 2);
  assert.ok(withAck.some((i) => i.table === "sales"));
});

test("plain-object errors classify by their message, not [object Object]", () => {
  assert.equal(classifyError({ message: "session expired" }).category, ERROR_CATEGORY.EXPIRED_SESSION);
  assert.equal(classifyError({ error: "Failed to fetch" }).category, ERROR_CATEGORY.NETWORK);
  assert.equal(classifyError({ reason: "version mismatch" }).category, ERROR_CATEGORY.CONFLICT);
});

test("real Dexie names for financial/inventory tables require explicit consent", () => {
  const items = [
    { table: "stockAdjustments", status: "pending" },
    { table: "paymentAllocations", status: "retry", error: "Failed to fetch" },
    { table: "refunds", status: "pending" },
    { table: "cashierShifts", status: "pending" },
  ];
  assert.equal(safeRetryCandidates(items).length, 1); // only cashierShifts
  assert.equal(safeRetryCandidates(items, { acknowledgeSensitive: true }).length, 4);
});

test("diagnosticRef is stable for redacted content and changes with scope", () => {
  const a = diagnosticRef("sales", "failed for owner@example.com");
  const b = diagnosticRef("sales", "failed for other@example.com");
  const c = diagnosticRef("products", "failed for owner@example.com");
  assert.match(a, /^diag_[0-9a-f]{8}$/);
  assert.equal(a, b); // emails are redacted first, so references do not leak identity
  assert.notEqual(a, c);
});
