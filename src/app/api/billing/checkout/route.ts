import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization } from "@/lib/apiAuth";
import { startCheckout } from "@/lib/platformMpesa";
import { billingErrorResponse } from "@/lib/billingHttp";

export const dynamic = "force-dynamic";

/**
 * POST /api/billing/checkout
 *
 * Starts an M-Pesa STK Push for one of Aide's platform plans. The prompt is
 * pushed to the customer's phone; the response only reports that the request was
 * accepted. Payment is confirmed asynchronously via /api/billing/confirmations
 * (Safaricom's callback) and polled through the status route.
 */
export async function POST(request: NextRequest) {
  try {
    const { organizationId } = await resolveOrganization(null, request);
    let body: { planKey?: string; phone?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const planKey = (body.planKey || "").trim().toLowerCase();
    if (!planKey) {
      return NextResponse.json({ error: "Choose a plan to continue." }, { status: 400 });
    }
    const result = await startCheckout({ organizationId, planKey, phone: body.phone });
    return NextResponse.json(result, { status: result.status === "ACTIVE" ? 200 : 202 });
  } catch (err) {
    return billingErrorResponse(err);
  }
}
