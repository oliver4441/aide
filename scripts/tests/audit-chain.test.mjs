import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chainCanonical,
  hashEvent,
  buildChain,
  verifyChain,
  GENESIS_PREV_HASH,
  HASH_ALGORITHM,
  UNCHAINED_PLACEHOLDER,
  CHAIN_CANONICAL_FIELDS,
} from "../../src/lib/auditChain.mjs";

/** Build a minimal stored AuditEvent-shaped row. */
function row(over = {}) {
  return {
    id: over.id ?? "evt-1",
    action: over.action ?? "product.update",
    entityType: over.entityType ?? "Product",
    entityId: over.entityId ?? "prod-1",
    summary: over.summary ?? "Updated price",
    actorId: over.actorId ?? "user-1",
    businessId: over.businessId ?? "biz-1",
    organizationId: over.organizationId ?? null,
    createdAt: over.createdAt ?? "2026-11-29T10:00:00.000Z",
    hash: over.hash,
    prevHash: over.prevHash,
  };
}
const fieldsFor = (r) => r;

test("hashEvent produces a 64-char SHA-256 and is deterministic", () => {
  const payload = chainCanonical(row(), CHAIN_CANONICAL_FIELDS);
  const h1 = hashEvent(payload);
  const h2 = hashEvent(payload);
  assert.equal(h1.length, 64);
  assert.match(h1, /^[0-9a-f]+$/);
  assert.equal(h1, h2);
  assert.equal(HASH_ALGORITHM, "sha256");
  // Different payload => different hash.
  const h3 = hashEvent(chainCanonical(row({ summary: "Other" }), CHAIN_CANONICAL_FIELDS));
  assert.notEqual(h1, h3);
});

test("chain verifies a fresh multi-event chain", () => {
  const events = [row({ id: "a", businessId: "b1" }), row({ id: "b", businessId: "b1" }), row({ id: "c", businessId: "b1" })];
  const built = buildChain(events, fieldsFor, CHAIN_CANONICAL_FIELDS);
  const stored = events.map((e, i) => ({ ...e, hash: built[i].hash, prevHash: built[i].prevHash }));
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS);
  assert.equal(res.valid, true);
  assert.equal(res.events, 3);
  assert.equal(typeof res.chainRoot, "string");
  assert.equal(res.chainRoot.length, 64);
});

test("tampering with a middle summary breaks the chain", () => {
  const events = [row({ id: "a" }), row({ id: "b", summary: "original" }), row({ id: "c" })];
  const built = buildChain(events, fieldsFor, CHAIN_CANONICAL_FIELDS);
  const stored = events.map((e, i) => ({ ...e, hash: built[i].hash, prevHash: built[i].prevHash }));
  // Tamper with row b's summary after the chain was built.
  stored[1] = { ...stored[1], summary: "TAMPERED" };
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS);
  assert.equal(res.valid, false);
  assert.equal(res.brokenAtIndex, 1);
  assert.equal(res.brokenId, "b");
});

test("an altered historical row breaks every subsequent link", () => {
  const events = [row({ id: "a" }), row({ id: "b" }), row({ id: "c" })];
  const built = buildChain(events, fieldsFor, CHAIN_CANONICAL_FIELDS);
  const stored = events.map((e, i) => ({ ...e, hash: built[i].hash, prevHash: built[i].prevHash }));
  stored[0] = { ...stored[0], action: "product.delete" };
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS);
  assert.equal(res.valid, false);
  assert.equal(res.brokenAtIndex, 0);
});

test("a rewritten prevHash breaks linkage", () => {
  const events = [row({ id: "a" }), row({ id: "b" })];
  const built = buildChain(events, fieldsFor, CHAIN_CANONICAL_FIELDS);
  const stored = events.map((e, i) => ({ ...e, hash: built[i].hash, prevHash: built[i].prevHash }));
  stored[1] = { ...stored[1], prevHash: "f".repeat(64) };
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS);
  assert.equal(res.valid, false);
  assert.equal(res.brokenAtIndex, 1);
});

