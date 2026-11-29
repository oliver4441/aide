/**
 * AIDE-UX-08: sync operation lifecycle, error classification and diagnostics.
 *
 * Pure module (.mjs — repo target is ES5/CommonJS) so the classification and
 * redaction rules are unit-testable without a browser or a database.
 *
 * Every mutation in the outbox has a stable client-generated recordId. The
 * server's handlers key on that id (findUnique -> return if present), so a
 * retried sale/stock mutation is naturally idempotent. We still separate
 * "retryable" from "permanent" so quarantined rows are never replayed blindly.
 */

export const SYNC_STATE = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in_flight",
  RETRY: "retry",
  QUARANTINED: "quarantined",
  SYNCED: "synced",
  CONFLICT: "conflict",
});

export const ERROR_CATEGORY = Object.freeze({
  AUTH: "authentication",
  NETWORK: "network",
  VALIDATION: "validation",
  CONFLICT: "conflict",
  SERVER: "server",
  EXPIRED_SESSION: "expired_session",
  UNSUPPORTED_SCHEMA: "unsupported_schema",
  UNKNOWN: "unknown",
});

/** Categories where a bounded retry can reasonably succeed. */
const RETRYABLE = new Set([
  ERROR_CATEGORY.NETWORK,
  ERROR_CATEGORY.SERVER,
  ERROR_CATEGORY.EXPIRED_SESSION,
]);

/** Tables whose mutations are financial/inventory records. Retries are still
 *  safe because the server dedupes by client recordId, but the UI must say so. */
const SENSITIVE_TABLES = new Set([
  "sales",
  "saleItems",
  "products",
  "stockAdjustments",
  "stockAdjustmentLines",
  "paymentAllocations",
  "refunds",
  "refundLines",
  "splitPayments",
]);

