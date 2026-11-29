"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/admin/AdminUi";
import { SERVICE_STATES, INCIDENT_SEVERITY, INCIDENT_STATUS, SYSTEM_SERVICES } from "@/lib/statusConstants";

export default function NewIncidentClient() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<string>(INCIDENT_SEVERITY.MINOR);
  const [status, setStatus] = useState<string>(INCIDENT_STATUS.INVESTIGATING);
  const [summary, setSummary] = useState("");
  const [message, setMessage] = useState("");
  const [components, setComponents] = useState<string[]>([]);
  const [published, setPublished] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggle = (key: string) =>
    setComponents((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const submit = async () => {
    if (!title.trim()) { setErr("Title is required"); return; }
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/admin/status/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, severity, status, summary, message, components, published }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not publish incident");
      router.push(`/dashboard/admin/status/${body.incident.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="New incident" description="Publish a service incident. Creating an incident immediately affects the public status page once published." />
      <div className="max-w-2xl space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none focus:border-accent" placeholder="e.g. Delayed login requests" />
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">Severity</span>
            <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none">
              {Object.values(INCIDENT_SEVERITY).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none">
              {Object.values(INCIDENT_STATUS).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">Summary</span>
          <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none focus:border-accent" />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-black uppercase tracking-wider text-secondary">First update message</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} className="w-full border border-rule bg-ground px-3 py-2 text-sm text-ink outline-none focus:border-accent" />
        </label>

        <fieldset>
          <legend className="mb-1 text-xs font-black uppercase tracking-wider text-secondary">Affected components</legend>
          <div className="flex flex-wrap gap-2">
            {SYSTEM_SERVICES.map((s) => (
              <button key={s.key} type="button" onClick={() => toggle(s.key)}
                className={`rounded-sm border px-2 py-1 text-[11px] ${components.includes(s.key) ? "border-accent bg-accent/10 text-ink" : "border-rule bg-ground text-secondary"}`}>
                {s.label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          Publish to the public status page immediately
        </label>

        {err && <p className="text-sm text-red-600">{err}</p>}

        <div className="flex gap-3">
          <button onClick={submit} disabled={busy} className="rounded-sm bg-accent px-4 py-2 text-sm font-black text-white disabled:opacity-50">
            {busy ? "Creating…" : published ? "Create & publish" : "Save as draft"}
          </button>
          <button onClick={() => router.push("/dashboard/admin/status")} className="rounded-sm border border-rule px-4 py-2 text-sm text-ink">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
