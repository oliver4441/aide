/**
 * AIDE-UX-08 (#162): server-side sync telemetry helpers.
 *
 * Pure module (.mjs — repo target is CommonJS/ES5) so device status and
 * retry scheduling rules are unit-testable without a browser or a database.
 *
 * Device status is derived entirely from timestamps the server already
 * records (lastSeenAt / lastSuccessAt) — never from a client-supplied
 * `status` field — so a stale or malicious client cannot claim to be
 * healthy.
 */

export const DEVICE_STATUS = Object.freeze({
  ONLINE: "online",
  STALE: "stale",
  OFFLINE: "offline",
  UNKNOWN: "unknown",
});

/** A device is "online" if it pushed a heartbeat within this window. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

/** A device is merely "stale" (still healthy-ish) within this longer window. */
export const STALE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Derive a device status from its last-seen and last-success timestamps.
 * `now` is injected so tests are deterministic.
 */
export function deviceStatus(lastSeenAt, lastSuccessAt, nowIso) {
  const now = nowIso ? new Date(nowIso).getTime() : Date.now();
  const seen = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
  if (!seen) return DEVICE_STATUS.UNKNOWN;
  const age = now - seen;

  if (age <= ONLINE_WINDOW_MS) return DEVICE_STATUS.ONLINE;
  if (age <= STALE_WINDOW_MS) return DEVICE_STATUS.STALE;

  // Anything that has succeeded at least once is "offline" (it is real but
  // gone quiet); something we have only ever seen a heartbeat from (never a
  // success) is just "unknown" until it proves it can sync.
  const success = lastSuccessAt ? new Date(lastSuccessAt).getTime() : 0;
  if (success > 0) return DEVICE_STATUS.OFFLINE;
  return DEVICE_STATUS.UNKNOWN;
}

/**
 * Sanitise a client-supplied device name / platform / app version. Rejects
 * anything longer than the DB column or containing control chars. Unknown
 * becomes null so the DB keeps its default.
 */
export function sanitizeDeviceField(value, maxLen) {
  if (value === null || value === undefined) return null;
  let text = String(value).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!text) return null;
  if (maxLen && text.length > maxLen) text = text.slice(0, maxLen);
  return text;
}

/**
 * Bounded exponential backoff with jitter for retry scheduling.
 * Returns the delay in ms before the NEXT attempt should be allowed.
 *
 *   delay = min(base * 2^attempt, cap) * (0.5 + random()/2)
 *
 * Attempt = number of failed attempts already made (0 => base delay).
 */
export function retryDelayMs(attempt, baseMs = 5000, capMs = 5 * 60 * 1000) {
  const exponential = Math.min(baseMs * Math.pow(2, Math.max(0, attempt)), capMs);
  const jitter = 0.5 + Math.random() / 2;
  return Math.round(exponential * jitter);
}

/**
 * Deterministic variant (for tests/other schedules): returns the full range
 * [min, max] so callers can pick a fixed point if they need reproducibility.
 */
export function retryDelayRange(attempt, baseMs = 5000, capMs = 5 * 60 * 1000) {
  const exponential = Math.min(baseMs * Math.pow(2, Math.max(0, attempt)), capMs);
  return { min: Math.round(exponential * 0.5), max: Math.round(exponential) };
}

/** True when an operation with this error category should be retried. */
export function isRetryableCategory(category) {
  return (
    category === "network" ||
    category === "server" ||
    category === "expired_session"
  );
}

export const syncTelemetry = Object.freeze({
  DEVICE_STATUS,
  ONLINE_WINDOW_MS,
  STALE_WINDOW_MS,
  deviceStatus,
  sanitizeDeviceField,
  retryDelayMs,
  retryDelayRange,
  isRetryableCategory,
});
