"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bell, CheckCheck, RotateCcw, Trash2 } from "lucide-react";
import { useNotifications } from "@/hooks/useNotifications";
import type { NotificationRecord, NotificationType } from "@/lib/db";
import { NOTIFICATION_CATEGORIES } from "@/lib/notifications";
import NotificationFilters from "@/components/notifications/NotificationFilters";
import { cn } from "@/lib/utils";
import UiButton from "@/components/ui/UiButton";

const dotColor: Record<NotificationType, string> = {
  sales: "bg-success",
  inventory: "bg-warning",
  customers: "bg-accent",
  team: "bg-accent",
  security: "bg-danger",
  billing: "bg-danger",
  integrations: "bg-ink",
  system: "bg-ink",
  business: "bg-danger",
};

function timeAgo(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function safeRoute(n: NotificationRecord): string | null {
  const route = n.actionUrl ?? n.data?.route;
  return typeof route === "string" && route.startsWith("/dashboard") && !route.startsWith("//")
    ? route.slice(0, 500) : null;
}

export default function NotificationCenterPage() {
  const router = useRouter();
  const {
    filtered, unread, filter, setFilter, markRead, markUnread, markAllRead, remove,
    clear, syncing, syncError, syncNow,
  } = useNotifications();
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});

  const loadPrefs = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/preferences", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setPrefs(Object.fromEntries((data.preferences ?? []).map((p: any) => [p.category, p.enabled])));
    } catch { /* offline: leave local defaults */ }
  }, []);

  useEffect(() => { if (showPrefs) void loadPrefs(); }, [showPrefs, loadPrefs]);

  const togglePref = async (category: string, enabled: boolean) => {
    setPrefs((p) => ({ ...p, [category]: enabled }));
    try {
      await fetch("/api/notifications/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: [{ category, enabled, minSeverity: "INFO" }] }),
      });
    } catch { setPrefs((p) => ({ ...p, [category]: !enabled })); }
  };

  const open = (n: NotificationRecord) => {
    if (!n.read) markRead(n.id);
    const route = safeRoute(n);
    if (route) router.push(route);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm font-medium text-secondary hover:text-ink">
          <ArrowLeft className="w-4 h-4" /> Back to dashboard
        </Link>
        <div className="mt-3 flex items-center justify-between">
          <h1 className="font-display text-2xl md:text-3xl font-black text-ink">Notifications</h1>
          <div className="flex gap-2">
            <button onClick={() => void syncNow()} disabled={syncing} aria-label="Refresh notifications"
              className="flex items-center gap-1 text-xs font-medium text-secondary hover:text-accent disabled:opacity-50">
              <RotateCcw className={cn("w-3.5 h-3.5", syncing && "animate-spin")} /> Refresh
            </button>
            {filtered.length > 0 && (
              <button onClick={markAllRead} className="flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>
        </div>
        <p className="text-sm text-secondary">{unread > 0 ? `${unread} unread` : "You're all caught up"}</p>
        {syncError && <p className="mt-1 text-xs text-warning">Offline — showing saved notifications. Changes will sync when you reconnect.</p>}
      </div>

      <NotificationFilters value={filter} onChange={setFilter} />

      {filtered.length === 0 ? (
        <div className="border border-rule bg-ground p-10 text-center">
          <Bell className="w-10 h-10 mx-auto mb-3 text-secondary/40" />
          <p className="text-sm font-medium text-ink">
            {filter === "unread" ? "Nothing unread" : filter === "all" ? "No notifications yet" : "Nothing in this category"}
          </p>
          <p className="text-xs text-secondary mt-1">Alerts about sales, inventory, team and security will appear here.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((n) => (
            <div key={n.id} className={cn(
              "group relative flex gap-3 border border-rule bg-ground p-4",
              !n.read && "border-accent/30 bg-accent/[0.04]"
            )}>
              <button type="button" onClick={() => open(n)} className="flex min-w-0 flex-1 gap-3 text-left">
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-none", dotColor[n.type])} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm leading-snug", !n.read ? "font-semibold text-ink" : "font-medium text-secondary")}>
                    {n.title}
                    {n.severity === "CRITICAL" && <span className="ml-2 text-[10px] font-black text-danger">CRITICAL</span>}
                  </span>
                  <span className="mt-0.5 block text-xs text-secondary">{n.message}</span>
                  <span className="mt-1 flex items-center gap-2 text-[10px] text-secondary/50">
                    {timeAgo(n.createdAt)}
                    {n.channel === "server" && <span className="bg-accent/10 px-1 py-0.5 font-medium text-accent">synced</span>}
                    {n.type === "security" || n.type === "billing" ? (
                      <span className="px-1 py-0.5 text-secondary">Required notice</span>
                    ) : null}
                  </span>
                </span>
              </button>
              <div className="flex shrink-0 flex-col gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                <button type="button" onClick={() => n.read ? markUnread(n.id) : markRead(n.id)}
                  aria-label={n.read ? "Mark unread" : "Mark read"} className="p-1 text-secondary hover:text-accent">
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => remove(n.id)} aria-label="Dismiss" className="p-1 text-secondary hover:text-danger">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
          <button onClick={clear} className="w-full border border-rule py-2 text-xs font-medium text-secondary hover:text-danger">
            Clear all notifications
          </button>
        </div>
      )}

      <div className="border border-rule bg-ground">
        <button type="button" onClick={() => setShowPrefs((v) => !v)} aria-expanded={showPrefs}
          className="w-full px-4 py-3 text-left text-sm font-semibold text-ink">
          {showPrefs ? "Hide delivery preferences" : "Delivery preferences"}
        </button>
        {showPrefs && (
          <div className="border-t border-rule px-4 py-3">
            <p className="mb-3 text-xs text-secondary">
              Critical security and billing notices are always delivered, even when a category is muted.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {NOTIFICATION_CATEGORIES.map((c) => (
                <label key={c.type} className="flex items-start gap-2 text-xs">
                  <input type="checkbox" checked={prefs[c.type] ?? true}
                    onChange={(e) => void togglePref(c.type, e.target.checked)}
                    className="mt-0.5 accent-accent" />
                  <span><span className="font-medium text-ink">{c.label}</span>
                    <span className="block text-secondary">{c.hint}</span></span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      <UiButton href="/dashboard" variant="outline" className="w-full">Back to dashboard</UiButton>
    </div>
  );
}
