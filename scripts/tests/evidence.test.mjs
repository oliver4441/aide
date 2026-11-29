import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEvidencePackage,
  verifyEvidencePackage,
  chainFieldsFor,
  deterministicJson,
} from "../../src/lib/evidence.mjs";
import {
  hashEvent,
  chainCanonical,
  CHAIN_CANONICAL_FIELDS,
  GENESIS_PREV_HASH,
} from "../../src/lib/auditChain.mjs";

const base = { id: "e1", action: "user.login", entityType: "User", entityId: "u1", summary: "login ok", actorId: "a1", businessId: "b1", organizationId: null, createdAt: new Date("2026-01-01T00:00:00Z") };

// Simulate a chain of 3 events (as stored by the app).
const events = [];
let prevHash = GENESIS_PREV_HASH;
for (let i = 0; i < 3; i++) {
  const createdAt = new Date(Date.UTC(2026, 0, 1 + i, 0, 0, 0));
  const event = { ...base, id: `e${i + 1}`, createdAt, entityId: `u${i + 1}` };
  const canonical = chainCanonical(chainFieldsFor(event), CHAIN_CANONICAL_FIELDS);
  const hash = hashEvent(canonical, prevHash);
  events.push({ ...event, hash, prevHash });
  prevHash = hash;
}

test("package embeds all events, valid chain and a checksum", () => {
  const { package: pkg } = buildEvidencePackage({ scope: "business", scopeId: "b1", events });
  assert.equal(pkg.version, 1);
  assert.equal(pkg.scope.scopeId, "b1");
  assert.equal(pkg.totals.events, 3);
  assert.equal(pkg.verification.valid, true);
  assert.equal(pkg.chain.end, events[2].hash);
  assert.equal(pkg.events.length, 3);
  assert.ok(pkg.checksum);
});

test("package records a broken link as invalid", () => {
  const tampered = events.map((e, i) => (i === 1 ? { ...e, hash: "0".repeat(64) } : e));
  const { package: pkg } = buildEvidencePackage({ scope: "business", scopeId: "b1", events: tampered });
  assert.equal(pkg.verification.valid, false);
  assert.equal(pkg.verification.brokenAtIndex, 1);
});

test("verifyEvidencePackage independently verifies an untampered package", () => {
  const { package: pkg } = buildEvidencePackage({ scope: "business", scopeId: "b1", events });
  const result = verifyEvidencePackage(pkg);
  assert.equal(result.ok, true);
  assert.equal(result.valid, true);
  assert.equal(result.brokenAtIndex, -1);
  assert.equal(result.chainRoot, events[2].hash);
});

test("HMAC signature validates when secret matches and fails otherwise", () => {
  const secret = "evidence-secret";
  const { package: pkg } = buildEvidencePackage({ scope: "business", scopeId: "b1", events, signWith: secret });
  assert.equal(pkg.signature.algorithm, "hmac-sha256");
  const good = verifyEvidencePackage(pkg, secret);
  assert.equal(good.signatureValid, true);
  const bad = verifyEvidencePackage(pkg, "wrong-secret");
  assert.equal(bad.signatureValid, false);
});

test("deterministicJson is stable under key reordering", () => {
  const a = deterministicJson({ x: 1, y: 2 }, ["x", "y"]);
  const b = deterministicJson({ y: 2, x: 1 }, ["x", "y"]);
  assert.equal(a, b);
});
