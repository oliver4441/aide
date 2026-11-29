"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type AuditRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  createdAt: string;
  actor: { id: string; name: string | null; email: string | null } | null;
  hash: string;
  prevHash: string;
};

type VerifyResult = {
  valid: boolean;
  events: number;
  chainRoot?: string;
  brokenAtIndex?: number;
  brokenId?: string;
};

/**
 * AIDE-ENT-06: searchable audit history with chain verification and evidence
 * export. All reads go through tenant-scoped APIs; this UI never decides
 * authorization — server roles/templates do.
 */
export default function AuditPage() {
  const [events, setEvents] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const limit = 100;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: String(limit) });
      if (q.trim()) params.set("q", q.trim());
      if (action.trim()) params.set("action", action.trim());
      const res = await fetch(`/api/audit?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not load audit history");
      } else {
        setEvents(data.events ?? []);
        setTotal(data.total ?? 0);
      }
    } catch {
      setError("Network error — please try again");
    } finally {
      setLoading(false);
    }
  }, [q, action]);

  useEffect(() => {
    void load();
  }, [load]);

  const runVerification = async () => {
    setVerifying(true);
    try {
      const res = await fetch("/api/audit/verify");
      const data = await res.json().catch(() => ({}));
      setVerify(res.ok ? data.result : null);
    } finally {
      setVerifying(false);
    }
  };

  const exportCsv = () => {
    const params = new URLSearchParams({ export: "csv" });
    if (q.trim()) params.set("q", q.trim());
    if (action.trim()) params.set("action", action.trim());
    window.location.href = `/api/audit?${params.toString()}`;
  };

  const exportEvidence = async (signed: boolean) => {
    try {
      const res = await fetch(`/api/audit/evidence?${signed ? "sign=1" : ""}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setError(data?.error || "Could not build evidence package");
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aide-audit-evidence-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not export evidence — please try again");
    }
  };

  return (
    <div className="space-y-6 font-reading">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-black text-ink">Audit History</h1>
          <p className="font-display text-sm text-secondary mt-1">
            Tamper-evident record of security and business actions in this business.
          </p>
        </div>
        <Link href="/dashboard/settings" className="np-btn text-xs px-4 py-2">
          Back to settings
        </Link>
      </div>

      <div className="border border-rule p-4 bg-ground space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search summary, entity or action…"
            className="flex-1 min-w-[200px] px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
          />
          <input
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Exact action (optional)"
            className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
          />
          <button type="button" onClick={() => void load()} className="np-btn text-xs px-4 py-2">
            Search
          </button>
          <button type="button" onClick={exportCsv} className="np-btn text-xs px-4 py-2">
            Export CSV
          </button>
          <button type="button" onClick={() => void exportEvidence(false)} className="np-btn text-xs px-4 py-2">
            Export evidence (JSON)
          </button>
          <button
            type="button"
            onClick={() => void exportEvidence(true)}
            title="HMAC-signed with a server secret so a third party can verify provenance"
            className="np-btn text-xs px-4 py-2"
          >
            Signed evidence
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-3">
          <button
            type="button"
            onClick={() => void runVerification()}
            disabled={verifying}
            className="np-btn np-btn--accent text-xs px-4 py-2 disabled:opacity-40"
          >
            {verifying ? "Verifying…" : "Verify chain"}
          </button>
          {verify && (
            <p className={`text-xs font-display ${verify.valid ? "text-success" : "text-danger"}`}>
              {verify.valid
                ? `Chain intact — ${verify.events} events, root ${verify.chainRoot?.slice(0, 16)}…`
                : `Chain BROKEN at event #${(verify.brokenAtIndex ?? 0) + 1} (${verify.brokenId ?? "unknown"})`}
            </p>
          )}
        </div>
        {error && <p className="text-xs font-display text-danger">{error}</p>}
      </div>

      <div className="border border-rule bg-ground">
        <div className="border-b border-rule px-4 py-2 flex justify-between text-xs text-secondary">
          <span className="font-display font-black">EVENTS</span>
          <span>{total} total</span>
        </div>
        {loading ? (
          <p className="p-4 text-sm text-secondary">Loading…</p>
        ) : events.length === 0 ? (
          <p className="p-4 text-sm text-secondary">No audit events found.</p>
        ) : (
          <ul className="divide-y divide-rule">
            {events.map((e) => (
              <li key={e.id} className="p-4 flex flex-wrap gap-x-6 gap-y-1 items-baseline">
                <span className="font-mono text-xs text-secondary w-44">
                  {new Date(e.createdAt).toLocaleString()}
                </span>
                <span className="font-display text-xs font-black text-ink w-48">{e.action}</span>
                <span className="text-xs text-secondary flex-1 min-w-[200px]">
                  {e.summary || `${e.entityType}${e.entityId ? ` · ${e.entityId}` : ""}`}
                  {e.actor?.email ? ` — ${e.actor.email}` : ""}
                </span>
                <span className="font-mono text-[10px] text-secondary w-full truncate" title={e.hash}>
                  hash {e.hash}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
