import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06 (phase 2): revoke a break-glass grant.
 *
 * POST /api/audit/break-glass/:id/revoke
 *
 * Owner/adjuster only. Records a chained audit event on revocation.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.SETTINGS_UPDATE);
    } catch {
      throw new (await import("@/lib/apiAuth")).ForbiddenError("Revoking break-glass grants requires owner/adjuster access");
    }
    const { businessId } = ctx;
    const { id } = await params;

    const grant = await prisma.breakGlassGrant.findFirst({
      where: { id, businessId },
      select: { id: true, active: true, granteeId: true, targetRole: true },
    });
    if (!grant) {
      return NextResponse.json({ error: "Grant not found" }, { status: 404 });
    }
    if (!grant.active) {
      return NextResponse.json({ error: "Grant already revoked" }, { status: 400 });
    }

    await prisma.breakGlassGrant.update({
      where: { id },
      data: { active: false, revokedAt: new Date() },
    });

    await recordAudit({
      action: "break_glass.revoke",
      entityType: "BreakGlassGrant",
      entityId: id,
      summary: `Break-glass revoked for ${grant.granteeId} (${grant.targetRole})`,
      metadata: { granteeId: grant.granteeId, targetRole: grant.targetRole },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthError(err);
  }
}
