import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { sendStatement } from "@/lib/delivery/statementDelivery";
import { DeliveryChannel } from "@/lib/delivery/deliveryCore.mjs";
import type { DeliveryChannel as DeliveryChannelT } from "@/lib/delivery/types";

/**
 * AIDE-AR-01: Statement delivery (Phase 2).
 *
 * POST /api/customers/[id]/statement — Send an aged-balance statement to a
 * customer, reusing the existing statement data and authorization.
 *
 * Body: {
 *   channel: "EMAIL" | "SMS",
 *   recipient?: string,   // defaults to the customer's saved contact
 *   payUrl?: string | null,
 *   from?: string (ISO date),
 *   to?: string (ISO date),
 *   idempotencyKey?: string
 * }
 *
 * Requires INVOICE_SEND. Scoped to the authenticated business. Consent and
 * idempotency are enforced server-side.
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
      return NextResponse.json({ error: "channel must be EMAIL or SMS" }, { status: 400 });
    }

    const from = body?.from ? new Date(body.from) : undefined;
    const to = body?.to ? new Date(body.to) : undefined;
    if ((body?.from && Number.isNaN(from?.getTime())) || (body?.to && Number.isNaN(to?.getTime()))) {
      return NextResponse.json({ error: "Invalid from/to date" }, { status: 400 });
    }

    const outcome = await sendStatement({
      businessId,
      customerId: params.id,
      channel,
      recipient: body?.recipient ? String(body.recipient) : "",
      idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
      payUrl: body?.payUrl != null ? String(body.payUrl) : null,
      from,
      to,
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
    }

    return NextResponse.json(
      { delivery: outcome.delivery, idempotentReplay: outcome.idempotentReplay },
      { status: outcome.idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    return toAuthError(err);
  }
}
