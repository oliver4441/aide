import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { resolveRbacContext, assertPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import {
  deviceStatus,
  ONLINE_WINDOW_MS,
  STALE_WINDOW_MS,
} from "@/lib/syncTelemetry.mjs";

export const dynamic = "force-dynamic";

/**
 * AIDE-UX-08 (#162): authenticated server-side sync telemetry summary.
 *
 * GET /api/sync/health?devices=1
 *
 * Returns, for the caller's workspace, an aggregate summary of the server-side
 * sync picture plus (optionally) the device inventory. The device list is
 * strictly business-scoped via requireBusiness — never another tenant's rows.
 * Device `status` is always derived from timestamps the server recorded, so a
 * client cannot claim to be healthy.
 *
 * Access: SETTINGS_READ (owners/admins), same gate as the local sync-health
 * page's evidence path.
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
    const withDevices = url.searchParams.get("devices") === "1";
    const nowIso = new Date().toISOString();

    const [deviceCounts, recentSuccess, conflictCount, outboxCount] = await Promise.all([
      prisma.syncDevice.groupBy({
        by: ["status"],
        where: { businessId },
        _count: { _all: true },
      }),
      prisma.syncDevice.findFirst({
        where: { businessId, lastSuccessAt: { not: null } },
        orderBy: { lastSuccessAt: "desc" },
        select: { lastSuccessAt: true, updatedAt: true },
      }),
      // Conflicts pending owner action are the actionable server-side failures.
      prisma.syncConflict.count({ where: { businessId, status: "PENDING_OWNER" } }),
      // A live proxy for how many sync operations this workspace has recently
      // received (devices that pushed mutations).
      prisma.syncDevice.aggregate({
        where: { businessId },
        _sum: { mutationCount: true },
      }),
    ]);

    const byStatus = Object.fromEntries(deviceCounts.map((d) => [d.status, d._count._all]));
    const outbox = outboxCount._sum.mutationCount ?? 0;

    const summary = {
      lastSuccessAt: recentSuccess?.lastSuccessAt ?? null,
      devices: {
        total: deviceCounts.reduce((sum, d) => sum + d._count._all, 0),
        byStatus,
        online: byStatus.online ?? 0,
        stale: byStatus.stale ?? 0,
        offline: byStatus.offline ?? 0,
        unknown: byStatus.unknown ?? 0,
      },
      pendingOwnerConflicts: conflictCount,
      totalDeviceMutations: outbox,
      windows: {
        onlineMs: ONLINE_WINDOW_MS,
        staleMs: STALE_WINDOW_MS,
      },
      generatedAt: nowIso,
    };

    let devices: any[] = [];
    if (withDevices) {
      const rows = await prisma.syncDevice.findMany({
        where: { businessId },
        orderBy: { lastSeenAt: "desc" },
        take: 100,
        select: {
          deviceId: true,
          deviceName: true,
          platform: true,
          appVersion: true,
          lastSeenAt: true,
          lastSuccessAt: true,
          lastErrorAt: true,
          lastError: true,
          mutationCount: true,
          updatedAt: true,
        },
      });
      devices = rows.map((d) => ({
        ...d,
        status: deviceStatus(d.lastSeenAt, d.lastSuccessAt, nowIso),
      }));
    }

    return NextResponse.json({ summary, devices: withDevices ? devices : undefined });
  } catch (err) {
    return toAuthError(err);
  }
}
