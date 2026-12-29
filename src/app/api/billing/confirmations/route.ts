import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseStkResult } from "@/lib/darajaCore.mjs";
import { applyCheckoutResult } from "@/lib/platformMpesa";

export const dynamic = "force-dynamic";

/**
 * POST /api/billing/confirmations
 *
 * Safaricom's STK Push result callback. Public (Safaricom posts here, not a
 * signed-in user), so the ONLY source of tenancy is the stored checkout looked
 * up by CheckoutRequestID — an unrecognised reference is ignored, never trusted.
 *
 * Rules baked in:
 *  - Always answer 200 quickly so Safaricom does not retry-spam; even a failure
 *    to process returns 200 (we log internally).
 *  - Idempotent: applyCheckoutResult no-ops on an already-settled checkout, and
 *    the webhook ledger keys on checkout+outcome.
 *  - The payment is credited only from a confirmed, amount-checked result.
 */
export async function POST(request: NextRequest) {
  const ack = NextResponse.json({ ResultCode: 0, ResultDesc: "Accepted" }, { status: 200 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return ack; // Malformed body: acknowledge, nothing to do.
  }

  try {
    const parsed = parseStkResult(body);
    if (!parsed.checkoutRequestId) return ack;

    // Tenancy comes from the record, not the caller.
    const checkout = await prisma.platformMpesaCheckout.findUnique({
      where: { checkoutRequestId: parsed.checkoutRequestId },
      select: { organizationId: true },
    });
    if (!checkout) return ack;

    await applyCheckoutResult(checkout.organizationId, parsed, "callback");
  } catch (err) {
    // Never surface a 5xx to Safaricom; it would retry and could double-fire.
    console.error("daraja callback processing failed", err);
  }
  return ack;
}
