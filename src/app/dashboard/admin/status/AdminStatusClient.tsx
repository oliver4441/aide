"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  shortDateTime,
} from "@/components/admin/AdminUi";

type IncidentSummary = {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  published: boolean;
  resolvedAt?: string | null;
  components?: { key: string }[];
  updates?: { status: string; message: string; createdAt: string; authorEmail: string }[];
};

type StatusOverview = {
  version: number;
  updatedAt: string;
  overall: string;
  components: { key: string; label: string; state: string; note?: string | null; stale?: boolean }[];
  incidents: { id: string; title: string; severity: string; status: string; createdAt: string }[];
  maintenance: { id: string; title: string; status: string; scheduledStart: string; scheduledEnd: string }[];
};

export default function AdminStatusPage() {
  const [data, setData] = useState<StatusOverview | null>(null);
  const [incidents, setIncidents] = useState<IncidentSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [sRes, iRes] = await Promise.all([
          fetch("/api/status", { cache: "no-store" }),
          fetch("/api/admin/status/incidents", { cache: "no-store" }),
        ]);
        const [sBody, iBody] = await Promise.all([sRes.json().catch(() => ({})), iRes.json().catch(() => ({}))]);
        if (!iRes.ok && iRes.status !== 403) throw new Error(iBody.error || "Could not load status.");
        if (!cancelled) {
          setData(sBody as StatusOverview);
          if (iRes.ok) setIncidents(iBody.incidents as IncidentSummary[]);
        }
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);
  const svc = data?.components ?? [];

  return (
    <div>
      <PageHeader
        title="Status"
        description="Service health, incidents and maintenance publishing. Public pages remain reachable without sign-in."
        meta={data ? `Overall: ${data.overall} · Updated ${shortDateTime(data.updatedAt)}` : undefined}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={5} label="Loading status" />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {svc.map((c) => (
              <Panel key={c.key} title={c.label} description={c.note ?? undefined} footer={<span className="text-[10px] text-secondary">state: {c.state}{c.stale ? " (stale)" : ""}</span>}>
                <StatusBadge status={c.state} label={c.stale ? "STALE" : c.state} />
              </Panel>
            ))}
          </div>

          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-black text-ink">Incidents</h2>
            <Link
              href="/dashboard/admin/status/new"
              className="rounded-sm border border-rule bg-ground px-3 py-1.5 text-xs font-black text-ink hover:bg-accent/10"
            >
              + New incident
            </Link>
          </div>

          {!incidents || incidents.length === 0 ? (
            <EmptyState title="No incidents" description="Publish an incident when service health degrades. Kept auditable with timestamps and transitions." />
          ) : (
            <div className="divide-y divide-rule rounded-sm border border-rule bg-ground">
              {incidents.map((inc) => (
                <div key={inc.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <Link href={`/dashboard/admin/status/${inc.id}`} className="block truncate text-sm font-medium text-ink hover:text-accent">
                      {inc.title}
                    </Link>
                    <p className="text-[11px] text-secondary">
                      {shortDateTime(inc.createdAt)} · {inc.components?.map((c) => c.key).join(", ") || "Platform"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!inc.published && <span className="text-[10px] text-secondary/70">draft</span>}
                    <StatusBadge status={inc.status} label={inc.status.replace("_", " ")} />
                    <StatusBadge status={inc.severity} label={inc.severity} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
