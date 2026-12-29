/**
 * Shared error → HTTP response mapping for the customer-facing billing routes.
 *
 * Wraps the domain errors thrown by `platformMpesa.ts` / `daraja.ts` and defers
 * to `toAuthError` for authentication failures, so every billing endpoint
 * reports the same shape: `{ error }` with a meaningful status. Never leaks a
 * raw provider payload — only the curated `message` reaches the browser.
 */
import { NextResponse } from "next/server";
import { toAuthError, UnauthorizedError, ForbiddenError } from "./apiAuth";
import { BillingError } from "./platformMpesa";
import { DarajaApiError } from "./daraja";
import { DarajaNotConfiguredError } from "./darajaEnv";

export function billingErrorResponse(err: unknown): NextResponse {
  if (err instanceof BillingError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof DarajaNotConfiguredError) {
    return NextResponse.json({ error: err.message, unavailable: true }, { status: 503 });
  }
  if (err instanceof DarajaApiError) {
    // Daraja rejects transient failures with 5xx-ish status; surface as a soft 502.
    return NextResponse.json({ error: err.message }, { status: err.status >= 400 && err.status < 500 ? err.status : 502 });
  }
  if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
    return toAuthError(err);
  }
  console.error("billing request failed", err);
  return NextResponse.json(
    { error: "We could not process that payment request. Please try again." },
    { status: 500 }
  );
}
