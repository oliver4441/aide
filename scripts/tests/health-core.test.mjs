import test from "node:test";
import assert from "node:assert/strict";
import {
  healthCore,
  HEALTH_VERSION,
  DATABASE_TIMEOUT_MS,
  parseHealthMode,
  checkDatabase,
  buildHealthResponse,
} from "../../src/lib/healthCore.mjs";

test("health contract exposes a stable version and a sane DB timeout", () => {
  assert.equal(HEALTH_VERSION, 1);
  assert.equal(healthCore.HEALTH_VERSION, 1);
  assert.ok(DATABASE_TIMEOUT_MS >= 500 && DATABASE_TIMEOUT_MS <= 10000);
});

test("parseHealthMode defaults to ready and recognises live spellings", () => {
  assert.equal(parseHealthMode(null), "ready");
  assert.equal(parseHealthMode(undefined), "ready");
  assert.equal(parseHealthMode(""), "ready");
  assert.equal(parseHealthMode(new URLSearchParams("")), "ready");

  for (const qs of ["live=1", "live=true", "probe=live", "mode=live", "deep=0", "deep=false"]) {
    assert.equal(parseHealthMode(new URLSearchParams(qs)), "live", qs);
  }
  // Plain objects and bare strings work too (route passes searchParams).
  assert.equal(parseHealthMode({ live: "1" }), "live");
  assert.equal(parseHealthMode("live"), "live");
  assert.equal(parseHealthMode({ live: "0" }), "ready");
});

test("healthy database -> 200 ok with latency, no error field", () => {
  const { httpStatus, body } = buildHealthResponse({
    database: { status: "up", latencyMs: 12.4 },
    timestamp: new Date("2030-01-01T00:00:00Z"),
    uptimeSeconds: 61.6,
    version: "1.0.13",
    commit: "abc1234",
    environment: "production",
  });

  assert.equal(httpStatus, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.ok, true);
  assert.equal(body.mode, "ready");
  assert.equal(body.service, "aide");
  assert.equal(body.timestamp, "2030-01-01T00:00:00.000Z");
  assert.equal(body.uptimeSeconds, 62);
  assert.equal(body.version, "1.0.13");
  assert.deepEqual(body.checks.database, { status: "up", latencyMs: 12 });
});

test("down database -> 503 error (monitors key off the status code)", () => {
  const { httpStatus, body } = buildHealthResponse({
    database: { status: "down", latencyMs: 3000, error: "timeout" },
  });

  assert.equal(httpStatus, 503);
  assert.equal(body.status, "error");
  assert.equal(body.ok, false);
  assert.deepEqual(body.checks.database, {
    status: "down",
    latencyMs: 3000,
    error: "timeout",
  });
});

test("live mode never reports a database failure and checks nothing", () => {
  const { httpStatus, body } = buildHealthResponse({
    mode: "live",
    database: { status: "down", latencyMs: 5, error: "unreachable" },
  });

  assert.equal(httpStatus, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mode, "live");
  assert.deepEqual(body.checks, {});
});

test("ready mode without a database result is down, not silently ok", () => {
  const { httpStatus, body } = buildHealthResponse({});
  assert.equal(httpStatus, 503);
  assert.equal(body.checks.database.status, "down");
  assert.equal(body.checks.database.error, "unreachable");
});

test("public payload cannot leak raw errors or unexpected fields", () => {
  const secret = "postgres://user:hunter2@db.internal.example:5432/neondb";
  const { body } = buildHealthResponse({
    database: {
      status: "down",
      latencyMs: 9,
      error: secret,
      connectionString: secret,
      host: "db.internal.example",
    },
  });

  const serialised = JSON.stringify(body);
  assert.ok(!serialised.includes("hunter2"), serialised);
  assert.ok(!serialised.includes("db.internal.example"), serialised);
  assert.ok(!serialised.includes("postgres://"), serialised);
  assert.equal(body.checks.database.error, "unreachable");
  assert.deepEqual(Object.keys(body.checks.database).sort(), [
    "error",
    "latencyMs",
    "status",
  ]);
});

test("checkDatabase reports up with measured latency", async () => {
  let tick = 1000;
  const result = await checkDatabase(async () => {
    tick += 7;
    return [{ "?column?": 1 }];
  }, { now: () => tick });

  assert.equal(result.status, "up");
  assert.equal(result.latencyMs, 7);
  assert.equal("error" in result, false);
});

test("checkDatabase collapses thrown errors to 'unreachable' (no message, no stack)", async () => {
  const result = await checkDatabase(async () => {
    throw new Error("Can't reach database server at db.internal.example:5432 (hunter2)");
  });

  assert.equal(result.status, "down");
  assert.equal(result.error, "unreachable");
  assert.ok(!JSON.stringify(result).includes("hunter2"));
  assert.ok(!JSON.stringify(result).includes("db.internal.example"));
});

test("checkDatabase times out a hung query instead of hanging the endpoint", async () => {
  const started = Date.now();
  const result = await checkDatabase(
    () => new Promise(() => {}), // never resolves
    { timeoutMs: 20 }
  );

  assert.equal(result.status, "down");
  assert.equal(result.error, "timeout");
  assert.ok(Date.now() - started < 1000, "probe must return promptly");
});
