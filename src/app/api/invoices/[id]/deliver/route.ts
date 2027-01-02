import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { DeliverInvoiceInput, deliverInvoice } from "@/lib/delivery/invoiceDelivery";
import { DeliveryChannel } from "@/lib/delivery/deliveryCore.mjs";
import type { DeliveryChannel as DeliveryChannelT } from "@/lib/delivery/types";

/**
 * AIDE-AR-01: Invoice delivery (Phase 1).
 *
 * POST /api/invoices/[id]/deliver — Send (or resend) an invoice to a customer.
 *
 * Body: {
 *   channel: "EMAIL" | "SMS",
 *   recipient?: string,   // defaults to the customer's saved contact
 *   idempotencyKey?: string,
 *   payUrl?: string | null
 * }
 *
 * Requires INVOICE_SEND. The send is scoped to the authenticated business;
 * a delivery can never target another tenant's invoice or customer. A send
 * is only recorded as SENT when the provider accepts it.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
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
    const channel = body?.channel as DeliveryChannelT;
    if (channel !== DeliveryChannel.EMAIL && channel !== DeliveryChannel.SMS) {
      return NextResponse.json(
        { error: "channel must be EMAIL or SMS" },
        { status: 400 }
      );
    }

    const input: DeliverInvoiceInput = {
      businessId,
      invoiceId: params.id,
      channel,
      recipient: body?.recipient ? String(body.recipient) : "",
      idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
      payUrl: body?.payUrl != null ? String(body.payUrl) : null,
    };

    const outcome = await deliverInvoice(input);

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
    }

    return NextResponse.json(
      {
        delivery: outcome.delivery,
        idempotentReplay: outcome.idempotentReplay,
      },
      { status: outcome.idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    return toAuthError(err);
  }
}
