import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { DeliveryChannel } from "@/lib/delivery/deliveryCore.mjs";

/**
 * AIDE-AR-01: Reminder schedule management (Phase 2).
 *
 * PATCH /api/reminders/schedules/[id]  Update a reminder schedule
 * DELETE /api/reminders/schedules/[id] Delete a reminder schedule
 *
 * Requires INVOICE_SEND. Scoped to the authenticated business.
 */

export const dynamic = "force-dynamic";

const VALID_CHANNELS = [DeliveryChannel.EMAIL, DeliveryChannel.SMS];

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_SEND)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const existing = await prisma.reminderSchedule.findUnique({
      where: { id: params.id },
      select: { id: true, businessId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
    }
    if (existing.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const data: any = {};

    if (body?.channel !== undefined) {
      if (!VALID_CHANNELS.includes(body.channel)) {
        return NextResponse.json({ error: "channel must be EMAIL or SMS" }, { status: 400 });
      }
      data.channel = body.channel;
    }
    if (body?.offsetDays !== undefined) {
      const offsetDays = Number(body.offsetDays);
      if (!Number.isInteger(offsetDays)) {
        return NextResponse.json({ error: "offsetDays must be an integer" }, { status: 400 });
      }
      data.offsetDays = offsetDays;
    }
    if (body?.enabled !== undefined) {
      data.enabled = Boolean(body.enabled);
    }
    if (body?.quietStart !== undefined) {
      const v = body.quietStart ? String(body.quietStart) : null;
      if (v !== null && !/^\d{1,2}:\d{2}$/.test(v)) {
        return NextResponse.json({ error: "quiet hours must be HH:MM" }, { status: 400 });
      }
      data.quietStart = v;
    }
    if (body?.quietEnd !== undefined) {
      const v = body.quietEnd ? String(body.quietEnd) : null;
      if (v !== null && !/^\d{1,2}:\d{2}$/.test(v)) {
        return NextResponse.json({ error: "quiet hours must be HH:MM" }, { status: 400 });
      }
      data.quietEnd = v;
    }

    const schedule = await prisma.reminderSchedule.update({
      where: { id: params.id },
      data,
    });

    return NextResponse.json({ schedule });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_SEND)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const existing = await prisma.reminderSchedule.findUnique({
      where: { id: params.id },
      select: { id: true, businessId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
    }
    if (existing.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await prisma.reminderSchedule.delete({ where: { id: params.id } });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthError(err);
  }
}
