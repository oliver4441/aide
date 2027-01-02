import { test } from "node:test";
import assert from "node:assert/strict";
import {
  API_VERSION,
  evaluateOperation,
  hasVersionConflict,
  isBranchWithinScope,
  nextRetryDelayMs,
  normalizeOperations,
  operationDigest,
  privacySafeNotificationPreview,
  verifyOperationDigest,
  PLATFORM_CAPABILITIES,
} from "../../src/lib/platformSyncCore.mjs";

const OP_ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const OP_ID_2 = "7a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d";

function envelope(overrides = {}) {
  return {
    operationId: OP_ID,
    businessId: "biz_1",
    entity: "sale",
    entityId: "sale_1",
    action: "create",
    payload: { total: 100, items: [{ name: "Tea", quantity: 1, price: 100 }] },
    ...overrides,
  };
}

test("API version is 1 and capabilities declare server financial authority", () => {
  assert.equal(API_VERSION, "1");
  assert.equal(PLATFORM_CAPABILITIES.financialAuthority, "server");
  assert.equal(PLATFORM_CAPABILITIES.clientPostingAllowed, false);
  assert.equal(PLATFORM_CAPABILITIES.sync.exactlyOncePosting, true);
});

test("digest is stable regardless of object key order", () => {
  const a = envelope({ payload: { total: 100, items: [{ name: "Tea", quantity: 1, price: 100 }] } });
  const b = envelope({ payload: { items: [{ price: 100, quantity: 1, name: "Tea" }], total: 100 } });
  assert.equal(operationDigest(a), operationDigest(b));
});

test("digest changes when any financial field is altered (tamper detection)", () => {
  const base = operationDigest(envelope());
  assert.notEqual(base, operationDigest(envelope({ payload: { total: 1 } })));
  assert.notEqual(base, operationDigest(envelope({ businessId: "biz_2" })));
  assert.notEqual(base, operationDigest(envelope({ operationId: OP_ID_2 })));
});

test("verifyOperationDigest accepts matching, legacy-absent digests and rejects garbage", () => {
  const env = envelope();
  const digest = operationDigest(env);
  assert.equal(verifyOperationDigest(env, digest), true);
  assert.equal(verifyOperationDigest(env, digest.toUpperCase()), true);
  assert.equal(verifyOperationDigest(env, null), true);
  assert.equal(verifyOperationDigest(env, "not-a-digest"), false);
  assert.equal(verifyOperationDigest(envelope({ payload: { total: 999 } }), digest), false);
});

test("normalizeOperations rejects duplicate operationIds within a batch", () => {
  const res = normalizeOperations({
    operations: [
      { operationId: OP_ID, entity: "sale", entityId: "s1", action: "create", payload: {} },
      { operationId: OP_ID, entity: "sale", entityId: "s2", action: "create", payload: {} },
    ],
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /Duplicate operationId/);
});

test("normalizeOperations rejects unsupported entity/action and malformed ids", () => {
  assert.equal(
    normalizeOperations({ operations: [{ operationId: OP_ID, entity: "ledger", entityId: "x", action: "create" }] }).ok,
    false
  );
  assert.equal(
    normalizeOperations({ operations: [{ operationId: "bad id!", entity: "sale", entityId: "x", action: "create" }] }).ok,
    false
  );
  assert.equal(normalizeOperations({}).ok, false);
});

test("normalizeOperations accepts a valid batch and accepts op_ prefixed ids", () => {
  const res = normalizeOperations({
    operations: [
      { operationId: OP_ID, entity: "sale", entityId: "s1", action: "CREATE", payload: { total: 1 } },
      { operationId: "op_abcdefgh12", entity: "expense", entityId: "e1", action: "create", payload: { amount: 5 } },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.operations[0].action, "create");
});

test("normalizeOperations enforces batch size limit", () => {
  const ops = Array.from({ length: 201 }, (_, i) => ({
    operationId: `op_batch${String(i).padStart(6, "0")}`,
    entity: "sale",
    entityId: `s${i}`,
    action: "create",
    payload: {},
  }));
  assert.equal(normalizeOperations({ operations: ops }).ok, false);
});

test("idempotency: a previously APPLIED operation with same digest is a DUPLICATE returning cached result", () => {
  const env = envelope();
  const existing = { status: "APPLIED", digest: operationDigest(env), result: { id: "sale_1" } };
  const decision = evaluateOperation(existing, env, "biz_1");
  assert.equal(decision.decision, "DUPLICATE");
  assert.deepEqual(decision.result, { id: "sale_1" });
});

test("idempotency: same operationId with different payload is REJECTED, never re-applied", () => {
  const original = envelope();
  const existing = { status: "APPLIED", digest: operationDigest(original), result: { id: "sale_1" } };
  const tampered = envelope({ payload: { total: 1 } });
  assert.equal(evaluateOperation(existing, tampered, "biz_1").decision, "REJECTED");
});

test("new operations are applied; FAILED operations are retryable with the same id", () => {
  const env = envelope();
  assert.equal(evaluateOperation(null, env, "biz_1").decision, "APPLY");
  const failed = { status: "FAILED", digest: operationDigest(env), error: "timeout" };
  assert.equal(evaluateOperation(failed, env, "biz_1").decision, "APPLY");
});

test("CONFLICT operations are not auto-applied and require manual review", () => {
  const env = envelope();
  const existing = { status: "CONFLICT", digest: operationDigest(env), result: { reason: "stock-oversell" } };
  assert.equal(evaluateOperation(existing, env, "biz_1").decision, "CONFLICT");
});

test("version conflicts are detected only when an expected version is supplied and differs", () => {
  assert.equal(hasVersionConflict(null, "2027-01-01T00:00:00Z"), false);
  assert.equal(hasVersionConflict("2027-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"), false);
  assert.equal(hasVersionConflict("2027-01-01T00:00:00.000Z", "2027-01-02T00:00:00.000Z"), true);
  assert.equal(hasVersionConflict(1, 2), true);
});

test("branch scope: client may only narrow to a business it can access", () => {
  assert.equal(isBranchWithinScope(undefined, ["a"]), true);
  assert.equal(isBranchWithinScope("a", ["a", "b"]), true);
  assert.equal(isBranchWithinScope("c", ["a", "b"]), false);
  assert.equal(isBranchWithinScope("a", null), false);
});

test("retry backoff is bounded, exponential and deterministic per operation", () => {
  const d0 = nextRetryDelayMs(0, OP_ID);
  const d3 = nextRetryDelayMs(3, OP_ID);
  assert.equal(nextRetryDelayMs(3, OP_ID), d3);
  assert.ok(d0 >= 5000 && d0 < 7000);
  assert.ok(d3 > d0);
  assert.ok(nextRetryDelayMs(50, OP_ID) <= 5 * 60_000);
  assert.ok(nextRetryDelayMs(-4, OP_ID) >= 5000);
});

test("notification previews hide financial detail unless explicitly approved as detailed", () => {
  const sensitive = { title: "Sale", safeTitle: "New sale recorded", message: "KES 12,500 sale at Main" };
  assert.equal(privacySafeNotificationPreview(sensitive), "New sale recorded");
  assert.equal(
    privacySafeNotificationPreview({ ...sensitive, preview: "detailed" }),
    "New sale recorded",
    "detailed preview without privacyApproved must stay hidden"
  );
  assert.equal(
    privacySafeNotificationPreview({ ...sensitive, preview: "detailed", privacyApproved: true }),
    "KES 12,500 sale at Main"
  );
});
