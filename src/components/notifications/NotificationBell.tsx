"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useNotifications } from "@/hooks/useNotifications";
import type { NotificationRecord, NotificationType } from "@/lib/db";
import NotificationFilters from "./NotificationFilters";

const dotColor: Record<NotificationType, string> = {
  sales: "border-success",
  inventory: "border-warning",
  customers: "border-accent",
  team: "border-accent",
  security: "border-error",
  billing: "border-error",
  integrations: "border-ink",
  system: "border-ink",
  business: "border-error",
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

/** Only allow internal dashboard destinations; never navigate to arbitrary URLs. */
function safeRoute(n: NotificationRecord): string | null {
  const route = n.actionUrl ?? n.data?.route;
  return typeof route === "string" && route.startsWith("/dashboard") && !route.startsWith("//")
    ? route.slice(0, 500)
    : null;
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const {
    filtered, unread, filter, setFilter, markRead, markAllRead, remove,
    syncing, syncError, syncNow,
  } = useNotifications();

  const openAtIndex = (n: NotificationRecord) => {
    if (!n.read) markRead(n.id);
    setOpen(false);
    const route = safeRoute(n);
    if (route) router.push(route);
  };

  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications, ${unread} unread`}
        aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center border border-rule bg-ground text-secondary hover:text-ink font-display"
      >
        <span className="text-lg">🔔</span>
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 h-5 min-w-[20px] border border-rule bg-error text-ground text-[10px] font-black flex items-center justify-center px-1">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-12 z-[71] w-[min(92vw,380px)] border border-rule bg-ground" role="dialog" aria-label="Notifications">
            <div className="flex items-center justify-between border-b border-rule px-4 py-3 font-display">
              <div className="flex items-center gap-2">
                <span className="text-lg">🔔</span>
                <span className="text-sm font-black text-ink">Notifications</span>
                {unread > 0 && (
                  <span className="border border-rule bg-error text-ground text-[10px] font-black px-1.5 py-0.5">
                    {unread} new
                  </span>
                )}
              </div>
              {filtered.length > 0 && (
                <button onClick={markAllRead} className="flex items-center gap-1 text-xs font-black text-accent">
                  Mark all read
                </button>
              )}
            </div>

            <NotificationFilters value={filter} onChange={setFilter} compact />

            {syncError && (
              <div className="flex items-center justify-between border-b border-rule bg-warning/10 px-3 py-1.5 text-[10px] text-secondary">
                <span>Offline — showing saved notifications</span>
                <button type="button" onClick={() => void syncNow()} className="font-black text-accent">Retry</button>
              </div>
            )}

            <div className="max-h-[min(55vh,400px)] overflow-y-auto">
              {syncing && filtered.length === 0 ? (
                <p className="px-6 py-10 text-center text-secondary font-display text-sm">Loading…</p>
              ) : filtered.length === 0 ? (
                <div className="px-6 py-10 text-center text-secondary font-display">
                  <span className="text-2xl">🔔</span>
                  <p className="mt-2">{filter === "unread" ? "Nothing unread" : "You're all caught up"}</p>
                  <p className="text-[10px] mt-1">New alerts will appear here</p>
                </div>
              ) : (
                filtered.map((n) => (
                  <div
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openAtIndex(n)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openAtIndex(n); }}
                    className={`group relative flex gap-3 border-b border-rule px-4 py-3 cursor-pointer ${!n.read ? "border-l-2 border-l-accent" : ""}`}
                  >
                    <span className={`mt-1.5 h-2 w-2 shrink-0 border rounded-full ${dotColor[n.type]}`} />
                    <div className="min-w-0 flex-1">
                      <p className={`text-[13px] ${!n.read ? "font-black text-ink" : "font-display text-secondary"}`}>
                        {n.title}
                        {n.severity === "CRITICAL" && (
                          <span className="ml-2 text-[9px] font-black text-error">CRITICAL</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-secondary">{n.message}</p>
                      <span className="mt-1 block text-[10px] text-secondary">{timeAgo(n.createdAt)}</span>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); remove(n.id); }}
                      aria-label="Dismiss"
                      className="self-start text-secondary opacity-0 group-hover:opacity-100 hover:text-error p-1"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-rule font-display">
              <Link
                href="/dashboard/notifications"
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-center gap-1.5 border-b border-rule py-2.5 text-xs font-black text-ink"
              >
                View all notifications
              </Link>
            </div>
          </div>
        </>
      )}
    </>
  );
}
