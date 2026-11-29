import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RETENTION_DAYS,
  covers,
  shouldPurge,
  partitionRetention,
} from "../../src/lib/retention.mjs";

const now = Date.now();
const day = 24 * 60 * 60 * 1000;

function makeEvent(over, entityId = "s1") {
  return {
    createdAt: new Date(now - over * day),
    entityType: "sale",
    entityId,
    businessId: "b1",
    organizationId: null,
  };
}

test("default retention is 7 years and windows are in days", () => {
  assert.equal(DEFAULT_RETENTION_DAYS, 2555);
});

test("covers: all-scope active hold covers every tenant event", () => {
  assert.equal(
    covers(makeEvent(10), { active: true, scope: "all", businessId: "b1" }),
    true
  );
  // Different tenant is NOT covered.
  assert.equal(
    covers(makeEvent(10), { active: true, scope: "all", businessId: "b2" }),
    false
  );
  // Inactive holds never cover.
  assert.equal(
    covers(makeEvent(10), { active: false, scope: "all", businessId: "b1" }),
    false
  );
});

test("covers: entityType / entityId selectors match exactly", () => {
  const hold = { active: true, scope: "entityType", entityType: "sale", businessId: "b1" };
  assert.equal(covers(makeEvent(1), hold), true);
  assert.equal(covers({ ...makeEvent(1), entityType: "product" }, hold), false);
});

test("covers: dateRange bounds are inclusive", () => {
  const hold = {
    active: true,
    scope: "dateRange",
    businessId: "b1",
    dateFrom: new Date(now - 30 * day).toISOString(),
    dateTo: new Date(now - 2 * day).toISOString(),
  };
  assert.equal(covers(makeEvent(10), hold), true);
  assert.equal(covers(makeEvent(60), hold), false); // older than the window
});

test("shouldPurge purges old un-held events past retention", () => {
  const policy = { maxRetentionDays: 30 };
  assert.equal(shouldPurge(makeEvent(31), policy, []), true);
  assert.equal(shouldPurge(makeEvent(30), policy, []), false);
  // Fresh events never purge even with no policy.
  assert.equal(shouldPurge(makeEvent(1), undefined, []), false);
});

test("legal hold locks an old event against purge", () => {
  const policy = { maxRetentionDays: 30 };
  const hold = { active: true, scope: "all", businessId: "b1" };
  assert.equal(shouldPurge(makeEvent(100), policy, [hold]), false);
});

test("partitionRetention splits exactly, keeping held rows", () => {
  const events = [makeEvent(100), makeEvent(200), makeEvent(5)];
  const holds = [{ active: true, scope: "entityType", entityType: "sale", businessId: "b1" }];
  const { purgeable, retained } = partitionRetention(events, { maxRetentionDays: 30 }, holds);
  // entityType hold covers all sale events -> all retained.
  assert.equal(purgeable.length, 0);
  assert.equal(retained.length, 3);

  const { purgeable: p2, retained: r2 } = partitionRetention(
    [makeEvent(100, "s1"), makeEvent(200, "s2"), makeEvent(5, "s3")],
    { maxRetentionDays: 30 },
    [{ active: true, scope: "entityId", entityId: "s1", businessId: "b1" }]
  );
  // Only s1 (the 100-day event) is held; s2 (200-day) and fresh s3 purges/retains correctly.
  assert.equal(p2.length, 1);
  assert.equal(p2[0].entityId, "s2");
  assert.equal(r2.length, 2);
});
