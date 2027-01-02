import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { DeliveryChannel } from "@/lib/delivery/deliveryCore.mjs";

/**
 * AIDE-AR-01: Customer delivery preferences (Phase 2).
 *
 * GET  /api/customers/[id]/delivery-preferences  List a customer's channel
 *       opt-out state for the business.
 * PUT  /api/customers/[id]/delivery-preferences  Set opt-out for one or both
 *       channels. Body: { EMAIL?: boolean, SMS?: boolean }
 *
 * Requires INVOICE_SEND. Scoped to the authenticated business. Consent is
 * mandatory: opting a customer out of a channel suppresses reminders,
 * statements and invoice deliveries over it.
 */

export const dynamic = "force-dynamic";

const VALID_CHANNELS = [DeliveryChannel.EMAIL, DeliveryChannel.SMS];

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_DELIVERY_READ)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: params.id },
      select: { id: true, businessId: true },
    });
    if (!customer) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    if (customer.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const preferences = await prisma.customerDeliveryPreference.findMany({
      where: { businessId, customerId: params.id },
    });
    const byChannel: Record<string, boolean> = {};
    for (const p of preferences) byChannel[p.channel] = p.optOut;

    return NextResponse.json({
      customerId: params.id,
      preferences: byChannel,
    });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_SEND)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: params.id },
      select: { id: true, businessId: true },
    });
    if (!customer) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    if (customer.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const channels = (Object.keys(body || {}) as string[]).filter((k) =>
      VALID_CHANNELS.includes(k)
    );
    if (channels.length === 0) {
      return NextResponse.json(
        { error: "Provide optOut as EMAIL and/or SMS" },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(
      channels.map((channel) =>
        prisma.customerDeliveryPreference.upsert({
          where: { businessId_customerId_channel: { businessId, customerId: params.id, channel } },
          update: { optOut: Boolean(body[channel]) },
          create: { businessId, customerId: params.id, channel, optOut: Boolean(body[channel]) },
        })
      )
    );

    return NextResponse.json({ preferences: updated });
  } catch (err) {
    return toAuthError(err);
  }
}
