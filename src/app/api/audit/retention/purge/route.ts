import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { partitionRetention } from "@/lib/retention.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: execute a retention purge on this tenant's audit trail.
 *
 * POST /api/audit/retention/purge  { dryRun? }
 *
 * The purge is the only code path that removes rows. It:
 *   1. Loads active legal holds + the tenant retention policy.
 *   2. Loads candidate rows (older than the policy window) in one query.
 *   3. Classifies them via the pure retention module (never touched if held).
 *   4. Deletes exactly the purgeable ids inside a transaction that sets the
 *      `aide.allow_audit_override` GUC so the append-only trigger allows it.
 *   5. Writes a chained audit event describing what was purged.
 *
 * dryRun=true returns counts without deleting.
 */
export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveRbacContext(null, request);
    assertPermission(ctx, Permission.SETTINGS_UPDATE);
    const { businessId } = ctx;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const dryRun = body.dryRun === true;

    // 1. Tenant retention policy + active holds.
    const [policy, holds] = await Promise.all([
      prisma.auditRetentionPolicy.findUnique({
        where: { businessId },
      }),
      prisma.legalHold.findMany({
        where: { active: true, businessId },
      }),
    ]);

    // 2. Candidate rows: businessId scoped, older than the effective window.
    const maxDays = policy?.maxRetentionDays ?? 2555;
    const cutoff = new Date(Date.now() - maxDays * 24 * 60 * 60 * 1000);
    const candidates = await prisma.auditEvent.findMany({
      where: { businessId, createdAt: { lt: cutoff } },
      select: {
        id: true,
        entityType: true,
        entityId: true,
        businessId: true,
        organizationId: true,
        createdAt: true,
      },
    });

    // 3. Classify.
    const { purgeable, retained } = partitionRetention(candidates, policy, holds);

    if (dryRun || purgeable.length === 0) {
      return NextResponse.json({
        dryRun,
        policy: policy
          ? { min: policy.minRetentionDays, max: policy.maxRetentionDays }
          : null,
        holds: holds.length,
        candidates: candidates.length,
        eligible: purgeable.length,
        retained: retained.length,
        purged: dryRun ? 0 : purgeable.length,
        ids: purgeable.map((e) => e.id),
      });
    }

    // 4. Delete under the override GUC inside a transaction.
    const purgeableIds = purgeable.map((e) => e.id);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL aide.allow_audit_override = 'true';`;
      await tx.$executeRaw`DELETE FROM "AuditEvent" WHERE "id" = ANY(${purgeableIds}::text[])`;
    });

    // 5. Audit event documenting the deletion (chained).
    await recordAudit({
      action: "retention.purge",
      entityType: "AuditEvent",
      summary: `Retention purge removed ${purgeableIds.length} audit events older than ${maxDays} days; ${retained.length} retained under hold`,
      metadata: {
        purged: purgeableIds.length,
        retained: retained.length,
        holds: holds.length,
        ids: purgeableIds.slice(0, 50),
      },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({
      dryRun: false,
      eligible: purgeable.length,
      retained: retained.length,
      purged: purgeable.length,
      holds: holds.length,
    });
  } catch (err) {
    return toAuthError(err);
  }
}