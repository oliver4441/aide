import { createHash } from "node:crypto";

/**
 * Shared multi-platform sync contract (Stage 2).
 *
 * Pure JavaScript so the exact same rules can be exercised by Node tests,
 * Next.js API routes and documentation without a build step. Android's
 * SyncOutboxPolicy.kt mirrors the state machine and backoff formula.
 */

export const API_VERSION = "1";
export const SUPPORTED_API_VERSIONS = Object.freeze(["1"]);
export const MAX_OPERATIONS_PER_BATCH = 200;
export const MAX_OPERATION_PAYLOAD_BYTES = 512 * 1024;

/** Client outbox states (Android + Web + Desktop). */
export const OPERATION_STATES = Object.freeze({
  PENDING: "PENDING",
  SYNCING: "SYNCING",
  SYNCHRONIZED: "SYNCHRONIZED",
  FAILED: "FAILED",
  CONFLICT: "CONFLICT",
});

/** Server ledger states. APPLIED is the exactly-once accounting guarantee. */
export const SERVER_OPERATION_STATES = Object.freeze({
  APPLIED: "APPLIED",
  CONFLICT: "CONFLICT",
  FAILED: "FAILED",
  REJECTED: "REJECTED",
});

/** Entities accepted by POST /api/v1/sync, with required server-side permissions. */
export const OPERATION_PERMISSIONS = Object.freeze({
  "sale:create": "SALE_CREATE",
  "product:create": "PRODUCT_CREATE",
  "product:update": "PRODUCT_UPDATE",
  "product:delete": "PRODUCT_DELETE",
  "category:create": "PRODUCT_CREATE",
  "category:update": "PRODUCT_UPDATE",
  "category:delete": "PRODUCT_DELETE",
  "customer:create": "CUSTOMER_CREATE",
  "customer:update": "CUSTOMER_UPDATE",
  "customer:delete": "CUSTOMER_DELETE",
  "supplier:create": "SUPPLIER_CREATE",
  "supplier:update": "SUPPLIER_UPDATE",
  "supplier:delete": "SUPPLIER_DELETE",
  "invoice:create": "SALE_CREATE",
  "payment:create": "CUSTOMER_UPDATE",
  "expense:create": "JOURNAL_CREATE",
  "stock_movement:create": "STOCK_ADJUST_CREATE",
  "activity:create": "CUSTOMER_READ",
});

export const SUPPORTED_ENTITIES = Object.freeze(
  Array.from(new Set(Object.keys(OPERATION_PERMISSIONS).map((k) => k.split(":")[0]))).sort()
);

export const SUPPORTED_ACTIONS = Object.freeze(["create", "update", "delete"]);

export const PLATFORM_CAPABILITIES = Object.freeze({
  apiVersion: API_VERSION,
  auth: {
    methods: ["nextauth-cookie", "bearer-jwt"],
    mfa: "totp",
    sessionRevocation: "tokenVersion",
  },
  context: ["organizationId", "businessId", "branchId", "warehouseId", "terminalId"],
  sync: {
    endpoint: "/api/v1/sync",
    statusEndpoint: "/api/sync/status",
    legacyEndpoint: "/api/sync",
    idempotency: "operationId",
    exactlyOncePosting: true,
    maxOperationsPerBatch: MAX_OPERATIONS_PER_BATCH,
    entities: SUPPORTED_ENTITIES,
  },
  financialAuthority: "server",
  clientPostingAllowed: false,
  notificationPreviewPolicy: "privacy-safe-by-default",
});

const OPERATION_ID_RE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|op_[A-Za-z0-9_-]{8,96})$/i;

/** Deterministic JSON: object keys sorted recursively, arrays preserved. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

/**
 * Tamper-evidence digest over the canonical operation envelope. Not a MAC:
 * its purpose is to detect corrupted/replayed/altered payloads between a
 * client's encrypted outbox and the authoritative ledger.
 */
