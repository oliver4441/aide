"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useSyncHealth, describeConflict } from "@/hooks/useSyncHealth";
import { ERROR_CATEGORY, SYNC_STATE, classifyError } from "@/lib/syncHealth.mjs";
import type { SyncQueueItem } from "@/lib/db";

const CATEGORY_LABELS: Record<string, string> = {
  [ERROR_CATEGORY.AUTH]: "Authorization",
  [ERROR_CATEGORY.NETWORK]: "Network / offline",
  [ERROR_CATEGORY.VALIDATION]: "Invalid data",
  [ERROR_CATEGORY.CONFLICT]: "Conflict",
  [ERROR_CATEGORY.SERVER]: "Server failure",
  [ERROR_CATEGORY.EXPIRED_SESSION]: "Expired session",
  [ERROR_CATEGORY.UNSUPPORTED_SCHEMA]: "App version mismatch",
  [ERROR_CATEGORY.UNKNOWN]: "Other",
};

function timeLabel(value: string | null): string {
  if (!value) return "Never";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleString();
}

function Metric({ label, value, tone }: { label: string; value: string | number; tone?: "bad" | "good" }) {
  return (
    <div className="border border-rule bg-ground p-4">
      <p className="font-display text-xs uppercase tracking-wider text-secondary">{label}</p>
      <p className={`font-display text-2xl font-black mt-1 ${tone === "bad" ? "text-accent" : tone === "good" ? "text-ink" : "text-ink"}`}>
        {value}
      </p>
    </div>
  );
}

/**
 * AIDE-UX-08: dedicated sync health and recovery surface. All state comes
 * from the local outbox and the sync engine; this page never authorizes
 * anything and never exposes another tenant's records.
 */
