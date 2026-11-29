import test from "node:test";
import assert from "node:assert/strict";
import {
  statusCore,
  SYSTEM_SERVICES,
  computeOverallState,
  isStale,
  publicComponent,
  publicIncidentSummary,
  publicMaintenance,
  INCIDENT_SEVERITY,
  INCIDENT_STATUS,
  MAINTENANCE_STATUS,
} from "../../src/lib/statusCore.mjs";

test("status contract exposes a stable version and canonical services", () => {
  assert.equal(statusCore.STATUS_VERSION, 1);
  assert.ok(SYSTEM_SERVICES.length >= 8);
  const keys = new Set(SYSTEM_SERVICES.map((s) => s.key));
  for (const want of ["web-app", "auth", "database", "background-jobs", "file-storage", "notifications", "integrations", "sync"]) {
    assert.ok(keys.has(want), `missing service ${want}`);
  }
});

test("overall state starts operational and escalates with severity", () => {
  const base = { components: [], incidents: [] };
  assert.equal(computeOverallState(base), "OPERATIONAL");

  const degraded = computeOverallState({
    components: [{ key: "db", label: "db", state: "DEGRADED" }],
    incidents: [],
  });
  assert.equal(degraded, "DEGRADED");

  const critical = computeOverallState({
    components: [],
    incidents: [{ severity: "CRITICAL", status: "INVESTIGATING" }],
  });
  assert.equal(critical, "MAJOR_OUTAGE");

  const partialByMajor = computeOverallState({
    components: [],
    incidents: [{ severity: "MAJOR", status: "MONITORING" }],
  });
  assert.equal(partialByMajor, "PARTIAL_OUTAGE");
});

test("resolved incidents do not drag overall state down", () => {
  const resolvedCritical = computeOverallState({
    components: [],
    incidents: [{ severity: "CRITICAL", status: "RESOLVED" }],
  });
  assert.equal(resolvedCritical, "OPERATIONAL");
});

test("stale monitoring is unknown, never operational", () => {
  assert.equal(isStale(null, Date.now(), 1000), true);
  const old = new Date(Date.now() - 60000).toISOString();
  assert.equal(isStale({ lastCheckedAt: old }, Date.now(), 5000), true);
  const fresh = new Date().toISOString();
  assert.equal(isStale({ lastCheckedAt: fresh }, Date.now(), 5000), false);
});

test("public projections drop private fields", () => {
  const c = publicComponent({
    key: "auth",
    label: "Authentication",
    state: "OPERATIONAL",
    note: "all good",
    lastCheckedAt: new Date().toISOString(),
  });
  assert.deepEqual(Object.keys(c || {}).sort(), ["key", "label", "note", "lastCheckedAt", "state", "stale"].sort());

  const inc = publicIncidentSummary({
    id: "x",
    title: "t",
    severity: "MINOR",
    status: "RESOLVED",
    createdAt: new Date(),
    components: [{ key: "auth" }],
  });
  assert.equal(inc?.components.length, 1);
  assert.equal("summary" in (inc ?? {}), false);
});

test("maintenance projection formats ISO timestamps", () => {
  const start = new Date("2030-01-01T00:00:00Z");
  const end = new Date("2030-01-01T04:00:00Z");
  const m = publicMaintenance({
    id: "m1",
    title: "DB upgrade",
    status: "SCHEDULED",
    scheduledStart: start,
    scheduledEnd: end,
    components: [{ key: "database" }],
  });
  assert.equal(m?.status, "SCHEDULED");
  assert.equal(m?.scheduledStart, start.toISOString());
  assert.equal(m?.components.length, 1);
});

test("enums expose the documented states", () => {
  assert.deepEqual(Object.values(INCIDENT_SEVERITY), ["INFO", "MINOR", "MAJOR", "CRITICAL"]);
  assert.deepEqual(Object.values(INCIDENT_STATUS), ["INVESTIGATING", "IDENTIFIED", "MONITORING", "RESOLVED"]);
  assert.ok(MAINTENANCE_STATUS.SCHEDULED);
});
