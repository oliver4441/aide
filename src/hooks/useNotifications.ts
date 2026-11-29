"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import db, { NotificationRecord, NotificationType } from "@/lib/db";
import {
  addNotification,
  clearNotifications,
  deleteNotification,
  isNotificationsEnabled,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  setNotificationsEnabled,
  syncNotificationsWithServer,
} from "@/lib/notifications";

export type NotificationFilter = "all" | "unread" | NotificationType;

const POLL_MS = 30_000;
const LAST_UNREAD_KEY = "aide_notif_unread_count";

export function useNotifications() {
  const [enabled, setEnabled] = useState(true);
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [serverUnread, setServerUnread] = useState<number | null>(null);

  const items = useLiveQuery(
    () => db.notifications.orderBy("createdAt").reverse().filter((n) => !n.deletedAt).limit(200).toArray(),
    [],
    [] as NotificationRecord[]
  );

  const unread = useLiveQuery(
    () => db.notifications.filter((n) => !n.read && !n.deletedAt).count(),
    [],
    0
  );

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setSyncError(false);
    try {
      await syncNotificationsWithServer();
    } catch {
      setSyncError(true);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    isNotificationsEnabled().then((v) => {
      if (!mounted) return;
      setEnabled(Boolean(v));
      setReady(true);
    });
    return () => { mounted = false; };
  }, []);

  // AIDE-UX-04: seed low-stock alerts once per day, with a dedupe key so a
  // second device or a re-render cannot create a second alert.
  useEffect(() => {
    if (!enabled) return;
    let seeded = false;
    (async () => {
      const products = await db.products.filter((p) => p.isActive).toArray();
      const low = products.filter((p) => p.quantity <= p.lowStock && !p.isService);
      if (low.length === 0) return;
      const existing = await db.notifications
        .filter((n) => Boolean(n.dedupeKey?.startsWith("inventory.low-stock:")))
        .toArray();
      if (existing.length > 0 || seeded) return;
      seeded = true;
      await addNotification({
        type: "inventory",
        severity: "WARNING",
        actionUrl: "/dashboard/inventory",
        dedupeKey: "inventory.low-stock:local",
        title: `${low.length} item${low.length > 1 ? "s" : ""} low in stock`,
        message: low.slice(0, 3).map((p) => p.name).join(", ") + (low.length > 3 ? ` +${low.length - 3} more` : ""),
        data: { route: "/dashboard/inventory" },
      });
    })();
  }, [enabled]);

  // Reconcile on mount and periodically. Polling the lightweight count keeps
  // tabs/devices consistent without pulling full notification payloads.
  useEffect(() => {
    void syncNow();
    const timer = setInterval(() => {
      void (async () => {
        try {
          const res = await fetch("/api/notifications/unread-count", { cache: "no-store" });
          if (!res.ok) { setSyncError(true); return; }
          const data = await res.json();
          setServerUnread(data.unreadCount ?? 0);
          const previous = Number(typeof localStorage !== "undefined"
            ? localStorage.getItem(LAST_UNREAD_KEY) ?? -1 : -1);
          if (data.unreadCount !== previous) {
            await syncNow();
            if (typeof localStorage !== "undefined") {
              localStorage.setItem(LAST_UNREAD_KEY, String(data.unreadCount));
            }
          }
        } catch {
          setSyncError(true); // offline: preserve local state, retry next tick
        }
      })();
    }, POLL_MS);
    const onFocus = () => void syncNow();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncNow]);

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "unread") return items.filter((n) => !n.read);
    return items.filter((n) => n.type === filter);
  }, [items, filter]);

  const toggleEnabled = useCallback(async (v: boolean) => {
    await setNotificationsEnabled(v);
    setEnabled(v);
  }, []);

  const markRead = useCallback((id: string) => {
    void markNotificationRead(id);
  }, []);

  const markUnread = useCallback((id: string) => {
    void markNotificationUnread(id);
  }, []);

  const markAllRead = useCallback(() => {
    void markAllNotificationsRead();
  }, []);

  const remove = useCallback((id: string) => {
    void deleteNotification(id);
  }, []);

  const clear = useCallback(() => {
    void clearNotifications();
  }, []);

  return {
    items,
    filtered,
    unread,
    serverUnread,
    enabled,
    ready,
    filter,
    setFilter,
    syncing,
    syncError,
    syncNow,
    toggleEnabled,
    markRead,
    markUnread,
    markAllRead,
    remove,
    clear,
    notify: addNotification,
  };
}

export type { NotificationType };
