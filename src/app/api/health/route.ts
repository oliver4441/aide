import { NextRequest, NextResponse } from "next/server";
import {
  buildHealthResponse,
  checkDatabase,
  parseHealthMode,
} from "@/lib/healthCore.mjs";
import packageJson from "../../../../package.json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/health — public, unauthenticated health endpoint.
 *
 * Point an external uptime monitor (UptimeRobot, Better Stack, …, or the
 * Vercel deployment check) at https://aide.omixsystems.store/api/health :
 *
 *   healthy   -> 200  { "status": "ok",    "ok": true,  "checks": { "database": { "status": "up" } } }
 *   DB down   -> 503  { "status": "error", "ok": false, "checks": { "database": { "status": "down", "error": "…" } } }
 *
 * Default mode ("ready") runs `SELECT 1` against Neon via Prisma, bounded
 * by DATABASE_TIMEOUT_MS, so the endpoint fails exactly when the app
 * cannot serve authenticated traffic. `?live=1` skips the database
 * round-trip and only proves the process is answering (liveness) — useful
 * for very frequent pings or when you don't want probes hitting the DB.
 *
 * This is deliberately separate from /api/status (the human status page,
 * driven by published ServiceStatus rows) and from the admin-only
 * POST /api/internal/status/check (which persists probe results). This
 * route is read-only, never cached (`no-store`), and never leaks tenant
 * data, secrets, hostnames or raw error messages — see healthCore.mjs.
 */

function shortCommit(): string | null {
  const sha =
    process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT || null;
  return sha ? sha.slice(0, 7) : null;
}

async function handleHealth(request: NextRequest) {
  const mode = parseHealthMode(request.nextUrl.searchParams);

  // Prisma is imported lazily, inside the probe: liveness (`?live=1`) must
  // stay answerable even if the database client cannot load, and a broken
  // client must surface as a sanitized 503 below — never as a 500 page
  // leaking a stack trace from module initialisation.
  const database =
    mode === "live"
      ? null
      : await checkDatabase(async () => {
          const { prisma } = await import("@/lib/prisma");
          return prisma.$queryRaw`SELECT 1`;
        });

  const { httpStatus, body } = buildHealthResponse({
    database,
    mode,
    uptimeSeconds: process.uptime(),
    version: packageJson.version,
    commit: shortCommit(),
    environment: process.env.NODE_ENV ?? null,
  });

  return NextResponse.json(body, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function GET(request: NextRequest) {
  return handleHealth(request);
}

/** HEAD behaves like GET minus the body, for monitors that only ping. */
export async function HEAD(request: NextRequest) {
  const response = await handleHealth(request);
  return new NextResponse(null, {
    status: response.status,
    headers: response.headers,
  });
}