export default function SyncHealthPage() {
  const { snapshot, loading, error: loadError, refresh, retryEligible, buildDiagnostic } = useSyncHealth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const failures = useMemo(
    () => (snapshot?.items ?? []).filter((i) => Boolean(i.error) || i.status === SYNC_STATE.QUARANTINED),
    [snapshot]
  );

  const runRetry = useCallback(async () => {
    setBusy(true);
    setNotice("");
    try {
      const count = await retryEligible(acknowledged);
      setNotice(count > 0 ? `${count} operation(s) queued for retry.` : "No safe operations to retry.");
    } catch {
      setNotice("Could not queue a retry. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [acknowledged, retryEligible]);

  const exportDiagnostic = useCallback(async () => {
    const diagnostic = await buildDiagnostic();
    const blob = new Blob([JSON.stringify(diagnostic, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aide-sync-${diagnostic.supportRef}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`Diagnostic exported. Support reference: ${diagnostic.supportRef}`);
  }, [buildDiagnostic]);

  if (loading || !snapshot) {
    return (
      <div className="p-8 font-display text-secondary">
        {loadError ? `Sync health unavailable: ${loadError}` : "Loading sync health…"}
      </div>
    );
  }

  const { queue, lastError } = snapshot;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-black text-ink">Sync Health</h1>
          <p className="font-display text-sm text-secondary mt-1">
            Device-local outbox status for this workspace. Server and integration health are reported separately.
          </p>
        </div>
        <button className="np-btn" onClick={() => void refresh()} disabled={busy}>
          Refresh status
        </button>
      </header>

      {loadError && (
        <div className="border border-rule bg-ground p-3 font-display text-sm text-accent" role="alert">
          Could not refresh local status: {loadError}
        </div>
      )}
      {notice && (
        <div className="border border-rule bg-ground p-3 font-display text-sm text-ink" role="status">
          {notice}
        </div>
      )}

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Metric label="Connectivity" value={snapshot.isOnline ? "Online" : "Offline"} tone={snapshot.isOnline ? "good" : "bad"} />
        <Metric label="Pending uploads" value={queue.byState[SYNC_STATE.PENDING] + queue.byState[SYNC_STATE.RETRY]} />
        <Metric label="Failed / quarantined" value={queue.failedCount} tone={queue.failedCount > 0 ? "bad" : "good"} />
        <Metric label="Conflicts" value={snapshot.conflicts} tone={snapshot.conflicts > 0 ? "bad" : "good"} />
      </section>

      <section className="border border-rule bg-ground p-5 space-y-2">
        <h2 className="font-display text-lg font-black text-ink">Last successful sync</h2>
        <p className="font-display text-sm text-secondary">
          {timeLabel(snapshot.lastSuccessAt)} · device <span className="font-mono">{snapshot.deviceId}</span>
        </p>
        {lastError && (
          <div className="mt-3 border-l-2 border-accent pl-3">
            <p className="font-display text-sm text-ink">
              Last error: {CATEGORY_LABELS[lastError.category] ?? lastError.category} — {lastError.message}
            </p>
            <p className="font-mono text-xs text-secondary mt-1">Reference: {lastError.ref} · {timeLabel(lastError.at)}</p>
          </div>
        )}
      </section>

      <section className="border border-rule bg-ground p-5">
        <h2 className="font-display text-lg font-black text-ink mb-3">Failures by category</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <div key={key} className="flex justify-between border border-rule px-3 py-2">
              <span className="font-display text-xs text-secondary">{label}</span>
              <span className="font-mono text-sm text-ink">{queue.byCategory[key] ?? 0}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="border border-rule bg-ground p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-display text-lg font-black text-ink">Affected operations</h2>
            <p className="font-display text-xs text-secondary">
              Only this device&apos;s outbox. Record IDs are local references, never another tenant&apos;s data.
            </p>
          </div>
          <div className="flex gap-2">
            <button className="np-btn" onClick={exportDiagnostic} disabled={busy}>
              Export diagnostic
            </button>
            <button className="np-btn np-btn--accent" onClick={() => void runRetry()} disabled={busy || !snapshot.isOnline}>
              Retry eligible
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2 font-display text-xs text-secondary mb-3">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            I understand that retrying sales, stock movements or payments re-submits them. The server de-duplicates by
            the original record ID, but I should confirm no duplicate was already created.
          </span>
        </label>

        {failures.length === 0 ? (
          <p className="font-display text-sm text-secondary">No failed operations on this device.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-rule font-display text-xs uppercase text-secondary">
                  <th className="py-2 pr-3">Resource</th>
                  <th className="py-2 pr-3">Record</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Attempts</th>
                  <th className="py-2">Explanation</th>
                </tr>
              </thead>
              <tbody>
                {failures.map((item: SyncQueueItem, index) => {
                  const c = classifyError(item.error);
                  return (
                    <tr key={item.key ?? `${item.table}:${item.recordId}:${index}`} className="border-b border-rule align-top">
                      <td className="py-2 pr-3 font-display text-sm text-ink">{item.table}</td>
                      <td className="py-2 pr-3 font-mono text-xs text-secondary">{item.recordId.slice(0, 12)}</td>
                      <td className="py-2 pr-3 font-display text-xs text-secondary">{item.status ?? "pending"}</td>
                      <td className="py-2 pr-3 font-display text-xs text-ink">{CATEGORY_LABELS[c.category] ?? c.category}</td>
                      <td className="py-2 pr-3 font-mono text-xs text-secondary">{item.attempts ?? 0}</td>
                      <td className="py-2 font-display text-xs text-secondary">
                        {c.message || "Rejected — no detail supplied"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {snapshot.conflicts > 0 && (
        <section className="border border-rule bg-ground p-5">
          <h2 className="font-display text-lg font-black text-ink mb-2">Open conflicts ({snapshot.conflicts})</h2>
          <p className="font-display text-sm text-secondary">
            Conflicts are never silently overwritten. Resolve them from Settings → Sync conflicts, then refresh this page.
          </p>
          <Link href="/dashboard/settings" className="np-btn mt-3 inline-block">
            Open sync settings
          </Link>
        </section>
      )}
    </div>
  );
}
