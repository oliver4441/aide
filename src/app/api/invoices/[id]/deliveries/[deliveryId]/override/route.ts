import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { overrideDeliveryStatus } from "@/lib/delivery/invoiceDelivery";
import { DeliveryStatus } from "@/lib/delivery/deliveryCore.mjs";
import type { DeliveryStatus as DeliveryStatusT } from "@/lib/delivery/types";

/**
 * AIDE-AR-01: Manual delivery status override.
 *
 * POST /api/invoices/[id]/deliveries/[deliveryId]/override
 *
 * Body: { status: DeliveryStatus, reason: string }
 *
 * Requires INVOICE_SEND. A manual override requires an audit reason: the
 * override is recorded on the row and never hides the original outcome. The
 * delivery must belong to the authenticated business and to the given invoice.
 */

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string; deliveryId: string } }
) {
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
    const status = body?.status as DeliveryStatusT;
    const valid = [
      DeliveryStatus.QUEUED,
      DeliveryStatus.SENT,
      DeliveryStatus.DELIVERED,
      DeliveryStatus.FAILED,
      DeliveryStatus.SUPPRESSED,
    ];
    if (!valid.includes(status)) {
      return NextResponse.json({ error: "Invalid delivery status" }, { status: 400 });
    }

    // The delivery must belong to the given invoice (path) and the business.
    const delivery = await prisma.invoiceDelivery.findUnique({
      where: { id: params.deliveryId },
      select: { id: true, businessId: true, invoiceId: true },
    });
    if (!delivery) {
      return NextResponse.json({ error: "Delivery attempt not found" }, { status: 404 });
    }
    if (delivery.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (delivery.invoiceId !== params.id) {
      return NextResponse.json(
        { error: "Delivery attempt does not belong to this invoice" },
        { status: 409 }
      );
    }

    const outcome = await overrideDeliveryStatus({
      businessId,
      deliveryId: params.deliveryId,
      status,
      reason: body?.reason ? String(body.reason) : "",
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
    }

    return NextResponse.json({ delivery: outcome.delivery });
  } catch (err) {
    return toAuthError(err);
  }
}
