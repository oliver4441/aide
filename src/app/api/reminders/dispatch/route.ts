import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { dispatchReminders } from "@/lib/delivery/reminders";

/**
 * AIDE-AR-01: Reminder dispatch (Phase 2).
 *
 * POST /api/reminders/dispatch — Run the reminder engine for the business.
 *
 * Body: { cap?: number, payUrl?: string | null }
 *
 * Requires INVOICE_SEND. Scoped to the authenticated business. Safe to call
 * repeatedly: the dispatch is idempotent per invoice + schedule, so a re-run
 * returns existing attempts instead of sending duplicates.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_SEND)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const cap = body?.cap !== undefined ? Number(body.cap) : 0;
    if (body?.cap !== undefined && !Number.isFinite(cap)) {
      return NextResponse.json({ error: "cap must be a number" }, { status: 400 });
    }
    const payUrl = body?.payUrl != null ? String(body.payUrl) : null;

    const result = await dispatchReminders({ businessId, cap, payUrl });

    return NextResponse.json(result);
  } catch (err) {
    return toAuthError(err);
  }
}
