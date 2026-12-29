import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization } from "@/lib/apiAuth";
import { renewSubscription } from "@/lib/platformMpesa";
import { billingErrorResponse } from "@/lib/billingHttp";

export const dynamic = "force-dynamic";

/**
 * POST /api/billing/renew
 *
 * On-demand, status-driven renewal. If the subscription is still paid through
 * this is a no-op; otherwise it opens the next invoice and pushes a fresh STK
 * Prompt. An optional `phone` overrides the last number on file.
 */
export async function POST(request: NextRequest) {
  try {
    const { organizationId } = await resolveOrganization(null, request);
    let body: { phone?: string } = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const result = await renewSubscription({ organizationId, phone: body.phone });
    return NextResponse.json(result, { status: result.status === "ACTIVE" ? 200 : 202 });
  } catch (err) {
    return billingErrorResponse(err);
  }
}
