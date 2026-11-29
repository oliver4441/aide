import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import {
  DEFAULT_RETENTION_DAYS,
  partitionRetention,
} from "@/lib/retention.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-ENT-06: retention & legal-hold control.
 *
 * GET  /api/audit/retention                      -> { policy }
 * POST /api/audit/retention                      -> upsert { minRetentionDays, maxRetentionDays }
 * POST /api/audit/retention/purge                -> { dryRun, eligible, purged, retained, held }
 *
 * Retention purge is the ONLY path that removes audit rows, and it is fully
 * audited:
 *   1. candidate rows are classified by the pure retention module (never held);
 *   2. the DELETE runs inside a single transaction that first sets the
 *      `aide.allow_audit_override` GUC — satisfying the Postgres append-only
 *      trigger installed by the retention migration;
 *   3. immediately after, a *chained* audit event records the purge (so the
 *      chain itself documents that rows were deliberately removed).
 *
 * Access: SETTINGS_READ (owners/admins) may view the policy; only OWNER/super
 * scopes may execute a purge — enforced by SETTINGS_WRITE on the purge action.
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

    const policy = await prisma.auditRetentionPolicy.findUnique({
      where: { businessId },
    });

    return NextResponse.json({
      policy: policy ?? { businessId, minRetentionDays: DEFAULT_RETENTION_DAYS, maxRetentionDays: null },
    });
  } catch (err) {
    return toAuthError(err);
  }
}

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

    const min = Number.isFinite(Number(body.minRetentionDays))
      ? Math.max(30, Math.trunc(Number(body.minRetentionDays)))
      : DEFAULT_RETENTION_DAYS;
    const maxRaw = Number.isFinite(Number(body.maxRetentionDays))
      ? Math.trunc(Number(body.maxRetentionDays))
      : null;
    if (maxRaw !== null && maxRaw < min) {
      return NextResponse.json(
        { error: "maxRetentionDays cannot be below minRetentionDays" },
        { status: 400 }
      );
    }

    const policy = await prisma.auditRetentionPolicy.upsert({
      where: { businessId },
      create: { businessId, minRetentionDays: min, maxRetentionDays: maxRaw },
      update: { minRetentionDays: min, maxRetentionDays: maxRaw },
    });

    await recordAudit({
      action: "retention.update",
      entityType: "AuditRetentionPolicy",
      entityId: policy.id,
      summary: `Retention policy updated (min ${min}d, max ${maxRaw ?? "indefinite"})`,
      metadata: { min, max: maxRaw },
      actorId: ctx.user.id,
      businessId,
    });

    return NextResponse.json({ policy });
  } catch (err) {
    return toAuthError(err);
  }
}
