import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06 (phase 2): break-glass elevation for this business.
 *
 * GET  /api/audit/break-glass          -> list active + recent grants
 * POST /api/audit/break-glass          -> grant { granteeId, targetRole, reason, reasonCode?, expiresAt? }
 * POST /api/audit/break-glass/:id/use  -> mark used (the elevated action itself is recorded elsewhere)
 * POST /api/audit/break-glass/:id/revoke
 *
 * Creation requires SETTINGS_UPDATE (owner/admins can elevate a member for a
 * bounded window). Every grant and revocation writes a chained audit event so
 * privileged elevation is attributable.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.SETTINGS_READ);
    } catch {
      assertPermission(ctx, Permission.REPORT_READ);
    }
    const { businessId } = ctx;
    const grants = await prisma.breakGlassGrant.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        targetRole: true,
        reason: true,
        reasonCode: true,
        active: true,
        expiresAt: true,
        usedAt: true,
        revokedAt: true,
        createdAt: true,
        grantor: { select: { id: true, email: true } },
        grantee: { select: { id: true, email: true } },
      },
    });
    return NextResponse.json({ grants });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.SETTINGS_UPDATE);
    } catch {
      throw new (await import("@/lib/apiAuth")).ForbiddenError("Break-glass grants require owner/adjuster access");
    }
    const { businessId } = ctx;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const granteeId = String(body.granteeId ?? "").trim();
    const targetRole = String(body.targetRole ?? "").trim();
    const reason = String(body.reason ?? "").trim();
    if (!granteeId || !targetRole || !reason) {
      return NextResponse.json({ error: "granteeId, targetRole and reason are required" }, { status: 400 });
    }
    // Only elevate within this business (membership check).
    const membership = await prisma.businessMembership.findFirst({
      where: { businessId, userId: granteeId },
      select: { userId: true },
    });
    if (!membership) {
      return NextResponse.json({ error: "Grantee is not a member of this business" }, { status: 400 });
    }

    const expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    if (expiresAt && isNaN(expiresAt.getTime())) {
      return NextResponse.json({ error: "Invalid expiresAt" }, { status: 400 });
    }

    const grant = await prisma.breakGlassGrant.create({
      data: {
        grantorId: ctx.user.id,
        granteeId,
        targetRole,
        reason,
        reasonCode: body.reasonCode ? String(body.reasonCode) : null,
        active: true,
        expiresAt,
        businessId,
      },
    });

    await recordAudit({
      action: "break_glass.grant",
      entityType: "BreakGlassGrant",
      entityId: grant.id,
      summary: `Break-glass granted to ${granteeId} (${targetRole}): ${reason}`,
      metadata: { granteeId, targetRole, reason, reasonCode: grant.reasonCode, expiresAt: expiresAt?.toISOString() ?? null },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ grant }, { status: 201 });
  } catch (err) {
    return toAuthError(err);
  }
}
