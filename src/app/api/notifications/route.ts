import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import {
  notificationContract,
  normalizeCategory,
  normalizeSeverity,
  resolveDelivery,
  safeActionUrl,
} from "@/lib/notificationContract.mjs";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 100;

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
    channel: "server" as const,
    title: n.title,
    message: n.message,
    data: n.data ?? undefined,
    read: n.read,
    dismissedAt: n.dismissedAt ? n.dismissedAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
    expiresAt: n.expiresAt ? n.expiresAt.toISOString() : undefined,
  };
}

/** List the caller's notifications for their authorized business. */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const { user, businessId, businessIds } = await requireBusiness(params.get("businessId"), request);
    const requested = params.get("businessId");
    if (requested && !businessIds.includes(requested)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const scope = params.get("scope");
    const category = params.get("category");
    const since = params.get("since");
    const rawLimit = Number(params.get("limit") ?? MAX_LIMIT);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), MAX_LIMIT) : MAX_LIMIT;

    const base: any = { userId: user.id, businessId, deletedAt: null, dismissedAt: null };
    if (scope === "unread") base.read = false;
    if (category) base.type = normalizeCategory(category);
    if (since && !Number.isNaN(Date.parse(since))) base.createdAt = { gt: new Date(since) };

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: base,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
      }),
      prisma.notification.count({
        where: { userId: user.id, businessId, deletedAt: null, dismissedAt: null, read: false },
      }),
    ]);

    return NextResponse.json({
      notifications: notifications.map(serialize),
      unreadCount,
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthError(err);
  }
}

/**
 * Enqueue a notification from a domain event.
 *
 * Idempotent: a `dedupeKey` (or `type` + `entityId`) identifies one event per
 * user/business, so provider retries cannot create duplicates. Preferences
 * are enforced, except mandatory critical security/billing notices.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const candidate = body?.event ?? body;
    const { businessId: requestedBusinessId } = body ?? {};
    const { user, businessId, businessIds } = await requireBusiness(requestedBusinessId, request);
    if (requestedBusinessId && !businessIds.includes(requestedBusinessId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = notificationContract.validateEvent({ ...candidate, businessId });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const event: any = parsed.event;

    const prefs = await prisma.notificationPreference.findMany({
      where: { userId: user.id, businessId },
    });
    const preferenceMap: Record<string, { enabled: boolean; minSeverity: string }> = {};
    for (const p of prefs) preferenceMap[p.type] = { enabled: p.enabled, minSeverity: p.minSeverity };

    const delivery = resolveDelivery({
      category: event.category,
      severity: event.severity,
      preferences: preferenceMap,
      eventType: event.type,
    });
    if (!delivery.deliver) {
      return NextResponse.json({ skipped: true, reason: delivery.reason });
    }

    const actionUrl = safeActionUrl(event.actionUrl);
    const common = {
      userId: user.id,
      businessId,
      type: event.category,
      eventType: event.type,
      version: event.version,
      severity: event.severity,
      title: event.title,
      message: event.message,
      actionUrl,
      data: event.payload ?? undefined,
    };

    if (event.dedupeKey) {
      const existing = await prisma.notification.findUnique({
        where: {
          userId_businessId_dedupeKey: {
            userId: user.id,
            businessId,
            dedupeKey: event.dedupeKey,
          },
        },
      });
      if (existing) return NextResponse.json({ notification: serialize(existing), duplicate: true });
    }

    let created;
    try {
      created = await prisma.notification.create({
        data: { ...common, dedupeKey: event.dedupeKey },
      });
    } catch (err: any) {
      // Concurrent producers: the unique index decides the winner.
      if (err?.code === "P2002" && event.dedupeKey) {
        const winner = await prisma.notification.findUnique({
          where: {
            userId_businessId_dedupeKey: {
              userId: user.id,
              businessId,
              dedupeKey: event.dedupeKey,
            },
          },
        });
        if (winner) return NextResponse.json({ notification: serialize(winner), duplicate: true });
      }
      throw err;
    }
    return NextResponse.json({ notification: serialize(created), duplicate: false }, { status: 201 });
  } catch (err) {
    return toAuthError(err);
  }
}
