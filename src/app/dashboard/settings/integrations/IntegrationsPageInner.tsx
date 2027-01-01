"use client";

/**
 * Integrations & API settings (Settings → Integrations).
 *
 * Management UI for the existing machine-integration APIs:
 * - scoped API keys  (GET/POST/PATCH/DELETE /api/integrations/api-keys)
 * - signed webhooks  (GET/POST/PATCH     /api/integrations/webhooks)
 *
 * Owners/Managers only (enforced server-side). Plaintext keys and webhook
 * secrets are returned exactly once by the API and shown once here — after
 * that only hashes/prefixes exist server-side, so copy them into your
 * secret store immediately.
 *
 * NOTE: SCOPES / WEBHOOK_EVENTS below mirror apiKeyCore.mjs /
 * webhookCore.mjs. Those cores import node:crypto, so they cannot be
 * bundled into the browser — keep these lists in sync when scopes change.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/dashboard/PageHeader";

const SCOPES = [
  "products:read", "products:write",
  "sales:read", "sales:write",
  "customers:read", "customers:write",
  "inventory:read", "inventory:write",
  "webhooks:read", "webhooks:write",
] as const;

const WEBHOOK_EVENTS = [
  "sale.created", "product.created", "stock.adjusted",
  "invoice.created", "payment.received", "import.completed",
] as const;

interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface WebhookRecord {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
  _count?: { deliveries: number };
}

export default function IntegrationsPageInner() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<WebhookRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["products:read", "sales:read"]);
  const [keyExpiry, setKeyExpiry] = useState("");
  const [revealedKey, setRevealedKey] = useState<{ name: string; secret: string } | null>(null);

  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>(["sale.created"]);
  const [revealedHookSecret, setRevealedHookSecret] = useState<{ url: string; secret: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [keysRes, hooksRes] = await Promise.all([
        fetch("/api/integrations/api-keys", { cache: "no-store" }),
        fetch("/api/integrations/webhooks", { cache: "no-store" }),
      ]);
      if (keysRes.status === 403 || hooksRes.status === 403) {
        throw new Error("Only Owners and Managers can manage integrations.");
      }
      if (!keysRes.ok || !hooksRes.ok) throw new Error("Could not load your integrations.");
      const keysData = await keysRes.json();
      const hooksData = await hooksRes.json();
      setKeys(keysData.keys || []);
      setSubscriptions(hooksData.subscriptions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your integrations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleIn = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) { setError("Give the key a name first."); return; }
    if (keyScopes.length === 0) { setError("Select at least one scope."); return; }
    setBusyId("create-key");
    setError("");
    try {
      const res = await fetch("/api/integrations/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: keyName.trim(),
          scopes: keyScopes,
          expiresAt: keyExpiry ? new Date(keyExpiry).toISOString() : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not create the API key.");
      setRevealedKey({ name: data.record?.name || keyName.trim(), secret: data.key || "" });
      setKeyName("");
      setNotice("API key created. Copy it now — it is shown only once.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the API key.");
    } finally {
      setBusyId(null);
    }
  };

  const rotateKey = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch("/api/integrations/api-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not rotate the key.");
      setRevealedKey({ name: data.record?.name || "Rotated key", secret: data.key || "" });
      setNotice("Key rotated. The old key is revoked — update your integration with the new one.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rotate the key.");
    } finally {
      setBusyId(null);
    }
  };

  const revokeKey = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch(`/api/integrations/api-keys?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not revoke the key.");
      setNotice("API key revoked. Integrations using it will stop working.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke the key.");
    } finally {
      setBusyId(null);
    }
  };

  const createWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hookUrl.trim()) { setError("Enter the webhook URL first."); return; }
    if (hookEvents.length === 0) { setError("Select at least one event."); return; }
    setBusyId("create-hook");
    setError("");
    try {
      const res = await fetch("/api/integrations/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: hookUrl.trim(), events: hookEvents }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not create the webhook.");
      setRevealedHookSecret({ url: data.record?.url || hookUrl.trim(), secret: data.secret || "" });
      setHookUrl("");
      setNotice("Webhook created. Copy the signing secret now — it is shown only once.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the webhook.");
    } finally {
      setBusyId(null);
    }
  };

  const rotateHookSecret = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch("/api/integrations/webhooks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not rotate the signing secret.");
      setRevealedHookSecret({ url: "Rotated webhook", secret: data.secret || "" });
      setNotice("Signing secret rotated. Update your receiver with the new secret.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rotate the signing secret.");
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard unavailable */ }
  };

  return (
    <div className="dash-page space-y-8 font-reading">
      <PageHeader
        kicker="Settings"
        title="Integrations & API"
        description="Connect Aide to your CRM, e-commerce store or your own systems with scoped API keys and signed webhooks — no double data entry."
        actions={
          <Link href="/dashboard/settings" className="np-btn">
            Back to settings
          </Link>
        }
      />

      {error && (
        <div className="border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">{error}</div>
      )}
      {notice && (
        <div className="border border-rule bg-ground p-3 text-sm text-ink" role="status">{notice}</div>
      )}

      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-2">How integrations work</h2>
        <p className="font-display text-sm text-secondary">
          Aide exposes a scoped API (products, sales, customers, inventory) and signed
          webhooks for events like <span className="font-mono">sale.created</span> and{" "}
          <span className="font-mono">payment.received</span>. Give a developer or an
          integration partner a key with only the scopes they need — they can build
          Shopify/WooCommerce/CRM syncs, accounting exports or custom tools on top.
          Aide does not host a native app marketplace; connections are built with
          these keys and webhooks. Full request/response details are in the{" "}
          <Link href="/docs" className="font-black text-ink hover:underline">API documentation</Link>.
        </p>
      </div>

      {revealedKey && (
        <div className="border border-ink p-4 bg-ground" role="alert">
          <p className="font-display text-sm font-black text-ink">API key for “{revealedKey.name}” — copy it now</p>
          <p className="mt-1 text-xs text-secondary">Shown only once. Store it in your secret manager, never in code.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="font-mono text-xs break-all border border-rule px-2 py-1.5 bg-ink/5">{revealedKey.secret}</code>
            <button type="button" onClick={() => copyText(revealedKey.secret)} className="np-btn text-xs px-3 py-1.5">Copy</button>
            <button type="button" onClick={() => setRevealedKey(null)} className="np-btn text-xs px-3 py-1.5">Done</button>
          </div>
        </div>
      )}

      {revealedHookSecret && (
        <div className="border border-ink p-4 bg-ground" role="alert">
          <p className="font-display text-sm font-black text-ink">Webhook signing secret — copy it now</p>
          <p className="mt-1 text-xs text-secondary">Shown only once. Your receiver uses it to verify Aide&apos;s signatures.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="font-mono text-xs break-all border border-rule px-2 py-1.5 bg-ink/5">{revealedHookSecret.secret}</code>
            <button type="button" onClick={() => copyText(revealedHookSecret.secret)} className="np-btn text-xs px-3 py-1.5">Copy</button>
            <button type="button" onClick={() => setRevealedHookSecret(null)} className="np-btn text-xs px-3 py-1.5">Done</button>
          </div>
        </div>
      )}

      {/* API keys */}
      <form onSubmit={createKey} className="dash-page-panel space-y-4">
        <h2 className="font-display text-lg font-black text-ink">API keys</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="np-kicker" htmlFor="api-key-name">Key name</label>
            <input
              id="api-key-name"
              type="text"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="e.g. Shopify sync, Accountant export"
              className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent mt-1"
            />
          </div>
          <div>
            <label className="np-kicker" htmlFor="api-key-expiry">Expires (optional)</label>
            <input
              id="api-key-expiry"
              type="date"
              value={keyExpiry}
              onChange={(e) => setKeyExpiry(e.target.value)}
              className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent mt-1"
            />
          </div>
        </div>
        <div>
          <span className="np-kicker">Scopes — grant the minimum your integration needs</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {SCOPES.map((scope) => (
              <label key={scope} className="flex items-center gap-1.5 border border-rule px-2.5 py-1.5 font-display text-xs text-ink">
                <input
                  type="checkbox"
                  checked={keyScopes.includes(scope)}
                  onChange={() => setKeyScopes((cur) => toggleIn(cur, scope))}
                />
                <span className="font-mono">{scope}</span>
              </label>
            ))}
          </div>
        </div>
        <button type="submit" disabled={busyId === "create-key"} className="np-btn np-btn--accent">
          {busyId === "create-key" ? "Creating…" : "Create API key"}
        </button>
      </form>

      <div className="dash-page-panel dash-page-panel--flush overflow-x-auto">
        {loading ? (
          <p className="p-6 text-sm text-secondary font-display">Loading integrations…</p>
        ) : keys.length === 0 ? (
          <p className="p-6 text-sm text-secondary font-display">No API keys yet. Create one for each integration so you can revoke them independently.</p>
        ) : (
          <table className="w-full font-display text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-xs uppercase tracking-wider text-secondary">
                <th className="p-3">Key</th>
                <th className="p-3">Scopes</th>
                <th className="p-3">Last used</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="border-b border-rule/50">
                  <td className="p-3 text-ink font-black">
                    {k.name}
                    <span className="block text-xs font-normal text-secondary font-mono">{k.prefix}…</span>
                  </td>
                  <td className="p-3 text-secondary">{(k.scopes || []).join(", ")}</td>
                  <td className="p-3 text-secondary">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString() : "Never"}</td>
                  <td className="p-3 text-secondary">
                    {k.revokedAt ? "Revoked" : k.expiresAt && new Date(k.expiresAt).getTime() < Date.now() ? "Expired" : "Active"}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {!k.revokedAt && (
                      <>
                        <button type="button" disabled={busyId === k.id} onClick={() => rotateKey(k.id)} className="np-btn text-xs px-3 py-1.5 mr-2">Rotate</button>
                        <button type="button" disabled={busyId === k.id} onClick={() => revokeKey(k.id)} className="np-btn text-xs px-3 py-1.5">Revoke</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Webhooks */}
      <form onSubmit={createWebhook} className="dash-page-panel space-y-4">
        <h2 className="font-display text-lg font-black text-ink">Webhooks</h2>
        <div>
          <label className="np-kicker" htmlFor="webhook-url">Receiver URL (HTTPS)</label>
          <input
            id="webhook-url"
            type="url"
            value={hookUrl}
            onChange={(e) => setHookUrl(e.target.value)}
            placeholder="https://your-system.example.com/aide-webhooks"
            className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent mt-1"
          />
        </div>
        <div>
          <span className="np-kicker">Events</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {WEBHOOK_EVENTS.map((event) => (
              <label key={event} className="flex items-center gap-1.5 border border-rule px-2.5 py-1.5 font-display text-xs text-ink">
                <input
                  type="checkbox"
                  checked={hookEvents.includes(event)}
                  onChange={() => setHookEvents((cur) => toggleIn(cur, event))}
                />
                <span className="font-mono">{event}</span>
              </label>
            ))}
          </div>
        </div>
        <button type="submit" disabled={busyId === "create-hook"} className="np-btn np-btn--accent">
          {busyId === "create-hook" ? "Creating…" : "Create webhook"}
        </button>
      </form>

      <div className="dash-page-panel dash-page-panel--flush overflow-x-auto">
        {loading ? (
          <p className="p-6 text-sm text-secondary font-display">Loading…</p>
        ) : subscriptions.length === 0 ? (
          <p className="p-6 text-sm text-secondary font-display">No webhooks yet. Subscribe a receiver to get sale, invoice, payment and stock events in real time.</p>
        ) : (
          <table className="w-full font-display text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-xs uppercase tracking-wider text-secondary">
                <th className="p-3">Receiver</th>
                <th className="p-3">Events</th>
                <th className="p-3">Deliveries</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((s) => (
                <tr key={s.id} className="border-b border-rule/50">
                  <td className="p-3 text-ink font-black break-all">{s.url}</td>
                  <td className="p-3 text-secondary">{(s.events || []).join(", ")}</td>
                  <td className="p-3 text-secondary">{s._count?.deliveries ?? 0}</td>
                  <td className="p-3 text-secondary">{s.active ? "Active" : "Inactive"}</td>
                  <td className="p-3 text-right">
                    <button type="button" disabled={busyId === s.id} onClick={() => rotateHookSecret(s.id)} className="np-btn text-xs px-3 py-1.5">
                      Rotate secret
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
