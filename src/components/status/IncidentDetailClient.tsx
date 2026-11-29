"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { cn } from "@/lib/utils";

type Update = { id: string; status: string; message: string; createdAt: string };
type Detail = {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string;
  resolvedAt?: string | null;
  components?: string[];
  summary?: string | null;
  updates: Update[];
};

const SEV: Record<string, string> = {
  CRITICAL: "bg-red-600/10 text-red-600",
  MAJOR: "bg-orange-600/10 text-orange-600",
  MINOR: "bg-amber-600/10 text-amber-600",
  INFO: "bg-secondary/10 text-secondary",
};

function fmt(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function IncidentDetailClient() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/status/${params.id}`, { cache: "no-store" });
        if (!res.ok) {
          if (active) setError(true);
          return;
        }
        const json = await res.json();
        if (active) setData(json);
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [params.id]);

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="text-sm text-secondary">
          Incident not found.{" "}
          <Link href="/status" className="text-accent hover:underline">
            Back to status
          </Link>
          .
        </p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl animate-pulse px-4 py-10 text-secondary">
        Loading incident…
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Link href="/status" className="text-xs font-medium text-accent hover:underline">
        ← System status
      </Link>
      <h1 className="mt-2 font-display text-2xl font-black tracking-tight text-ink">{data.title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("rounded-sm px-1.5 py-0.5 font-black uppercase", SEV[data.severity] ?? SEV.INFO)}>
          {data.severity}
        </span>
        <span className="text-secondary">{data.status.replace("_", " ")}</span>
        <span className="text-secondary">Started {fmt(data.createdAt)}</span>
        {data.resolvedAt && <span className="text-emerald-600">Resolved {fmt(data.resolvedAt)}</span>}
      </div>
      {data.components?.length ? (
        <p className="mt-3 text-sm text-secondary">Affected: {data.components.join(", ")}</p>
      ) : null}
      {data.summary && <p className="mt-4 text-sm text-ink">{data.summary}</p>}

      <h2 className="mb-2 mt-8 text-xs font-black uppercase tracking-widest text-secondary">Updates</h2>
      <ol className="relative space-y-6 border-l border-rule pl-6">
        {data.updates.map((u) => (
          <li key={u.id} className="relative">
            <span className="absolute -left-[27px] top-1.5 h-2 w-2 rounded-full bg-accent" />
            <p className="text-[11px] font-black uppercase tracking-wide text-secondary">
              {u.status.replace("_", " ")} · {fmt(u.createdAt)}
            </p>
            <p className="mt-1 text-sm text-ink">{u.message}</p>
          </li>
        ))}
        {data.updates.length === 0 && (
          <li className="relative text-sm text-secondary">No updates recorded yet.</li>
        )}
      </ol>
    </main>
  );
}
