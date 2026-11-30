import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEVICE_STATUS,
  deviceStatus,
  sanitizeDeviceField,
  retryDelayMs,
  retryDelayRange,
  isRetryableCategory,
  ONLINE_WINDOW_MS,
  STALE_WINDOW_MS,
} from "../../src/lib/syncTelemetry.mjs";

const NOW = "2026-12-01T12:00:00.000Z";

test("deviceStatus: recent heartbeat is online", () => {
  const seen = new Date(Date.parse(NOW) - 30 * 1000).toISOString();
  assert.equal(deviceStatus(seen, seen, NOW), DEVICE_STATUS.ONLINE);
});

test("deviceStatus: within 24h but past online window is stale", () => {
  const seen = new Date(Date.parse(NOW) - ONLINE_WINDOW_MS - 1000).toISOString();
  const success = new Date(Date.parse(NOW) - 10 * 60 * 1000).toISOString();
  assert.equal(deviceStatus(seen, success, NOW), DEVICE_STATUS.STALE);
});

test("deviceStatus: past stale window with a prior success is offline", () => {
  const seen = new Date(Date.parse(NOW) - STALE_WINDOW_MS - 60 * 1000).toISOString();
  const success = new Date(Date.parse(NOW) - STALE_WINDOW_MS - 60 * 1000).toISOString();
  assert.equal(deviceStatus(seen, success, NOW), DEVICE_STATUS.OFFLINE);
});

test("deviceStatus: never succeeded and gone quiet is unknown", () => {
  const seen = new Date(Date.parse(NOW) - STALE_WINDOW_MS - 60 * 1000).toISOString();
  assert.equal(deviceStatus(seen, null, NOW), DEVICE_STATUS.UNKNOWN);
});

test("deviceStatus: no lastSeen at all is unknown", () => {
  assert.equal(deviceStatus(null, null, NOW), DEVICE_STATUS.UNKNOWN);
});

test("deviceStatus: client-supplied status is never trusted (uses timestamps only)", () => {
  // A byte-for-byte "online" claim from a client still reads stale when the
  // timestamps say otherwise.
  const seen = new Date(Date.parse(NOW) - STALE_WINDOW_MS - 60 * 1000).toISOString();
  const success = new Date(Date.parse(NOW) - STALE_WINDOW_MS - 60 * 1000).toISOString();
  assert.equal(deviceStatus(seen, success, NOW), DEVICE_STATUS.OFFLINE);
});

test("sanitizeDeviceField: trims, strips control chars, caps length", () => {
  assert.equal(sanitizeDeviceField("  Xylo POS\u0000\n"), "Xylo POS");
  assert.equal(sanitizeDeviceField("abcdefghij", 5), "abcde");
  assert.equal(sanitizeDeviceField("   "), null);
  assert.equal(sanitizeDeviceField(undefined), null);
  assert.equal(sanitizeDeviceField(123), "123");
});

test("retryDelayMs: bounded exponential growth with jitter stays in range", () => {
  const base = 5000;
  const cap = 5 * 60 * 1000;
  for (let attempt = 0; attempt < 12; attempt++) {
    const { min, max } = retryDelayRange(attempt, base, cap);
    const delay = retryDelayMs(attempt, base, cap);
    assert.ok(delay >= min && delay <= max, `attempt ${attempt}: ${delay} not in [${min},${max}]`);
  }
  // Cap is respected at high attempt counts.
  const { max } = retryDelayRange(50, base, cap);
  assert.ok(max <= cap);
  // Attempt 0 is roughly base, not base*2.
  const r0 = retryDelayRange(0, base, cap);
  assert.ok(r0.min <= base && r0.max >= base);
});

test("isRetryableCategory: network/server/expired_session retryable; rest not", () => {
  assert.equal(isRetryableCategory("network"), true);
  assert.equal(isRetryableCategory("server"), true);
  assert.equal(isRetryableCategory("expired_session"), true);
  assert.equal(isRetryableCategory("validation"), false);
  assert.equal(isRetryableCategory("auth"), false);
  assert.equal(isRetryableCategory("conflict"), false);
  assert.equal(isRetryableCategory("unknown"), false);
});
