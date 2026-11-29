import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

/**
 * Lightweight unread count for polling. Tenant-scoped and read-only, so it is
 * safe to call on every tab focus without pulling full payloads.
 */
export async function GET(request: NextRequest) {
  try {
    const requested = request.nextUrl.searchParams.get("businessId");
    const { user, businessId, businessIds } = await requireBusiness(requested, request);
    if (requested && !businessIds.includes(requested)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const [unreadCount, latest] = await Promise.all([
      prisma.notification.count({
        where: { userId: user.id, businessId, read: false, deletedAt: null, dismissedAt: null },
      }),
      prisma.notification.findFirst({
        where: { userId: user.id, businessId, deletedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { createdAt: true },
      }),
    ]);
    return NextResponse.json({
      unreadCount,
      serverNow: new Date().toISOString(),
      latestAt: latest?.createdAt.toISOString() ?? null,
    });
  } catch (err) {
    return toAuthError(err);
  }
}
