import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext } from "@/lib/rbacGuard";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06 (phase 2): mark a break-glass grant as used.
 *
 * POST /api/audit/break-glass/:id/use  { action? }
 *
 * Anyone may mark their own grant as used (they are the one acting under it);
 * the grant must still be active. The elevated *action* itself is audited by
 * its own route; this endpoint records the activation moment so usage of a
 * grant is attributable.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveRbacContext(null, request);
    const { businessId } = ctx;
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const actionNote = typeof body?.action === "string" ? body.action.slice(0, 200) : null;

    const grant = await prisma.breakGlassGrant.findFirst({
      where: {
        id,
        businessId,
        active: true,
        granteeId: ctx.user.id,
      },
      select: { id: true, targetRole: true },
    });
    if (!grant) {
      return NextResponse.json({ error: "No active grant for you to use" }, { status: 404 });
    }

    await prisma.breakGlassGrant.update({
      where: { id },
      data: { usedAt: new Date(), usedBy: ctx.user.id },
    });

    await recordAudit({
      action: "break_glass.use",
      entityType: "BreakGlassGrant",
      entityId: id,
      summary: `Break-glass used for ${grant.targetRole}${actionNote ? `: ${actionNote}` : ""}`,
      metadata: { targetRole: grant.targetRole, action: actionNote },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthError(err);
  }
}
