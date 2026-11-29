"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type RetentionPolicy = {
  id?: string;
  businessId?: string;
  minRetentionDays: number;
  maxRetentionDays: number | null;
};

type Hold = {
  id: string;
  name: string;
  description: string | null;
  scope: string;
  entityType: string | null;
  entityId: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  active: boolean;
  createdAt: string;
  releasedAt: string | null;
};

type BreakGlass = {
  id: string;
  targetRole: string;
  reason: string;
  reasonCode: string | null;
  active: boolean;
  expiresAt: string | null;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  grantor: { email: string | null } | null;
  grantee: { email: string | null } | null;
};

/**
 * AIDE-ENT-06 (phase 2): retention & legal-hold controls for this business.
 * The server decides authority — this UI only reads/writes via tenant APIs.
 */
export default function AuditPolicyPage() {
  const [policy, setPolicy] = useState<RetentionPolicy | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [grants, setGrants] = useState<BreakGlass[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [minDays, setMinDays] = useState(2555);
  const [maxDays, setMaxDays] = useState("");
  const [savingPolicy, setSavingPolicy] = useState(false);

  // New-hold form
  const [showForm, setShowForm] = useState(false);
  const [holdName, setHoldName] = useState("");
  const [holdDesc, setHoldDesc] = useState("");
  const [holdScope, setHoldScope] = useState("all");
  const [holdEntity, setHoldEntity] = useState("");
  const [holdEntityId, setHoldEntityId] = useState("");
  const [holdDateFrom, setHoldDateFrom] = useState("");
  const [holdDateTo, setHoldDateTo] = useState("");
  const [holdError, setHoldError] = useState("");
  const [purgeResult, setPurgeResult] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [policyRes, holdsRes, grantRes] = await Promise.all([
        fetch("/api/audit/retention"),
        fetch("/api/audit/legal-hold"),
        fetch("/api/audit/break-glass"),
      ]);
      const policyData = await policyRes.json().catch(() => ({}));
      const holdsData = await holdsRes.json().catch(() => ({}));
      const grantData = await grantRes.json().catch(() => ({}));
      if (!policyRes.ok || !holdsRes.ok || !grantRes.ok) {
        setError(policyData.error || holdsData.error || grantData.error || "Could not load retention controls");
      } else {
        setPolicy(policyData.policy ?? null);
        setHolds(holdsData.holds ?? []);
        setGrants(grantData.grants ?? []);
        if (policyData.policy) {
          setMinDays(policyData.policy.minRetentionDays ?? 2555);
          setMaxDays(policyData.policy.maxRetentionDays ? String(policyData.policy.maxRetentionDays) : "");
        }
      }
    } catch {
      setError("Network error — please try again");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savePolicy = async () => {
    setSavingPolicy(true);
    try {
      const res = await fetch("/api/audit/retention", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minRetentionDays: minDays,
          maxRetentionDays: maxDays.trim() ? Number(maxDays) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not save retention policy");
      } else {
        setPolicy(data.policy);
        setError("");
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const createHold = async () => {
    setHoldError("");
    if (!holdName.trim()) {
      setHoldError("Hold name is required");
      return;
    }
    try {
      const res = await fetch("/api/audit/legal-hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: holdName,
          description: holdDesc || undefined,
          scope: holdScope,
          entityType: holdScope === "entityType" ? holdEntity : undefined,
          entityId: holdScope === "entityId" ? holdEntityId : undefined,
          dateFrom: holdScope === "dateRange" && holdDateFrom ? holdDateFrom : undefined,
          dateTo: holdScope === "dateRange" && holdDateTo ? holdDateTo : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setHoldError(data.error || "Could not create legal hold");
      } else {
        setHoldName("");
        setHoldDesc("");
        setHoldEntity("");
        setHoldEntityId("");
        setHoldDateFrom("");
        setHoldDateTo("");
        setShowForm(false);
        void load();
      }
    } catch {
      setHoldError("Network error — please try again");
    }
  };

  const releaseHold = async (id: string) => {
    try {
      const res = await fetch(`/api/audit/legal-hold/${id}/release`, { method: "POST" });
      if (!res.ok) setError("Could not release hold");
      else void load();
    } catch {
      setError("Network error — please try again");
    }
  };

  const runPurge = async (dryRun: boolean) => {
    setPurgeResult("Running…");
    try {
      const res = await fetch("/api/audit/retention/purge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPurgeResult(data.error || "Purge failed");
      } else if (dryRun) {
        setPurgeResult(
          `Dry run: ${data.candidates ?? 0} older than retention, ${data.eligible ?? 0} eligible to purge, ${data.retained ?? 0} protected by holds.`
        );
      } else {
        setPurgeResult(`Purged ${data.purged ?? 0} events (${data.retained ?? 0} kept under holds).`);
      }
    } catch {
      setPurgeResult("Network error — please try again");
    }
  };

  return (
    <div className="space-y-6 font-reading">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-black text-ink">Audit Retention & Legal Holds</h1>
          <p className="font-display text-sm text-secondary mt-1">
            Control how long audit evidence is kept, and lock events that must outlive retention.
          </p>
        </div>
        <Link href="/dashboard/settings" className="np-btn text-xs px-4 py-2">Back to settings</Link>
      </div>

      {error && <p className="text-xs font-display text-danger">{error}</p>}
      {loading ? (
        <p className="text-sm text-secondary">Loading…</p>
      ) : (
        <>
          <div className="border border-rule p-6 bg-ground space-y-4">
            <h2 className="font-display text-lg font-black text-ink">Retention Policy</h2>
            <p className="text-sm text-secondary">
              Audits older than the maximum retention are purged — unless under a legal hold.
            </p>
            <div className="flex flex-wrap items-end gap-4">
              <label className="block">
                <span className="text-xs text-secondary">Minimum retention (days)</span>
                <input
                  type="number"
                  value={minDays}
                  min={30}
                  onChange={(e) => setMinDays(Number(e.target.value))}
                  className="mt-1 px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                />
              </label>
              <label className="block">
                <span className="text-xs text-secondary">Maximum retention (days, blank = 7y default)</span>
                <input
                  type="number"
                  value={maxDays}
                  min={30}
                  placeholder="2555"
                  onChange={(e) => setMaxDays(e.target.value)}
                  className="mt-1 px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                />
              </label>
              <button type="button" onClick={() => void savePolicy()} disabled={savingPolicy} className="np-btn text-xs px-4 py-2 disabled:opacity-40">
                {savingPolicy ? "Saving…" : "Save policy"}
              </button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
              <button type="button" onClick={() => void runPurge(true)} className="np-btn text-xs px-4 py-2">Dry-run purge</button>
              <button type="button" onClick={() => void runPurge(false)} className="np-btn np-btn--accent text-xs px-4 py-2">
                Execute purge
              </button>
              {purgeResult && <span className="text-xs text-secondary self-center">{purgeResult}</span>}
            </div>
          </div>

          <div className="border border-rule bg-ground">
            <div className="border-b border-rule px-4 py-2 flex items-center justify-between">
              <span className="font-display font-black text-xs text-secondary">LEGAL HOLDS</span>
              <button type="button" onClick={() => setShowForm(!showForm)} className="np-btn text-xs px-3 py-1">
                {showForm ? "Cancel" : "+ New hold"}
              </button>
            </div>

            {showForm && (
              <div className="p-4 border-b border-rule space-y-3">
                <div className="grid md:grid-cols-2 gap-3">
                  <input value={holdName} onChange={(e) => setHoldName(e.target.value)} placeholder="Hold name (e.g. Litigation XYZ)" className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                  <input value={holdDesc} onChange={(e) => setHoldDesc(e.target.value)} placeholder="Description (optional)" className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                </div>
                <select value={holdScope} onChange={(e) => setHoldScope(e.target.value)} className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent">
                  <option value="all">All audit events in this business</option>
                  <option value="entityType">Specific entity type</option>
                  <option value="entityId">Specific record (ID)</option>
                  <option value="dateRange">Date range</option>
                </select>
                {holdScope === "entityType" && (
                  <input value={holdEntity} onChange={(e) => setHoldEntity(e.target.value)} placeholder="Entity type (e.g. sale)" className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                )}
                {holdScope === "entityId" && (
                  <input value={holdEntityId} onChange={(e) => setHoldEntityId(e.target.value)} placeholder="Record ID" className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                )}
                {holdScope === "dateRange" && (
                  <div className="flex gap-3">
                    <input type="date" value={holdDateFrom} onChange={(e) => setHoldDateFrom(e.target.value)} className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                    <input type="date" value={holdDateTo} onChange={(e) => setHoldDateTo(e.target.value)} className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent" />
                  </div>
                )}
                {holdError && <p className="text-xs text-danger">{holdError}</p>}
                <button type="button" onClick={() => void createHold()} className="np-btn np-btn--accent text-xs px-4 py-2">Create legal hold</button>
              </div>
            )}

            {holds.length === 0 ? (
              <p className="p-4 text-sm text-secondary">No legal holds. Add one to protect audit evidence from retention purge.</p>
            ) : (
              <ul className="divide-y divide-rule">
                {holds.map((h) => (
                  <li key={h.id} className="p-4 flex flex-wrap gap-x-6 gap-y-2 items-center">
                    <div className="flex-1 min-w-[220px]">
                      <p className="font-display text-sm font-black text-ink">{h.name}</p>
                      <p className="text-xs text-secondary">
                        Scope: <span className="font-mono">{h.scope}</span>
                        {h.entityType ? ` · ${h.entityType}` : ""}
                        {h.entityId ? ` · ${h.entityId}` : ""}
                        {h.dateFrom ? ` · ${h.dateFrom}` : ""}
                        {h.dateTo ? ` → ${h.dateTo}` : ""} ·{" "}
                        <span className={h.active ? "text-success" : "text-secondary"}>{h.active ? "active" : "released"}</span>
                      </p>
                    </div>
                    {h.active && (
                      <button type="button" onClick={() => void releaseHold(h.id)} className="np-btn text-xs px-3 py-1">
                        Release
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* AIDE-ENT-06 (phase 2): break-glass elevation */}
          <div className="border border-rule bg-ground">
            <div className="border-b border-rule px-4 py-2 flex items-center justify-between">
              <span className="font-display font-black text-xs text-secondary">BREAK-GLASS ELEVATION</span>
              <span className="text-[10px] text-secondary">{grants.filter((g) => g.active).length} active</span>
            </div>
            <ul className="divide-y divide-rule">
              {grants.length === 0 ? (
                <li className="p-4 text-xs text-secondary">
                  In an emergency (for example a cashier locked out with a customer at the till), an owner or manager
                  can issue a short-lived elevated grant letting the member act with a higher role. Every grant, revocation
                  and use is written to the tamper-evident audit trail. Grants are enforced server-side — this page only
                  lists them.
                </li>
              ) : (
                grants.map((g) => (
                  <li key={g.id} className="p-4 flex flex-wrap gap-x-6 gap-y-2 items-center">
                    <div className="flex-1 min-w-[220px]">
                      <p className="font-display text-sm font-black text-ink">
                        {g.grantee?.email ?? "unknown"} → <span className="font-mono">{g.targetRole}</span>
                      </p>
                      <p className="text-xs text-secondary">{g.reason}</p>
                      <p className="text-xs text-secondary">
                        Grantor: {g.grantor?.email ?? "system"} · Created {new Date(g.createdAt).toLocaleString()}
                        {g.expiresAt ? ` · Expires ${new Date(g.expiresAt).toLocaleString()}` : ""} ·{" "}
                        <span className={g.active ? "text-success" : "text-secondary"}>
                          {g.active ? "active" : g.revokedAt ? `revoked ${new Date(g.revokedAt).toLocaleString()}` : "expired"}
                        </span>
                      </p>
                    </div>
                  </li>
                ))
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
