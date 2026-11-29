import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { buildEvidencePackage } from "@/lib/evidence.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: external evidence packaging.
 *
 * GET /api/audit/evidence?scope=business&scopeId=<id>&sign=1
 *
 * Returns a deterministic, self-contained package over this tenant's full
 * audit chain — every row's canonical payload, the recomputed links, the
 * verification result and a checksum fold — so an external auditor can
 * re-verify integrity without database access. The bundle is HMAC-signed with
 * a server secret when `sign=1` so a third party can confirm the provenance of
 * the package (signatureValid), independent of chain validity.
 *
 * Access mirrors the verify endpoint: REPORT_READ or SETTINGS_READ holders on
 * this business may build evidence of their own trail.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.REPORT_READ);
    } catch {
      assertPermission(ctx, Permission.SETTINGS_READ);
    }
    const { businessId } = ctx;
    const url = new URL(request.url);
    const sign = url.searchParams.get("sign") === "1";

    const events = await prisma.auditEvent.findMany({
      where: { businessId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        actorId: true,
        businessId: true,
        organizationId: true,
        createdAt: true,
        hash: true,
        prevHash: true,
      },
    });

    const { package: pkg } = buildEvidencePackage({
      scope: "business",
      scopeId: businessId,
      events,
      createdBy: { email: ctx.user.email ?? null },
      signWith: sign ? (process.env.AUDIT_EVIDENCE_SECRET || "") : undefined,
    });

    return NextResponse.json(pkg);
  } catch (err) {
    return toAuthError(err);
  }
}
