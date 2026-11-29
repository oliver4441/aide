import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { runHealthChecks, applyHealthResults } from "@/lib/statusHealth";

export const dynamic = "force-dynamic";

/**
 * Runs the synthetic health probes and persists results. Admin-only; a public
 * "last checked" is never spoofable by an anonymous caller. In production the
 * same probe is driven by an external scheduler (see docs/architecture/
 * status-page.md "Independent availability").
 */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || (session.user as any).role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { checkedAt, results } = await runHealthChecks();
  await applyHealthResults({ checkedAt, results });
  return NextResponse.json({ ok: true, checkedAt, results });
}