export function operationDigest(envelope) {
  const canonical = canonicalJson({
    operationId: envelope.operationId,
    businessId: envelope.businessId ?? null,
    entity: envelope.entity,
    entityId: envelope.entityId,
    action: envelope.action,
    payload: envelope.payload ?? {},
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function verifyOperationDigest(envelope, expectedDigest) {
  if (!expectedDigest) return true; // legacy clients may omit it
  if (typeof expectedDigest !== "string" || !/^[0-9a-f]{64}$/i.test(expectedDigest)) return false;
  return operationDigest(envelope) === expectedDigest.toLowerCase();
}

/**
 * Validate and normalise a v1 sync batch. Rejects duplicate operationIds in
 * the same batch so one submission cannot apply the same intent twice.
 */
export function normalizeOperations(body) {
  if (!body || !Array.isArray(body.operations)) {
    return { ok: false, error: "operations array is required" };
  }
  if (body.operations.length > MAX_OPERATIONS_PER_BATCH) {
    return { ok: false, error: `At most ${MAX_OPERATIONS_PER_BATCH} operations per batch` };
  }

  const seen = new Set();
  const operations = [];
  for (const raw of body.operations) {
    if (!raw || typeof raw !== "object") {
      return { ok: false, error: "Each operation must be an object" };
    }
    const operationId = String(raw.operationId ?? "").trim();
    if (!OPERATION_ID_RE.test(operationId)) {
      return { ok: false, error: "operationId must be a UUID or op_<8-96 url-safe chars>" };
    }
    if (seen.has(operationId)) {
      return { ok: false, error: `Duplicate operationId in batch: ${operationId}` };
    }
    seen.add(operationId);

    const entity = String(raw.entity ?? "").trim();
    const action = String(raw.action ?? "").trim().toLowerCase();
    const key = `${entity}:${action}`;
    if (!Object.prototype.hasOwnProperty.call(OPERATION_PERMISSIONS, key)) {
      return { ok: false, error: `Unsupported sync operation: ${key}` };
    }
    const entityId = String(raw.entityId ?? raw.payload?.id ?? "").trim();
    if (!entityId || entityId.length > 160) {
      return { ok: false, error: `entityId is required for ${key}` };
    }
    const payload = raw.payload && typeof raw.payload === "object" ? raw.payload : {};
    const size = Buffer.byteLength(canonicalJson(payload), "utf8");
    if (size > MAX_OPERATION_PAYLOAD_BYTES) {
      return { ok: false, error: "Operation payload exceeds maximum size" };
    }
    const digest = raw.digest === undefined ? null : String(raw.digest);
    const envelope = {
      operationId,
      entity,
      entityId,
      action,
      payload,
      clientTimestamp: raw.clientTimestamp ?? null,
      expectedVersion: raw.expectedVersion ?? null,
      digest,
    };
    operations.push(envelope);
  }
  return { ok: true, operations };
}

/**
 * Decide what the server must do with an operation given its ledger row.
 * APPLIED + matching digest = safe no-op with cached result (idempotency).
 * APPLIED + mismatched digest = REJECTED (tampering / collision).
 * FAILED = retryable with the same operationId (transient failure).
 */
export function evaluateOperation(existing, incoming, businessId) {
  if (!existing) return { decision: "APPLY", reason: "new-operation" };
  if (!verifyOperationDigest(incoming, existing.digest ?? incoming.digest)) {
    return { decision: "REJECTED", reason: "operation-digest-mismatch" };
  }
  switch (existing.status) {
    case "APPLIED":
      return { decision: "DUPLICATE", reason: "already-applied", result: existing.result };
    case "CONFLICT":
      return { decision: "CONFLICT", reason: "manual-review-required", result: existing.result };
    case "REJECTED":
      return { decision: "REJECTED", reason: existing.error || "previously-rejected" };
    case "FAILED":
      return { decision: "APPLY", reason: "retry-after-failure" };
    default:
      return { decision: "APPLY", reason: "unknown-status" };
  }
}

/** Explicit conflict detection for optimistic edits (no silent overwrite). */
export function hasVersionConflict(expectedVersion, serverUpdatedAt) {
  if (expectedVersion === undefined || expectedVersion === null || expectedVersion === "") {
    return false;
  }
  const expected = typeof expectedVersion === "number" ? expectedVersion : new Date(String(expectedVersion)).getTime();
  const server = typeof serverUpdatedAt === "number" ? serverUpdatedAt : new Date(String(serverUpdatedAt)).getTime();
  if (Number.isNaN(expected) || Number.isNaN(server)) return false;
  return expected !== server;
}

/**
 * Verify a client-supplied branch/location is inside the caller's accessible
 * business set. Branch context is always resolved server-side; a client may
 * only narrow scope, never widen it.
 */
export function isBranchWithinScope(requestedBranchId, accessibleBusinessIds) {
  if (!requestedBranchId) return true;
  return Array.isArray(accessibleBusinessIds) && accessibleBusinessIds.includes(String(requestedBranchId));
}

export function summarizeOperationStates(operations = []) {
  const counts = Object.fromEntries(Object.values(OPERATION_STATES).map((s) => [s, 0]));
  for (const op of operations) {
    const state = op?.state ?? op?.status;
    if (state in counts) counts[state] += 1;
  }
  return { counts, total: operations.length, pending: counts.PENDING + counts.SYNCING + counts.FAILED };
}

/**
 * Bounded exponential backoff with deterministic jitter derived from
 * operationId, so retries after connectivity returns stay safe and spread out.
 */
export function nextRetryDelayMs(attempts, operationId, baseMs = 5_000, maxMs = 5 * 60_000) {
  const n = Math.max(0, Math.min(10, Math.floor(Number(attempts) || 0)));
  const hash = createHash("sha256").update(String(operationId ?? "")).digest();
  const jitterFactor = (hash.readUInt16BE(0) % 400) / 1000; // 0..0.399
  const exp = baseMs * Math.pow(2, n);
  return Math.min(maxMs, Math.round(exp * (1 + jitterFactor)));
}

/**
 * Notification previews must not expose financial figures by default.
 * The full message stays inside the authenticated app/API.
 */
export function privacySafeNotificationPreview(notification) {
  if (!notification || typeof notification !== "object") return "";
  if (notification.preview === "detailed" && notification.privacyApproved === true) {
    return String(notification.message ?? "").slice(0, 240);
  }
  return String(notification.safeTitle ?? notification.title ?? "New Aide notification").slice(0, 120);
}

export function isSyncStateTerminal(state) {
  return state === OPERATION_STATES.SYNCHRONIZED;
}
