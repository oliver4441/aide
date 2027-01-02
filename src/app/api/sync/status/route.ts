import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { versionedError, versionedJson } from "@/lib/platformApi";
import { API_VERSION } from "@/lib/platformSyncCore.mjs";

export const dynamic = "force-dynamic";

const statusQuerySchema = z.object({
  operationIds: z.array(z.string().max(160)).max(200).optional(),
  since: z.string().optional(),
});

/**
 * GET /api/sync/status?businessId=... — synchronization status for the active
 * workspace: ledger counts, unresolved conflicts, device heartbeats, and
 * optional acknowledgement state for a batch of client operationIds.
 */
export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId");
    const deviceId = url.searchParams.get("deviceId");
    const { businessId: resolvedBusinessId } = await requireBusiness(businessId, request);

    const idsParam = url.searchParams.get("operationIds");
    let operationIds: string[] = [];
    if (idsParam) {
      try {
        const parsed = statusQuerySchema.safeParse({ operationIds: idsParam.split(",").map((s) => s.trim()).filter(Boolean) });
        if (parsed.success) operationIds = parsed.data.operationIds ?? [];
      } catch {
        return versionedError("Invalid operationIds", 400);
      }
    }

    const [byStatus, conflicts, devices, operations, activities, latestOperation] = await Promise.all([
      prisma.syncOperation.groupBy({
        by: ["status"],
        where: { businessId: resolvedBusinessId },
        _count: { _all: true },
      }),
      prisma.syncConflict.findMany({
        where: { businessId: resolvedBusinessId, status: "PENDING_OWNER" },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, entityType: true, entityId: true, resolution: true, status: true, createdAt: true },
      }),
      prisma.syncDevice.findMany({
        where: { businessId: resolvedBusinessId, ...(deviceId ? { deviceId } : {}) },
        orderBy: { lastSeenAt: "desc" },
        take: 50,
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
        },
      }),
      operationIds.length > 0
        ? prisma.syncOperation.findMany({
            where: { businessId: resolvedBusinessId, operationId: { in: operationIds } },
            select: { operationId: true, status: true, result: true, error: true, updatedAt: true },
          })
        : Promise.resolve([]),
      prisma.crmActivity.findMany({
        where: { businessId: resolvedBusinessId },
        orderBy: { occurredAt: "desc" },
        take: 50,
      }),
      prisma.syncOperation.findFirst({
        where: { businessId: resolvedBusinessId, status: "APPLIED" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, operationId: true },
      }),
    ]);

    const counts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]));
    return versionedJson({
      apiVersion: API_VERSION,
      businessId: resolvedBusinessId,
      ledger: {
        applied: counts.APPLIED ?? 0,
        conflict: counts.CONFLICT ?? 0,
        failed: counts.FAILED ?? 0,
        rejected: counts.REJECTED ?? 0,
      },
      lastAppliedAt: latestOperation?.createdAt ?? null,
      pendingConflicts: conflicts,
      acknowledgements: operations.map((op) => ({
        operationId: op.operationId,
        status: op.status === "APPLIED" ? "SYNCHRONIZED" : op.status,
        result: op.result,
        error: op.error,
        updatedAt: op.updatedAt,
      })),
      devices,
      crmActivities: activities,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthError(err);
  }
}

/** POST /api/sync/status — acknowledgement lookup for an operationId batch. */
export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return versionedError("Invalid request body", 400);
    }
    const parsed = statusQuerySchema.safeParse(body);
    if (!parsed.success || !parsed.data.operationIds?.length) {
      return versionedError("operationIds array is required", 400);
    }
    const requestedBusinessId =
      body && typeof body === "object" && "businessId" in body
        ? String((body as Record<string, unknown>).businessId ?? "")
        : null;
    const { businessId } = await requireBusiness(requestedBusinessId, request);
    const rows = await prisma.syncOperation.findMany({
      where: { businessId, operationId: { in: parsed.data.operationIds } },
      select: { operationId: true, status: true, result: true, error: true, updatedAt: true },
    });
    const byId = new Map(rows.map((r) => [r.operationId, r]));
    return versionedJson({
      apiVersion: API_VERSION,
      businessId,
      acknowledgements: parsed.data.operationIds.map((id) => {
        const row = byId.get(id);
        return {
          operationId: id,
          status: row ? (row.status === "APPLIED" ? "SYNCHRONIZED" : row.status) : "UNKNOWN",
          result: row?.result ?? null,
          error: row?.error ?? null,
        };
      }),
    });
  } catch (err) {
    return toAuthError(err);
  }
}
