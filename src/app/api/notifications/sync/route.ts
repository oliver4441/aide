import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

function serialize(n: any) {
  return {
    id: n.id,
    businessId: n.businessId,
    type: n.type,
    eventType: n.eventType ?? null,
    version: n.version,
    severity: n.severity,
    dedupeKey: n.dedupeKey ?? null,
    actionUrl: n.actionUrl ?? null,
    channel: "server",
    title: n.title,
    message: n.message,
    data: n.data ?? undefined,
    read: n.read,
    dismissedAt: n.dismissedAt ? n.dismissedAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

/**
 * Reconcile in-app notification state between the server and a device.
 * Every write is filtered by userId + businessId, so a forged id from another
 * tenant cannot change state and simply matches zero rows.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { readIds, unreadIds, deletedIds, since, businessId: requestedBusinessId } = body;

    const { user, businessId, businessIds } = await requireBusiness(requestedBusinessId, request);
    if (requestedBusinessId && !businessIds.includes(requestedBusinessId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const ids = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 200) : [];

    const read = ids(readIds);
    const unread = ids(unreadIds);
    const dismissed = ids(deletedIds);
    const writable = { userId: user.id, businessId, deletedAt: null };

    if (read.length || unread.length || dismissed.length) {
      await prisma.$transaction([
        ...(read.length ? [prisma.notification.updateMany({
          where: { ...writable, id: { in: read } },
          data: { read: true },
        })] : []),
        ...(unread.length ? [prisma.notification.updateMany({
          where: { ...writable, id: { in: unread } },
          data: { read: false },
        })] : []),
        ...(dismissed.length ? [prisma.notification.updateMany({
          where: { userId: user.id, businessId, id: { in: dismissed } },
          data: { deletedAt: new Date(), dismissedAt: new Date() },
        })] : []),
      ]);
    }

    const where: any = { userId: user.id, businessId, channel: "server", deletedAt: null, dismissedAt: null };
    if (since && !Number.isNaN(Date.parse(since))) where.createdAt = { gt: new Date(since) };

    const [incoming, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
      prisma.notification.count({ where: { ...where, read: false } }),
    ]);

    return NextResponse.json({
      notifications: incoming.map(serialize),
      unreadCount,
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthError(err);
  }
}
