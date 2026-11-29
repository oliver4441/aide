import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  STATUS_VERSION,
  SYSTEM_SERVICES,
  computeOverallState,
  isStale,
  publicComponent,
  publicIncidentSummary,
  publicMaintenance,
  type ComponentInput,
  type PublicComponent,
} from "@/lib/statusCore.mjs";
import { FRESH_MS } from "@/lib/statusHealth";

export const dynamic = "force-dynamic";

/**
 * Public, authentication-free status overview. No tenant data, no secrets, no
 * internal hostnames/topology, no stack traces. When monitoring data is stale
 * or absent the page reports UNKNOWN rather than inventing Operational.
 */
export async function GET() {
  const now = Date.now();

  const [statusRows, incidents, maintenance] = await Promise.all([
    prisma.serviceStatus.findMany(),
    prisma.platformIncident.findMany({
      where: { published: true },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { updates: { orderBy: { createdAt: "asc" }, take: 1 } },
    }),
    prisma.maintenanceWindow.findMany({
      where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
      orderBy: { scheduledStart: "asc" },
      take: 5,
    }),
  ]);

  const byKey = new Map(statusRows.map((r) => [r.key, r]));
  const components: (PublicComponent | null)[] = SYSTEM_SERVICES.map((svc) => {
    const row = byKey.get(svc.key);
    const input: ComponentInput = {
      key: svc.key,
      label: svc.label,
      state: row?.state ?? "UNKNOWN",
      lastCheckedAt: row?.lastCheckedAt ?? null,
      stale: !row || isStale(row!, now, FRESH_MS),
      note: row?.note ?? null,
    };
    return publicComponent(input);
  });

  const overall = computeOverallState({ components, incidents });

  return NextResponse.json({
    version: STATUS_VERSION,
    updatedAt: new Date(now).toISOString(),
    overall,
    components,
    incidents: incidents.map(publicIncidentSummary),
    maintenance: maintenance.map(publicMaintenance),
  });
}
