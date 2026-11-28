import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { verifyChain, CHAIN_CANONICAL_FIELDS } from "@/lib/auditChain.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: verify the tamper-evident audit hash chain for this tenant.
 *
 * Reads the tenant's events in ascending order and recomputes the SHA-256
 * chain from the genesis marker. Cross-scoped callers (REPORT_READ) are the
 * intended audience (owner, finance, auditor); SETTINGS_READ callers also pass.
 * Returns the chain root so an auditor can compare it to a stored/exported
 * value, and the first broken index when tampering is detected.
 *
 * Only the caller's own business's events are read — tenant isolation is
 * enforced by the businessId predicate, never by a client-supplied tenant id.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    // Verify the trail is readable by report/audit roles; owners/admin always pass.
    try {
      assertPermission(ctx, Permission.REPORT_READ);
    } catch {
      assertPermission(ctx, Permission.SETTINGS_READ);
    }
    const { businessId } = ctx;

    const events = await prisma.auditEvent.findMany({
      where: { businessId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        hash: true,
        prevHash: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        actorId: true,
        businessId: true,
        organizationId: true,
        createdAt: true,
      },
    });

    const fieldsFor = (e: (typeof events)[number]) => ({
      id: e.id,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      summary: e.summary ?? null,
      actorId: e.actorId ?? null,
      businessId: e.businessId ?? null,
      organizationId: e.organizationId ?? null,
      createdAt: e.createdAt,
    });

    const result = verifyChain(events, fieldsFor, CHAIN_CANONICAL_FIELDS, {
      // Post-migration: leading rows carry the backfill placeholder ('0') and
      // are re-chained from genesis; any placeholder interleaved after a real
      // chained row is still reported as tampering by verifyChain.
      trustUnchained: true,
    });

    return NextResponse.json({
      scope: "business",
      businessId,
      total: events.length,
      result,
      submittedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthError(err);
  }
}
