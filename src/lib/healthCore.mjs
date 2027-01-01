// Public health-endpoint contract for GET /api/health.
//
// Pure, framework-free module (same pattern as statusCore.mjs) so the
// response shaping and the database probe can be unit-tested with
// `node --test` and reused by the route without pulling in Next.js.
//
// Security contract: a health response is unauthenticated by design (uptime
// monitors, load balancers and deployment platforms poll it), so it must
// never leak internals. Raw database errors routinely contain hostnames,
// ports and fragments of the connection string — those are collapsed to a
// fixed vocabulary ("timeout" | "unreachable") here, in one place.

export const HEALTH_VERSION = 1;

/** How long /api/health waits for `SELECT 1` before reporting "down". */
export const DATABASE_TIMEOUT_MS = 3000;

const DB_ERRORS = new Set(["timeout", "unreachable"]);

function sanitizeDbError(error) {
  return DB_ERRORS.has(error) ? error : "unreachable";
}

function sanitizeLatency(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * Normalise the requested probe depth.
 *
 *   (default)            -> "ready"  (liveness + database check)
 *   ?live=1 | ?live=true \
 *   ?probe=live           -> "live"   (liveness only, no database round-trip)
 *   ?mode=live           /
 *   ?deep=0 | ?deep=false/
 *
 * Accepts a URLSearchParams-like object (anything with `.get()`), a plain
 * object, a bare string, or nothing.
 */
export function parseHealthMode(input) {
  const get = (key) => {
    if (!input) return null;
    if (typeof input === "string") return key === "mode" ? input : null;
    if (typeof input.get === "function") return input.get(key);
    const v = input[key];
    return v === undefined || v === null ? null : String(v);
  };

  const mode = (get("mode") ?? "").toLowerCase();
  const probe = (get("probe") ?? "").toLowerCase();
  const live = (get("live") ?? "").toLowerCase();
  const deep = (get("deep") ?? "").toLowerCase();

  if (mode === "live" || probe === "live" || live === "1" || live === "true") {
    return "live";
  }
  if (deep === "0" || deep === "false") return "live";
  return "ready";
}

/**
 * Run the database probe with a hard timeout.
 *
 * `runQuery` is a () => Promise function (the route passes
 * `() => prisma.$queryRaw\`SELECT 1\``). Injecting it keeps this module
 * free of Prisma/Next imports and lets tests use fake queries.
 *
 * Never throws and never returns the underlying error message:
 *   { status: "up",   latencyMs }
 *   { status: "down", latencyMs, error: "timeout" | "unreachable" }
 */
export async function checkDatabase(runQuery, options = {}) {
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DATABASE_TIMEOUT_MS;
  const now = typeof options.now === "function" ? options.now : Date.now;

  const startedAt = now();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error("database probe timed out");
      err.code = "HEALTH_DB_TIMEOUT";
      reject(err);
    }, timeoutMs);
  });

  try {
    await Promise.race([Promise.resolve().then(() => runQuery()), timeout]);
    return { status: "up", latencyMs: sanitizeLatency(now() - startedAt) };
  } catch (err) {
    return {
      status: "down",
      latencyMs: sanitizeLatency(now() - startedAt),
      error: sanitizeDbError(err?.code === "HEALTH_DB_TIMEOUT" ? "timeout" : "unreachable"),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Shape the public health payload. Only explicitly-passed fields are
 * emitted, and the database check is re-projected field-by-field, so a
 * caller cannot accidentally leak an error message, a connection string or
 * any other property by handing a richer object in.
 *
 * Returns { httpStatus, body } — 200 when healthy, 503 when a required
 * check is down, so monitors that only look at the status code work.
 */
export function buildHealthResponse({
  database = null,
  mode = "ready",
  timestamp = new Date(),
  uptimeSeconds = null,
  version = null,
  commit = null,
  environment = null,
  service = "aide",
} = {}) {
  const isLive = mode === "live";
  const dbUp = database?.status === "up";
  const healthy = isLive || dbUp;

  const checks = {};
  if (!isLive) {
    checks.database = dbUp
      ? { status: "up", latencyMs: sanitizeLatency(database.latencyMs) }
      : {
          status: "down",
          latencyMs: sanitizeLatency(database?.latencyMs),
          error: sanitizeDbError(database?.error),
        };
  }

  return {
    httpStatus: healthy ? 200 : 503,
    body: {
      service,
      status: healthy ? "ok" : "error",
      ok: healthy,
      mode: isLive ? "live" : "ready",
      timestamp:
        timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
      uptimeSeconds:
        Number.isFinite(uptimeSeconds) && uptimeSeconds >= 0
          ? Math.round(uptimeSeconds)
          : null,
      version: version ?? null,
      commit: commit ?? null,
      environment: environment ?? null,
      checks,
    },
  };
}

export const healthCore = Object.freeze({
  HEALTH_VERSION,
  DATABASE_TIMEOUT_MS,
  parseHealthMode,
  checkDatabase,
  buildHealthResponse,
});
