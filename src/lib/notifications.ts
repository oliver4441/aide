import db, { NotificationRecord, NotificationType, NotificationPrefRecord } from "./db";

export type { NotificationRecord, NotificationType } from "./db";

export const NOTIFICATION_CATEGORIES: { type: NotificationType; label: string; hint: string }[] = [
  { type: "sales", label: "Sales", hint: "Sale completed, refunds, payments received" },
  { type: "inventory", label: "Inventory", hint: "Low stock, out of stock, stock adjustments" },
  { type: "customers", label: "Customers", hint: "New customer, customer activity" },
  { type: "team", label: "Team", hint: "Invitations, roles and access changes" },
  { type: "security", label: "Security", hint: "MFA and session events" },
  { type: "billing", label: "Billing", hint: "Subscription and payment events" },
  { type: "integrations", label: "Integrations", hint: "Connected service failures" },
  { type: "system", label: "System", hint: "Sync, backups and system notices" },
  { type: "business", label: "Business", hint: "Daily summary, reports, business alerts" },
];

const PREF_ENABLED = "enabled";
const LAST_SYNC_KEY = "aide_notif_last_sync";

export async function isNotificationsEnabled(): Promise<boolean> {
  const row = await db.notificationPrefs.get(PREF_ENABLED);
  return row ? row.value : true;
}

export async function setNotificationsEnabled(value: boolean) {
  await db.notificationPrefs.put({ key: PREF_ENABLED, value } satisfies NotificationPrefRecord);
}

export async function isCategoryEnabled(type: NotificationType): Promise<boolean> {
  const row = await db.notificationPrefs.get(type);
  return row ? row.value : true;
}

export async function setCategoryEnabled(type: NotificationType, value: boolean) {
  await db.notificationPrefs.put({ key: type, value } satisfies NotificationPrefRecord);
}

const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : `n_${Date.now()}_${Math.random().toString(36).slice(2)}`);

export async function addNotification(partial: {
  type: NotificationType;
  title: string;
  message: string;
  data?: any;
  businessId?: string;
  severity?: NotificationRecord["severity"];
  actionUrl?: string;
  dedupeKey?: string;
}): Promise<NotificationRecord | null> {
  if (!(await isNotificationsEnabled()) || !(await isCategoryEnabled(partial.type))) return null;

  const record: NotificationRecord = {
    id: uid(),
    type: partial.type,
    channel: "local",
    severity: partial.severity ?? "INFO",
    actionUrl: partial.actionUrl ?? null,
    dedupeKey: partial.dedupeKey ?? null,
    title: partial.title,
    message: partial.message,
    data: partial.data,
    read: false,
    createdAt: new Date().toISOString(),
    businessId: partial.businessId,
  };

  const count = await db.notifications.count();
  if (count >= 200) {
    const oldest = await db.notifications.orderBy("createdAt").first();
    if (oldest) await db.notifications.delete(oldest.id);
  }
  await db.notifications.add(record);
  return record;
}

function markPending(id: string, state: "read" | "unread" | "dismiss" | undefined) {
  return db.notifications.update(id, (n) => {
    if (!n) return;
    const data = { ...(n.data ?? {}) };
    if (state) data.__pending = state;
    else delete data.__pending;
    n.data = data;
    if (state === "read") n.read = true;
    if (state === "unread") n.read = false;
    if (state === "dismiss") n.deletedAt = new Date().toISOString();
  });
}

export async function markNotificationRead(id: string, pending = true) {
  await markPending(id, pending ? "read" : undefined);
}

export async function markNotificationUnread(id: string) {
  await markPending(id, "unread");
}

export async function markAllNotificationsRead() {
  const rows = await db.notifications.filter((n) => !n.read && !n.deletedAt).toArray();
  for (const n of rows) {
    if (n.channel === "server") {
      await markPending(n.id, "read");
    } else {
      await db.notifications.update(n.id, { read: true });
    }
  }
}

export async function deleteNotification(id: string) {
  const n = await db.notifications.get(id);
  if (n?.channel === "server") {
    await markPending(id, "dismiss");
    return;
  }
  await db.notifications.delete(id);
}

export async function clearNotifications() {
  const rows = await db.notifications.toArray();
  for (const n of rows) await deleteNotification(n.id);
}

function toRecord(n: any): NotificationRecord {
  return {
    id: n.id,
    businessId: n.businessId ?? undefined,
    type: n.type,
    eventType: n.eventType ?? null,
    version: n.version ?? 1,
    severity: n.severity ?? "INFO",
    dedupeKey: n.dedupeKey ?? null,
    actionUrl: n.actionUrl ?? null,
    dismissedAt: n.dismissedAt ?? null,
    channel: "server",
    title: n.title,
    message: n.message,
    data: n.data ?? undefined,
    read: Boolean(n.read),
    createdAt: n.createdAt,
    expiresAt: n.expiresAt ?? undefined,
  };
}

/**
 * Reconcile local notification state with the server. Writes are idempotent:
 * read/unread setters and soft-deletes are safe to replay. Incoming rows are
 * matched by id *and* dedupeKey so a retried domain event cannot double-add.
 */
export async function syncNotificationsWithServer(): Promise<number> {
  try {
    const businessId = typeof localStorage !== "undefined"
      ? localStorage.getItem("aide_business_id") || undefined : undefined;
    const rows = await db.notifications.toArray();
    const pending = (state: string) => rows.filter((n) => n.data?.__pending === state).map((n) => n.id);

    const lastSync = typeof localStorage !== "undefined" ? localStorage.getItem(LAST_SYNC_KEY) : null;
    const since = lastSync || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const res = await fetch("/api/notifications/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        readIds: pending("read"),
        unreadIds: pending("unread"),
        deletedIds: pending("dismiss"),
        since,
        businessId,
      }),
    });
    if (!res.ok) return 0;

    const data = await res.json();
    const incoming: NotificationRecord[] = (data.notifications ?? []).map(toRecord);

    const existing = await db.notifications.toArray();
    const ids = new Set(existing.map((n) => n.id));
    const keys = new Set(existing.map((n) => n.dedupeKey).filter(Boolean));
    let added = 0;
    for (const n of incoming) {
      if (ids.has(n.id) || (n.dedupeKey && keys.has(n.dedupeKey))) continue;
      await db.notifications.add(n);
      ids.add(n.id);
      if (n.dedupeKey) keys.add(n.dedupeKey);
      added++;
    }

    // Clear pending markers only after the server accepted them.
    for (const n of rows) {
      if (!n.data?.__pending) continue;
      const state = n.data.__pending;
      const local = await db.notifications.get(n.id);
      if (!local) continue;
      if (state === "dismiss") {
        await db.notifications.delete(n.id);
      } else {
        const next = { ...(local.data ?? {}) };
        delete next.__pending;
        await db.notifications.update(n.id, { data: next });
      }
    }

    if (data.serverNow && typeof localStorage !== "undefined") {
      localStorage.setItem(LAST_SYNC_KEY, data.serverNow);
    }
    return added;
  } catch {
    // Offline or server error: keep pending markers for the next attempt.
    return 0;
  }
}