test("unchained (backfilled) rows are trusted only with trustUnchained and never after a chained row", () => {
  const backfilled = [
    row({ id: "p1", hash: UNCHAINED_PLACEHOLDER, prevHash: GENESIS_PREV_HASH }),
    row({ id: "p2", hash: UNCHAINED_PLACEHOLDER, prevHash: UNCHAINED_PLACEHOLDER }),
    row({ id: "x", hash: UNCHAINED_PLACEHOLDER, prevHash: UNCHAINED_PLACEHOLDER }),
  ];
  // Without trustUnchained, any placeholder is a failure.
  assert.equal(verifyChain(backfilled, fieldsFor, CHAIN_CANONICAL_FIELDS).valid, false);
  // With trustUnchained, placeholders re-chain deterministically.
  const trusted = verifyChain(backfilled, fieldsFor, CHAIN_CANONICAL_FIELDS, { trustUnchained: true });
  assert.equal(trusted.valid, true);
  // A placeholder after a real chained row is tampering even when trusted.
  const real = row({ id: "r", hash: "a".repeat(64), prevHash: GENESIS_PREV_HASH });
  const mixed = [real, row({ id: "q", hash: UNCHAINED_PLACEHOLDER, prevHash: "a".repeat(64) })];
  assert.equal(verifyChain(mixed, fieldsFor, CHAIN_CANONICAL_FIELDS, { trustUnchained: true }).valid, false);
});

test("GENESIS_PREV_HASH is a 64-char zero string", () => {
  assert.equal(GENESIS_PREV_HASH, "0".repeat(64));
});

/**
 * Simulate the insertChained append rule: read the LAST row in verification
 * order, set prevHash to its stored hash, hash the new canonical payload.
 */
function appendSequential(events, startPrevHash = GENESIS_PREV_HASH) {
  const stored = [];
  let prevHash = startPrevHash;
  for (const e of events) {
    const hash = hashEvent(chainCanonical(e, CHAIN_CANONICAL_FIELDS), prevHash);
    stored.push({ ...e, hash, prevHash });
    prevHash = hash;
  }
  return stored;
}

test("sequential appends (last-row predecessor) produce a verifiable chain", () => {
  // Regression: reading the FIRST row as predecessor (old `orderBy: asc`)
  // makes every event link to the same row and verification breaks at index 2.
  const events = [
    row({ id: "e1" }),
    row({ id: "e2", action: "sale.create" }),
    row({ id: "e3", summary: "Third event" }),
    row({ id: "e4", action: "product.delete" }),
  ];
  const stored = appendSequential(events);
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS);
  assert.equal(res.valid, true, res.brokenAtIndex !== undefined ? `broken at ${res.brokenAtIndex}` : "");
  assert.equal(res.events, 4);
  // Each prevHash equals the preceding row's hash.
  for (let i = 1; i < stored.length; i++) {
    assert.equal(stored[i].prevHash, stored[i - 1].hash);
  }
});

test("a chain appended after backfilled placeholders verifies", () => {
  const placeholders = [
    row({ id: "p1", hash: UNCHAINED_PLACEHOLDER, prevHash: GENESIS_PREV_HASH }),
    row({ id: "p2", hash: UNCHAINED_PLACEHOLDER, prevHash: UNCHAINED_PLACEHOLDER }),
  ];
  // insertChained reads the last row's stored hash ('0') as the predecessor
  // for the first real event after migration.
  const appended = appendSequential([
    row({ id: "n1", action: "sale.create" }),
    row({ id: "n2", action: "sale.create", summary: "Second" }),
  ], UNCHAINED_PLACEHOLDER);
  assert.equal(appended[0].prevHash, UNCHAINED_PLACEHOLDER);
  const stored = [...placeholders, ...appended];
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS, { trustUnchained: true });
  assert.equal(res.valid, true, res.brokenAtIndex !== undefined ? `broken at ${res.brokenAtIndex}` : "");
  assert.equal(res.events, 4);
});

test("a placeholder after real chained rows is still tampering", () => {
  const stored = appendSequential([row({ id: "r1" }), row({ id: "r2" })]);
  stored.push(row({ id: "injected", hash: UNCHAINED_PLACEHOLDER, prevHash: stored[1].hash }));
  const res = verifyChain(stored, fieldsFor, CHAIN_CANONICAL_FIELDS, { trustUnchained: true });
  assert.equal(res.valid, false);
  assert.equal(res.brokenAtIndex, 2);
});
