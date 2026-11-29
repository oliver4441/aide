"use client";

import { useCallback, useEffect, useState } from "react";
import db, { SyncQueueItem, SyncConflictRecord } from "@/lib/db";
import { syncEngine } from "@/lib/sync";
import {
  summarizeQueue,
  safeRetryCandidates,
  diagnosticRef,
  classifyError,
} from "@/lib/syncHealth.mjs";

export type SyncHealthSnapshot = {
  isOnline: boolean;
  isSyncing: boolean;
  deviceId: string;
  lastSuccessAt: string | null;
  lastError: { category: string; message: string; ref: string; at: string } | null;
  queue: ReturnType<typeof summarizeQueue>;
  conflicts: number;
  items: SyncQueueItem[];
  localLastSync: string | null;
};

/**
 * AIDE-UX-08: live, local-only view of outbox health. Reads Dexie directly so
 * the page survives restarts and reconnects; no tenant data is inferred from a
 * client-supplied businessId. Server-side summaries remain a separate,
 * authorized surface.
 */
export function useSyncHealth() {
  const [snapshot, setSnapshot] = useState<SyncHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setError("");
    try {
      const [items, conflicts] = await Promise.all([
        db.syncQueue.toArray(),
        db.syncConflicts.count(),
      ]);
      const status = syncEngine.getStatus();
      setSnapshot({
        isOnline: status.isOnline,
        isSyncing: status.isSyncing,
        deviceId: status.deviceId,
        lastSuccessAt: status.lastSuccessAt || localStorage.getItem("aide_last_sync"),
        lastError: status.lastError,
        queue: summarizeQueue(items),
        conflicts,
        items,
        localLastSync: localStorage.getItem("aide_last_sync"),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read local sync state");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsubscribe = syncEngine.subscribe(() => void refresh());
    return unsubscribe;
  }, [refresh]);

  /** Retry only safe candidates. Financial rows require explicit consent. */
  const retryEligible = useCallback(
    async (acknowledgeSensitive: boolean) => {
      const items = await db.syncQueue.toArray();
      const candidates = safeRetryCandidates(items, { acknowledgeSensitive }) as SyncQueueItem[];
      if (candidates.length === 0) return 0;
      const now = new Date().toISOString();
      await db.syncQueue.bulkUpdate(
        candidates
          .filter((item) => item.key !== undefined)
          .map((item) => ({
            key: item.key as number,
            changes: { status: "pending" as const, updatedAt: now, attempts: 0, error: undefined },
          }))
      );
      await refresh();
      if (navigator.onLine) void syncEngine.sync();
      return candidates.length;
    },
    [refresh]
  );

  /** Build a redacted diagnostic payload with a support reference. */
  const buildDiagnostic = useCallback(async () => {
    const items = await db.syncQueue.toArray();
    const status = syncEngine.getStatus();
    const classified = items
      .filter((item) => Boolean(item.error))
      .slice(0, 50)
      .map((item) => {
        const c = classifyError(item.error);
        return {
          table: item.table,
          recordId: item.recordId,
          state: item.status ?? "pending",
          attempts: item.attempts ?? 0,
          category: c.category,
          message: c.message,
          ref: diagnosticRef(item.table, c.message),
        };
      });
    const summary = summarizeQueue(items);
    return {
      schema: "aide.sync.diagnostic.v1",
      generatedAt: new Date().toISOString(),
      deviceId: status.deviceId,
      connectivity: status.isOnline ? "online" : "offline",
      lastSuccessAt: status.lastSuccessAt,
      lastError: status.lastError
        ? {
            category: status.lastError.category,
            message: status.lastError.message,
            ref: status.lastError.ref,
            at: status.lastError.at,
          }
        : null,
      summary: {
        total: summary.total,
        byState: summary.byState,
        byCategory: summary.byCategory,
        retryableCount: summary.retryableCount,
        quarantinedCount: summary.quarantinedCount,
      },
      operations: classified,
      supportRef: diagnosticRef(status.deviceId, JSON.stringify(summary.byCategory)),
    };
  }, []);

  return { snapshot, loading, error, refresh, retryEligible, buildDiagnostic };
}

export function describeConflict(conflict: SyncConflictRecord): string {
  return `${conflict.entityType}: ${conflict.entityId}`;
}
