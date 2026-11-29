"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader, Panel, StatusBadge, shortDateTime, Timeline, LoadingBlock } from "@/components/admin/AdminUi";
import { INCIDENT_STATUS } from "@/lib/statusConstants";

type Update = { id: string; status: string; message: string; createdAt: string; authorEmail: string };
type Incident = {
  id: string;
  title: string;
  severity: string;
  status: string;
  summary?: string | null;
  components?: { key: string }[];
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  published: boolean;
  updates: Update[];
};

export default function IncidentConsoleClient() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [incident, setIncident] = useState<Incident | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [nextStatus, setNextStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/admin/status/incidents/${params.id}`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Could not load incident");
        if (!cancelled) {
          setIncident(body.incident);
          setNextStatus(body.incident.status);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [params.id, reloadKey]);

  const update = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/status/incidents/${params.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Update failed");
      setMessage("");
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingBlock rows={4} label="Loading incident" />;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!incident) return <p className="text-sm text-secondary">Incident not found.</p>;

  return (
    <div>
      <PageHeader
        title={incident.title}
        description={`${incident.severity} · ${incident.status.replace("_", " ")} · started ${shortDateTime(incident.createdAt)}${incident.resolvedAt ? ` · resolved ${shortDateTime(incident.resolvedAt)}` : ""}${incident.published ? "" : " · draft"}`}
        meta={
          <button onClick={() => router.push("/dashboard/admin/status")} className="text-xs text-accent hover:underline">
            ← All incidents
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <Panel title="Recent updates">
            <Timeline
              items={(incident.updates ?? []).map((u) => ({
                id: u.id,
                title: `${u.status.replace("_", " ")} · ${shortDateTime(u.createdAt)}`,
                detail: u.message,
                meta: u.authorEmail,
              }))}
            />
          </Panel>

          <Panel title="Add update">
            <label className="mb-2 block">
              <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">New status</span>
              <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none">
                {Object.values(INCIDENT_STATUS).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
              className="mb-3 w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              placeholder="Describe the current state, what changed, and what users should expect…" />
            <div className="flex gap-2">
              <button
                onClick={() => update({ status: nextStatus, message })}
                disabled={!message.trim() || busy}
                className="rounded-sm bg-accent px-3 py-1.5 text-xs font-black text-white disabled:opacity-40"
              >
                Post update
              </button>
              {incident.status !== "RESOLVED" && (
                <button
                  onClick={() => update({ status: "RESOLVED", message: "Service is operating normally. We will continue to monitor." })}
                  disabled={busy}
                  className="rounded-sm border border-rule px-3 py-1.5 text-xs font-black text-ink"
                >
                  Mark resolved
                </button>
              )}
            </div>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Affected components">
            <div className="flex flex-wrap gap-2">
              {(incident.components ?? []).map((c: { key: string }) => (
                <span key={c.key} className="rounded-sm border border-rule bg-ground px-2 py-1 text-[11px] text-ink">{c.key}</span>
              ))}
            </div>
          </Panel>
          <Panel title="Controls">
            <div className="space-y-2">
              <StatusBadge status={incident.status} label={incident.status.replace("_", " ")} />
              <div className="flex gap-2">
                {incident.published ? (
                  <button onClick={() => update({ published: false })} disabled={busy} className="rounded-sm border border-rule px-3 py-1.5 text-xs text-ink">Unpublish</button>
                ) : (
                  <button onClick={() => update({ published: true })} disabled={busy} className="rounded-sm border border-rule px-3 py-1.5 text-xs text-ink">Publish</button>
                )}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
