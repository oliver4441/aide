import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { DeliveryChannel } from "@/lib/delivery/deliveryCore.mjs";

/**
 * AIDE-AR-01: Reminder schedule management (Phase 2).
 *
 * GET  /api/reminders/schedules  List a business's reminder schedules
 * POST /api/reminders/schedules  Create a reminder schedule
 *
 * Requires INVOICE_SEND. Schedules are scoped to the authenticated business;
 * offset + channel is unique per business.
 */

export const dynamic = "force-dynamic";

const VALID_CHANNELS = [DeliveryChannel.EMAIL, DeliveryChannel.SMS];

export async function GET(request: NextRequest) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_DELIVERY_READ)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const schedules = await prisma.reminderSchedule.findMany({
      where: { businessId },
      orderBy: [{ offsetDays: "asc" }, { channel: "asc" }],
    });

    return NextResponse.json({ schedules });
  } catch (err) {
    return toAuthError(err);
  }
}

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

    const body = await request.json();
    const channel = body?.channel;
    if (!VALID_CHANNELS.includes(channel)) {
      return NextResponse.json({ error: "channel must be EMAIL or SMS" }, { status: 400 });
    }

    const offsetDays = Number(body?.offsetDays);
    if (!Number.isInteger(offsetDays)) {
      return NextResponse.json({ error: "offsetDays must be an integer" }, { status: 400 });
    }

    // quietStart/quietEnd are optional HH:MM strings; validate when present.
    const quietStart = body?.quietStart ? String(body.quietStart) : null;
    const quietEnd = body?.quietEnd ? String(body.quietEnd) : null;
    for (const v of [quietStart, quietEnd]) {
      if (v !== null && !/^\d{1,2}:\d{2}$/.test(v)) {
        return NextResponse.json({ error: "quiet hours must be HH:MM" }, { status: 400 });
      }
    }

    const schedule = await prisma.reminderSchedule.create({
      data: {
        businessId,
        offsetDays,
        channel,
        enabled: body?.enabled !== false,
        quietStart,
        quietEnd,
      },
    });

    return NextResponse.json({ schedule }, { status: 201 });
  } catch (err) {
    return toAuthError(err);
  }
}
