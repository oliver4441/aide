import { NextRequest } from "next/server";
import { handlePlatformSync } from "@/lib/platformSync";
import { GET as legacyGet } from "@/app/api/sync/route";

export const dynamic = "force-dynamic";

/**
 * Versioned multi-platform sync endpoint.
 *
 * POST accepts idempotent `{ operations: [...] }` batches with client-generated
 * `operationId`s (see src/lib/platformSyncCore.mjs). GET delegates to the
 * authoritative, permission-filtered pull handler and adds the version header
 * via the shared response wrapper below.
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }
  return handlePlatformSync(request, body);
}

export async function GET(request: NextRequest) {
  const res = await legacyGet(request);
  const headers = new Headers(res.headers);
  headers.set("X-Aide-Api-Version", "1");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