const REDACTIONS = [
  // Bearer tokens and auth headers.
  [/Bearer\s+[\w.+-]+/gi, "Bearer [REDACTED]"],
  [/(authorization|x-api-key|api[_-]?key|token|secret|password|passcode)\s*[:=]\s*["']?[^\s,;"'}]+/gi, "$1=[REDACTED]"],
  // Emails — keep the shape but drop the address.
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]"],
  // Long base64-ish blobs (image data URLs etc).
  [/data:[^;\s]+;base64,[A-Za-z0-9+/=]{40,}/g, "[DATA_REDACTED]"],
];

/** Redact PII/secrets from an arbitrary error message before it is stored. */
export function redactMessage(value) {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : String(value?.message ?? value);
  for (const [pattern, replacement] of REDACTIONS) {
    text = text.replace(pattern, replacement);
  }
  // Cap length so a runaway response body can't flood the health page.
  if (text.length > 400) text = `${text.slice(0, 397)}...`;
  return text;
}

/**
 * Classify an error into an actionable category.
 *
 * Matches are ordered most-specific first: an auth failure is not a generic
 * network failure even though both surface as HTTP errors.
 */
export function classifyError(input) {
  const source = input instanceof Error
    ? input.message
    : typeof input === "string"
      ? input
      : (input?.message ?? input?.error ?? input?.reason ?? "");
  const raw = typeof source === "string" ? source : String(source);
  const status = Number(input?.status ?? input?.response?.status ?? 0);
  const text = raw.toLowerCase();

  let category = ERROR_CATEGORY.UNKNOWN;
  if (status === 401 || status === 403 || /\bforbidden\b|\bunauthorized\b|\bnot\s+permitted\b|\binsufficient\s+permission/.test(text)) {
    category = ERROR_CATEGORY.AUTH;
  } else if (status === 410 || /\bexpired\b|\bsession\s+expired\b|\btoken\s+expired\b/.test(text)) {
    category = ERROR_CATEGORY.EXPIRED_SESSION;
  } else if (/\bschema\b|\bunsupported\s+version\b|\bmigration\b|\bincompatible\s+(client|app)\b/.test(text)) {
    category = ERROR_CATEGORY.UNSUPPORTED_SCHEMA;
  } else if (/\bconflict\b|\bversion\s+mismatch\b|\bconcurrent\s+update\b/.test(text)) {
    category = ERROR_CATEGORY.CONFLICT;
  } else if (/\bvalidation\b|\binvalid\s+|\brequired\b|\bmust\s+be\b|\bfailed\s+validation\b/.test(text)) {
    category = ERROR_CATEGORY.VALIDATION;
  } else if (status >= 500 || /\bserver\s+error\b|\bfetch\s+failed\b|\bnetwork\b|\boffline\b|\btimeout\b|\bconnection\b|\beconnreset\b/.test(text)) {
    category = status >= 500 ? ERROR_CATEGORY.SERVER : ERROR_CATEGORY.NETWORK;
  } else if (status === 0 && /\bfailed\s+to\s+fetch\b/.test(text)) {
    category = ERROR_CATEGORY.NETWORK;
  }

  return {
    category,
    retryable: RETRYABLE.has(category),
    message: redactMessage(raw),
  };
}

/**
 * Summarize outbox rows for the health page. Counts are derived lazily from
 * the queue so the page is accurate after reconnects and app restarts.
 */
export function summarizeQueue(items, options = {}) {
  const byState = Object.fromEntries(Object.values(SYNC_STATE).map((s) => [s, 0]));
  const byCategory = Object.fromEntries(Object.values(ERROR_CATEGORY).map((c) => [c, 0]));
  const retryable = [];
  const quarantined = [];
  let lastAttemptAt = null;
  let oldestPendingAt = null;

  for (const item of items ?? []) {
    const state = String(item.status ?? SYNC_STATE.PENDING).toLowerCase();
    if (state in byState) byState[state] += 1;

    const classification = item.error ? classifyError(item.error) : null;
    if (classification) byCategory[classification.category] += 1;

    const at = String(item.updatedAt ?? item.timestamp ?? "");
    if (at && (!lastAttemptAt || at > lastAttemptAt)) lastAttemptAt = at;
    if ((state === SYNC_STATE.PENDING || state === SYNC_STATE.RETRY) &&
        (!oldestPendingAt || at < oldestPendingAt)) oldestPendingAt = at;

    if (state === SYNC_STATE.QUARANTINED) {
      quarantined.push(item);
    } else if ((state === SYNC_STATE.PENDING || state === SYNC_STATE.RETRY) &&
               (!classification || classification.retryable)) {
      retryable.push(item);
    }
  }

  return {
    total: (items ?? []).length,
    byState,
    byCategory,
    retryableCount: retryable.length,
    quarantinedCount: quarantined.length,
    failedCount: quarantined.length + byState[SYNC_STATE.RETRY],
    lastAttemptAt,
    oldestPendingAt,
  };
}

/**
 * Returns only outbox rows that are safe to enqueue for another attempt.
 * Quarantined rows, conflicts and permanent validation/auth failures are
 * excluded. Sensitive tables are guarded by an explicit `acknowledgeSensitive`
 * flag so a UI bulk action cannot silently replay financial data.
 */
export function safeRetryCandidates(items, options = {}) {
  return (items ?? []).filter((item) => {
    const state = String(item.status ?? SYNC_STATE.PENDING).toLowerCase();
    if (state !== SYNC_STATE.PENDING && state !== SYNC_STATE.RETRY) return false;
    if (SENSITIVE_TABLES.has(item.table) && !options.acknowledgeSensitive) return false;
    if (!item.error) return true;
    return classifyError(item.error).retryable;
  });
}

/** Stable, non-reversible diagnostic reference from a message + scope. */
export function diagnosticRef(scope, message) {
  // FNV-1a over a small sanitized string; hex, 10 chars. Not security-sensitive.
  const text = `${scope ?? ""}|${redactMessage(message)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `diag_${h.toString(16).padStart(8, "0")}`;
}

export const syncHealth = Object.freeze({
  SYNC_STATE,
  ERROR_CATEGORY,
  redactMessage,
  classifyError,
  summarizeQueue,
  safeRetryCandidates,
  diagnosticRef,
});
