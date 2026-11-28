import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { User } from "@prisma/client";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { buildFinancialCsv } from "@/lib/kenyaLocalization.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: searchable + exportable audit history for this tenant.
 *
 * Filters: action, entityType, actorId, dateFrom, dateTo, q (substring across
 * summary/entityId), limit (default 50, max 200), offset, export=csv.
 *
 * Tenant isolation is enforced by the businessId predicate resolved from the
 * caller's membership. Own-records templates do not see the broaden scope; the
 * audit trail is a business-level resource exposed to REPORT_READ /
 * SETTINGS_READ holders.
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

    // Build a strict, whitelisted filter.
    const where: Record<string, unknown> = { businessId };
    const action = url.searchParams.get("action");
    if (action) where.action = action;
    const entityType = url.searchParams.get("entityType");
    if (entityType) where.entityType = entityType;
    const actorId = url.searchParams.get("actorId");
    if (actorId) where.actorId = actorId;
    const dateFrom = url.searchParams.get("dateFrom");
    if (dateFrom && !Number.isNaN(Date.parse(dateFrom))) {
      where.createdAt = { ...(where.createdAt as object), gte: new Date(dateFrom) };
    }
    const dateTo = url.searchParams.get("dateTo");
    if (dateTo && !Number.isNaN(Date.parse(dateTo))) {
      where.createdAt = { ...(where.createdAt as object), lte: new Date(dateTo) };
    }
    const q = url.searchParams.get("q")?.trim();
    if (q) {
      const like = { contains: q, mode: "insensitive" as const };
      // Searching across a text column plus the action/summary is expensive on
      // large tables; we restrict to summary/entityId/action for now.
      where.OR = [{ summary: like }, { entityId: like }, { action: like }];
    }

    const exportCsv = url.searchParams.get("export") === "csv";
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
    const offset = Math.max(0, parseInt(url.searchParams.get("offset") || "0", 10) || 0);

    const include = {
      actor: { select: { id: true, name: true, email: true } },
    };

    const [events, total] = await Promise.all([
      prisma.auditEvent.findMany({
        where,
        include,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(exportCsv ? {} : { take: limit, skip: offset }),
      }),
      prisma.auditEvent.count({ where }),
    ]);

    if (exportCsv) {
      const columns = [
        { key: "createdAt", label: "Timestamp" },
        { key: "action", label: "Action" },
        { key: "entityType", label: "Entity" },
        { key: "entityId", label: "Entity ID" },
        { key: "summary", label: "Summary" },
        { key: "actor", label: "Actor" },
        { key: "hash", label: "Chain Hash" },
        { key: "prevHash", label: "Prev Hash" },
      ];
      const rows = events.map((e) => ({
        createdAt: e.createdAt?.toISOString() ?? "",
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId ?? "",
        summary: e.summary ?? "",
        actor: (e.actor as Pick<User, "name" | "email"> | null)?.email ?? "",
        hash: e.hash,
        prevHash: e.prevHash,
      }));
      const body = buildFinancialCsv(rows, columns);
      return new NextResponse(body, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="ade-audit-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json({
      events: events.map(({ hash, prevHash, ...rest }) => ({ ...rest, hash, prevHash })),
      total,
      limit,
      offset,
    });
  } catch (err) {
    return toAuthError(err);
  }
}
