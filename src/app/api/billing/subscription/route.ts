import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization } from "@/lib/apiAuth";
import { getBillingSnapshot } from "@/lib/platformMpesa";
import { billingErrorResponse } from "@/lib/billingHttp";

export const dynamic = "force-dynamic";

/**
 * GET /api/billing/subscription
 *
 * The caller's platform subscription state for the billing page: current plan,
 * status, invoices, and any open M-Pesa checkout. Prices come back as numbers;
 * phone numbers are masked.
 */
export async function GET(request: NextRequest) {
  try {
    const { organizationId } = await resolveOrganization(null, request);
    const snapshot = await getBillingSnapshot(organizationId);
    return NextResponse.json(snapshot);
  } catch (err) {
    return billingErrorResponse(err);
  }
}
