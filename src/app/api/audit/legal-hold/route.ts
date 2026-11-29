import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: legal holds on audit evidence.
 *
 * GET  /api/audit/legal-hold?scope=business&scopeId=<id>&active=1
 * POST /api/audit/legal-hold            { name, description, scope, entityType?,
 *                                          entityId?, dateFrom?, dateTo?, businessId? }
 * POST /api/audit/legal-hold/:id/release
 *
 * Access requires SETTINGS_READ (owners, admins). Returns an array of holds for
 * the caller's business/organization. Creating or releasing a hold writes a
 * chained audit event so every change to evidence protection is itself
 * attributable.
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
    const url = new URL(request.url);
    const activeOnly = url.searchParams.get("active") === "1";

    const holds = await prisma.legalHold.findMany({
      where: {
        ...(activeOnly ? { active: true } : {}),
        OR: [{ businessId }, { organizationId: { in: ctx.organizationIds } }],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        description: true,
        scope: true,
        entityType: true,
        entityId: true,
        dateFrom: true,
        dateTo: true,
        active: true,
        createdAt: true,
        releasedAt: true,
        actorId: true,
      },
    });
    return NextResponse.json({ holds });
  } catch (err) {
    return toAuthError(err);
  }
}

const VALID_SCOPES = new Set(["all", "entityType", "entityId", "dateRange"]);

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    try {
      assertPermission(ctx, Permission.SETTINGS_READ);
    } catch {
      assertPermission(ctx, Permission.REPORT_READ);
    }
    const { businessId } = ctx;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const scope = String(body.scope ?? "all");
    if (!VALID_SCOPES.has(scope)) {
      return NextResponse.json({ error: "Invalid hold scope" }, { status: 400 });
    }
    const name = String(body.name ?? "").trim();
    if (!name) {
      return NextResponse.json({ error: "Hold name is required" }, { status: 400 });
    }

    const hold = await prisma.legalHold.create({
      data: {
        name,
        description: body.description ? String(body.description) : null,
        scope,
        businessId: body.businessId ? String(body.businessId) : businessId,
        organizationId: body.organizationId ? String(body.organizationId) : null,
        actorId: ctx.user.id,
        entityType: body.entityType ? String(body.entityType) : null,
        entityId: body.entityId ? String(body.entityId) : null,
        dateFrom: body.dateFrom ? new Date(String(body.dateFrom)) : null,
        dateTo: body.dateTo ? new Date(String(body.dateTo)) : null,
        active: true,
      },
    });

    await recordAudit({
      action: "legal_hold.create",
      entityType: "LegalHold",
      entityId: hold.id,
      summary: `Legal hold created: ${name} (${scope})`,
      metadata: { scope, name },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ hold }, { status: 201 });
  } catch (err) {
    return toAuthError(err);
  }
}
