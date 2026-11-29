"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type ComponentRow = {
  key: string;
  label: string;
  state: string;
  note?: string | null;
  lastCheckedAt?: string | null;
  stale?: boolean;
};

type IncidentRow = {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string;
  resolvedAt?: string | null;
  components?: string[];
};

type MaintenanceRow = {
  id: string;
  title: string;
  status: string;
  scheduledStart: string;
  scheduledEnd: string;
  components?: string[];
};

type StatusPayload = {
  version: number;
  updatedAt: string;
  overall: string;
  components: ComponentRow[];
  incidents: IncidentRow[];
  maintenance: MaintenanceRow[];
};

const STYLE: Record<string, { dot: string; label: string; text: string }> = {
  OPERATIONAL: { dot: "bg-emerald-500", label: "Operational", text: "text-emerald-600" },
  DEGRADED: { dot: "bg-amber-500", label: "Degraded", text: "text-amber-600" },
  PARTIAL_OUTAGE: { dot: "bg-orange-500", label: "Partial outage", text: "text-orange-600" },
  MAJOR_OUTAGE: { dot: "bg-red-500", label: "Major outage", text: "text-red-600" },
  MAINTENANCE: { dot: "bg-blue-500", label: "Maintenance", text: "text-blue-600" },
  UNKNOWN: { dot: "bg-secondary/40", label: "Unknown", text: "text-secondary" },
};

function stateStyle(state: string) {
  return STYLE[state] ?? STYLE.UNKNOWN;
}

function fmt(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function SevBadge({ severity }: { severity: string }) {
  const map: Record<string, string> = {
    CRITICAL: "bg-red-600/10 text-red-600",
    MAJOR: "bg-orange-600/10 text-orange-600",
    MINOR: "bg-amber-600/10 text-amber-600",
    INFO: "bg-secondary/10 text-secondary",
  };
  return (
    <span className={cn("rounded-sm px-1.5 py-0.5 text-[10px] font-black uppercase", map[severity] ?? map.INFO)}>
      {severity}
    </span>
  );
}

export default function StatusPageClient() {
  const [data, setData] = useState<StatusPayload | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json();
        if (active) { setData(json); setError(false); }
      } catch {
        if (active) setError(true);
      }
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => { active = false; clearInterval(t); };
  }, []);

  const overall = data?.overall ?? "UNKNOWN";
  const overallStyle = stateStyle(overall);

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-8 border-b border-rule pb-6">
        <Link href="/" className="text-xs font-medium text-accent hover:underline">← Aide</Link>
        <h1 className="mt-2 font-display text-3xl font-black tracking-tight text-ink">System status</h1>
        <p className="mt-1 text-sm text-secondary">
          Real-time availability of Aide services. This page is served
          independently so it remains reachable during an incident.
        </p>
        <div className="mt-4 flex items-center gap-2">
          <span className={cn("h-2.5 w-2.5 rounded-full", overallStyle.dot)} />
          <span className={cn("font-display font-black", overallStyle.text)}>{overallStyle.label}</span>
          {data && <span className="ml-2 text-xs text-secondary">Updated {fmt(data.updatedAt)}</span>}
        </div>
      </header>

      {error && !data ? (
        <div className="rounded-sm border border-rule bg-ground p-6 text-center text-sm text-secondary">
          <p className="font-display font-black text-ink">Status unavailable</p>
          <p className="mt-1 text-xs">
            We could not reach the status service right now. Please try again shortly.
          </p>
          <button
            onClick={() => { setError(false); setData(null); window.location.reload(); }}
            className="mt-4 text-xs font-black text-accent"
          >
            Retry
          </button>
        </div>
      ) : null}

      <section aria-label="Service components">
        <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-secondary">Services</h2>
        {!data && !error ? (
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-sm border border-rule bg-ground" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-rule rounded-sm border border-rule bg-ground">
            {data?.components.map((c) => {
              const s = stateStyle(c.stale ? "UNKNOWN" : c.state);
              return (
                <div key={c.key} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-ink">{c.label}</p>
                    {c.note && <p className="text-xs text-secondary">{c.note}</p>}
                    {c.lastCheckedAt && <p className="text-[10px] text-secondary/70">Checked {fmt(c.lastCheckedAt)}</p>}
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    {c.stale && <span className="text-[10px] text-secondary/70">stale</span>}
                    <span className={cn("h-2 w-2 rounded-full", s.dot)} />
                    <span className={cn("text-xs font-black", s.text)}>{s.label}</span>
                  </div>
                </div>
              );
            })}
            {data && data.components.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-secondary">No component data yet.</p>
            )}
          </div>
        )}
      </section>

      {data?.incidents.length ? (
        <section aria-label="Incidents" className="mt-8">
          <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-secondary">Incidents</h2>
          <ul className="divide-y divide-rule rounded-sm border border-rule bg-ground">
            {data.incidents.map((inc) => (
              <li key={inc.id} className="px-4 py-3">
                <Link href={`/status/${inc.id}`} className="flex items-center justify-between gap-3 text-left">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink hover:text-accent">{inc.title}</p>
                    <p className="text-[11px] text-secondary">
                      {fmt(inc.createdAt)} · {inc.components?.join(", ") || "Platform"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <SevBadge severity={inc.severity} />
                    <span className="text-xs text-secondary">{inc.status}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data?.maintenance.length ? (
        <section aria-label="Scheduled maintenance" className="mt-8">
          <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-secondary">Maintenance</h2>
          <ul className="divide-y divide-rule rounded-sm border border-rule bg-ground">
            {data.maintenance.map((m) => (
              <li key={m.id} className="px-4 py-3">
                <p className="text-sm font-medium text-ink">{m.title}</p>
                <p className="text-[11px] text-secondary">
                  {fmt(m.scheduledStart)} → {fmt(m.scheduledEnd)} · {m.status.replace("_", " ")}{" "}
                  · {m.components?.join(", ") || "Platform"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
