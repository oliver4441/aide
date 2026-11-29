import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: release a legal hold.
 *
 * POST /api/audit/legal-hold/:id/release
 *
 * Releases (deactivates) a hold. The hold row is kept for history; only
 * active=true is queried for retention blocking. The release writes an audit
 * event so the chain records when evidence protection ended.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.SETTINGS_READ);
    } catch {
      assertPermission(ctx, Permission.REPORT_READ);
    }
    const { businessId } = ctx;
    const { id } = await params;

    const hold = await prisma.legalHold.findFirst({
      where: {
        id,
        OR: [{ businessId }, { organizationId: { in: ctx.organizationIds } }],
      },
      select: { id: true, name: true, active: true },
    });

    if (!hold) {
      return NextResponse.json({ error: "Legal hold not found" }, { status: 404 });
    }
    if (!hold.active) {
      return NextResponse.json({ error: "Hold already released" }, { status: 400 });
    }

    await prisma.legalHold.update({
      where: { id },
      data: { active: false, releasedAt: new Date() },
    });

    await recordAudit({
      action: "legal_hold.release",
      entityType: "LegalHold",
      entityId: id,
      summary: `Legal hold released: ${hold.name}`,
      metadata: { name: hold.name },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthError(err);
  }
}