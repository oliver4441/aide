import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization } from "@/lib/apiAuth";
import { getCheckoutStatus } from "@/lib/platformMpesa";
import { billingErrorResponse } from "@/lib/billingHttp";

export const dynamic = "force-dynamic";

/**
 * GET /api/billing/payments/[checkoutRequestId]
 *
 * Server-authoritative status for a pending STK Push. If no callback has landed
 * yet this asks Daraja directly (STK Query) rather than guessing, then returns
 * the settled/pending state and a customer-facing message. Only the checkout's
 * own organization can read it.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { checkoutRequestId: string } }
) {
  try {
    const { organizationId } = await resolveOrganization(null, request);
    const checkoutRequestId = decodeURIComponent(params.checkoutRequestId || "").trim();
    if (!checkoutRequestId) {
      return NextResponse.json({ error: "Missing payment reference." }, { status: 400 });
    }
    const result = await getCheckoutStatus(organizationId, checkoutRequestId);
    return NextResponse.json(result);
  } catch (err) {
    return billingErrorResponse(err);
  }
}
