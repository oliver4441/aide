"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { syncEngine } from "@/lib/sync";
import db from "@/lib/db";
import { syncNotificationsWithServer } from "@/lib/notifications";

const AUTO_SYNC_MS = 30_000;

/**
 * Runs the outbox push + server pull in the background for the signed-in
 * dashboard. There is no manual trigger: the engine syncs on a timer, on
 * reconnect, on focus/visibility, and when the service worker wakes the page.
 * Pending notification read/dismiss markers are flushed on the same cadence.
 */
export default function BackgroundSync() {
  const { status } = useSession();

  useEffect(() => {
    if (status !== "authenticated") return;

    syncEngine.startAutoSync(AUTO_SYNC_MS);

    const flushNotifications = async () => {
      if (!navigator.onLine) return;
      try {
        const pending = await db.notifications
          .filter((n) => Boolean(n.data?.__pending))
          .count();
        if (pending > 0) await syncNotificationsWithServer();
      } catch {
        // Advisory: retried on the next tick.
      }
    };
    const timer = setInterval(() => void flushNotifications(), AUTO_SYNC_MS);
    window.addEventListener("online", flushNotifications);

    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flushNotifications);
      syncEngine.stopAutoSync();
    };
  }, [status]);

  return null;
}
