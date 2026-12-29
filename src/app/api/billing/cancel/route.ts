import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization } from "@/lib/apiAuth";
import { cancelSubscription } from "@/lib/platformMpesa";
import { billingErrorResponse } from "@/lib/billingHttp";

export const dynamic = "force-dynamic";

/**
 * POST /api/billing/cancel
 *
 * Sets `cancelAtPeriodEnd` — the subscription stays ACTIVE until the paid period
 * ends, then is not renewed. This is the status-driven path: there is no
 * background scheduler; the next charge is a fresh on-demand STK Push.
 */
export async function POST(request: NextRequest) {
  try {
    const { organizationId } = await resolveOrganization(null, request);
    const result = await cancelSubscription(organizationId);
    return NextResponse.json(result);
  } catch (err) {
    return billingErrorResponse(err);
  }
}
