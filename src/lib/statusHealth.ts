// AIDE-UX-06: lightweight synthetic health probes that drive the status page.
// Each probe returns { ok, note } and never throws. The status service also
// maintains an independent heartbeat so the page can tell stale monitoring
// apart from "everything green".

import { prisma } from "@/lib/prisma";

/** Current freshness threshold for a component check (5 minutes). */
export const FRESH_MS = 5 * 60 * 1000;

type ProbeResult = { ok: boolean; note: string };

export type HealthResults = Record<string, ProbeResult>;

async function probeDatabase(): Promise<ProbeResult> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, note: "Database reachable" };
  } catch (err) {
    return { ok: false, note: (err as Error)?.message ?? "Database unreachable" };
  }
}

/**
 * Run the synthetic probes and persist results to ServiceStatus (with
 * lastCheckedAt) plus an independent StatusHeartbeat row. The heartbeat lets
 * the public page report "unknown/stale" when this whole process has not run
 * recently — never silently report Operational from stale data.
 */
export async function runHealthChecks(): Promise<{ checkedAt: string; results: HealthResults }> {
  const [db] = await Promise.all([probeDatabase()]);
  const now = new Date();
  const results: HealthResults = { database: db };
  return { checkedAt: now.toISOString(), results };
}

/**
 * Merge probe results into the ServiceStatus table per key, preserving the
 * other components' latest known state. A failed synthetic check marks the
 * component DEGRADED (not an automatic platform outage — validation is
 * applied before a responder escalates to an incident).
 */
export async function applyHealthResults({ checkedAt, results }: { checkedAt: string; results: HealthResults }) {
  await prisma.$transaction(async (tx) => {
    for (const [key, probe] of Object.entries(results)) {
      const row = await tx.serviceStatus.findUnique({ where: { key } });
      if (!row) continue;
      const nextState = probe.ok ? "OPERATIONAL" : "DEGRADED";
      const note = probe.ok ? probe.note : `Synthetic check failed: ${probe.note}`;
      await tx.serviceStatus.update({
        where: { id: row.id },
        data: { state: nextState, note, lastCheckedAt: new Date(checkedAt) },
      });
    }
    await tx.statusHeartbeat.create({ data: { checkedAt: new Date(checkedAt) } });
  });
}

export const statusHealth = Object.freeze({
  FRESH_MS,
  runHealthChecks,
  applyHealthResults,
});
