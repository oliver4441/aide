/**
 * Platform M-Pesa checkout orchestration (OMIX subscription billing).
 *
 * Connects the pure Daraja helpers + network client to the existing Platform*
 * billing tables. The rule that governs every path here: a subscription or
 * invoice is only ever credited from a **confirmed, amount-checked** M-Pesa
 * result (callback or query) — never from the synchronous "request accepted"
 * acknowledgement. All state transitions are idempotent because Safaricom can
 * deliver the same callback more than once and our own status polling may
 * re-read a settled result.
 *
 * Tenant isolation: a checkout always belongs to the caller's Organization;
 * routes resolve the org (via apiAuth) and pass its id in. This module never
 * reaches across organizations.
 */
import { prisma } from "./prisma";
import {
  normalizeDarajaPhone,
  toWholeShillings,
  buildEventId,
  buildInvoiceNumber,
  mapResultCode,
  redactStkBody,
  isSettled,
  checkoutExpiresAt,
  maskMsisdn,
  STK_MIN_AMOUNT,
  STK_MAX_AMOUNT,
} from "./darajaCore.mjs";
import { initiateStkPush, queryStkPush, isMpesaEnabled } from "./daraja";
import { getDarajaConfig, DarajaNotConfiguredError } from "./darajaEnv";

export class BillingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "BillingError";
    this.status = status;
  }
}

/** A normalised M-Pesa result (from a callback or a status query). */
type ParsedStk = {
  checkoutRequestId: string | null;
  merchantRequestId?: string | null;
  resultCode?: string | null;
  resultDesc?: string | null;
  receiptNumber?: string | null;
  amount?: number | null;
  phone?: string | null;
  transactionDate?: Date | null;
};

/**
 * Mirrors the `PlatformMpesaCheckoutStatus` enum in prisma/schema.prisma.
 * Kept as a local literal union rather than importing from `@prisma/client` so
 * this module also type-checks before the client has been generated. Prisma
 * accepts the matching literal, and `asCheckoutStatus` below is the single place
 * a computed state enters the column — if the enum gains a member, add it here
 * and TypeScript flags any call site that forgets it.
 */
type MpesaCheckoutStatus = "PENDING" | "PAID" | "FAILED" | "CANCELED" | "EXPIRED";

const MPESA_CHECKOUT_STATUSES: readonly MpesaCheckoutStatus[] = [
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELED",
  "EXPIRED",
];

/** Narrow a computed result state to a real enum member; never write a stray string. */
function asCheckoutStatus(state: string): MpesaCheckoutStatus {
  return (MPESA_CHECKOUT_STATUSES as readonly string[]).includes(state)
    ? (state as MpesaCheckoutStatus)
    : "PENDING";
}

/** Add one billing interval to a date, clamping month-end overflow. */
export function addInterval(from: Date, interval: string): Date {
  const d = new Date(from.getTime());
  if (String(interval).toUpperCase() === "YEARLY") {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d;
  }
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Uniqueness-safe platform invoice number. */
async function nextInvoiceNumber() {
  for (let i = 0; i < 12; i++) {
    const candidate = buildInvoiceNumber(new Date(), 1000 + Math.floor(Math.random() * 9000));
    const clash = await prisma.platformInvoice.findUnique({
      where: { number: candidate },
      select: { id: true },
    });
    if (!clash) return candidate;
  }
  return `AIDE-${Date.now().toString(36).toUpperCase()}`;
}

/** The latest published version of a plan, or null. */
export async function currentPlanVersion(planKey: string): Promise<any> {
  const plan = await prisma.platformPlan.findUnique({ where: { key: planKey } });
  if (!plan) return null;
  const version = await prisma.platformPlanVersion.findFirst({
    where: { planId: plan.id, status: "PUBLISHED" },
    orderBy: { version: "desc" },
  });
  return version ? { ...version, plan } : null;
}

/**
 * Read the caller's billing state: subscription, its plan, the newest invoice
 * and any open checkout. Prices are converted to Number for the browser; the
 * phone is masked. Returns `{ enabled: false }` shape when M-Pesa is off.
 */
export async function getBillingSnapshot(organizationId: string): Promise<any> {
  const subscription = await prisma.platformSubscription.findUnique({
    where: { organizationId },
    include: {
      plan: { select: { key: true, name: true, description: true } },
      planVersion: {
        select: { version: true, displayName: true, price: true, currency: true, interval: true, trialDays: true },
      },
      invoices: { orderBy: { issuedAt: "desc" }, take: 6 },
      mpesaCheckouts: { orderBy: { requestedAt: "desc" }, take: 6 },
    },
  });

  if (!subscription) {
    return { enabled: isMpesaEnabled(), subscription: null };
  }

  const latestCheckout = subscription.mpesaCheckouts[0] || null;
  return {
    enabled: isMpesaEnabled(),
    subscription: {
      id: subscription.id,
      status: subscription.status,
      provider: subscription.provider,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      currentPeriodStart: subIso(subscription.currentPeriodStart),
      currentPeriodEnd: subIso(subscription.currentPeriodEnd),
      trialEnd: subIso(subscription.trialEnd),
      amount: Number(subscription.amount),
      currency: subscription.currency,
      interval: subscription.interval,
      plan: subscription.plan,
      planVersion: { ...subscription.planVersion, price: Number(subscription.planVersion.price) },
      invoices: subscription.invoices.map((inv: any) => ({
        id: inv.id,
        number: inv.number,
        status: inv.status,
        amount: Number(inv.amount),
        amountPaid: Number(inv.amountPaid),
        currency: inv.currency,
        issuedAt: subIso(inv.issuedAt),
        paidAt: subIso(inv.paidAt),
      })),
      checkouts: subscription.mpesaCheckouts.map(serializeCheckout),
      pending: latestCheckout && !isSettled(latestCheckout.status) ? serializeCheckout(latestCheckout) : null,
    },
  };
}

function subIso(value: Date | string | null | undefined): string | null {
  return value ? new Date(value).toISOString() : null;
}

function serializeCheckout(c: any): Record<string, any> {
  return {
    id: c.id,
    checkoutRequestId: c.checkoutRequestId,
    status: c.status,
    purpose: c.purpose,
    amount: Number(c.amount),
    currency: c.currency,
    phone: maskMsisdn(c.phoneNumber),
    receiptNumber: c.receiptNumber || null,
    failureReason: c.failureReason || null,
    requestedAt: subIso(c.requestedAt),
    expiresAt: subIso(c.expiresAt),
    confirmedAt: subIso(c.confirmedAt),
  };
}

/**
 * Create (or reuse) an OPEN invoice for one billing period and start an STK
 * Push. Used for both first charge and on-demand renewal.
 */
async function openInvoice(organizationId: string, subscriptionId: string | null, amount: number, interval: string, purpose: string): Promise<any> {
  // Reuse an existing unpaid invoice for the same purpose rather than stacking.
  const open = await prisma.platformInvoice.findFirst({
    where: { organizationId, subscriptionId, status: "OPEN" },
    orderBy: { issuedAt: "desc" },
  });
  const dueAt = addInterval(new Date(), interval);
  if (open && Number(open.amount) === Number(amount)) {
    await prisma.platformInvoice.update({ where: { id: open.id }, data: { dueAt } });
    return { ...open, dueAt };
  }
  if (open) {
    await prisma.platformInvoice.update({
      where: { id: open.id },
      data: { status: "VOID" },
    });
  }
  return prisma.platformInvoice.create({
    data: {
      organizationId,
      subscriptionId,
      number: await nextInvoiceNumber(),
      status: "OPEN",
      amount,
      currency: "KES",
      dueAt,
    },
  });
}

/**
 * Begin a checkout. `phone` is normalised, the amount validated against Daraja's
 * limits, a PENDING PlatformPayment row and PlatformMpesaCheckout are created,
 * then the prompt is pushed. Returns a client-safe summary. On a free plan
 * (price 0) no prompt is sent and the subscription is activated immediately.
 */
export async function startCheckout({ organizationId, planKey, phone }: { organizationId: string; planKey: string; phone?: string }): Promise<Record<string, any>> {
  if (!isMpesaEnabled()) {
    throw new BillingError("M-Pesa checkout is not available yet.", 503);
  }
  const normalized = normalizeDarajaPhone(phone);
  if (!normalized.ok) throw new BillingError(normalized.error ?? "Enter a valid M-Pesa number.", 400);
  const msisdn = normalized.msisdn as string;

  const version = await currentPlanVersion(planKey);
  if (!version) throw new BillingError("That plan is not available.", 404);

  const amount = Number(version.price);
  const now = new Date();

  // Free plan: activate without touching Daraja.
  if (amount < STK_MIN_AMOUNT) {
    const sub = await ensureSubscription(organizationId, version, now, "FREE");
    return { status: "ACTIVE", free: true, subscriptionId: sub.id, planKey, amount: 0 };
  }

  if (amount > STK_MAX_AMOUNT) {
    throw new BillingError("This plan exceeds the M-Pesa per-transaction limit.", 400);
  }
  const whole = toWholeShillings(amount);

  // Reuse a still-open, unsettled checkout for the same amount instead of
  // re-prompting; only start a fresh one when there is nothing pending.
  const existingPending = await prisma.platformMpesaCheckout.findFirst({
    where: {
      organizationId,
      status: "PENDING",
      amount: whole,
      phoneNumber: msisdn,
      requestedAt: { gte: new Date(now.getTime() - 5 * 60_000) },
    },
  });
  if (existingPending && existingPending.expiresAt && existingPending.expiresAt > now) {
    return {
      status: "PENDING",
      checkoutRequestId: existingPending.checkoutRequestId,
      expiresAt: subIso(existingPending.expiresAt),
      amount: whole,
      phone: msisdn,
    };
  }

  const subscription = await ensureSubscription(organizationId, version, now, "PENDING");

  const invoice = await openInvoice(organizationId, subscription.id, whole, version.interval, "SUBSCRIPTION");

  const push = await initiateStkPush({
    phoneNumber: msisdn,
    amount: whole,
    accountReference: invoice.number.slice(0, 12),
    transactionDesc: version.plan.name,
  });

  if (!push.checkoutRequestId) {
    throw new BillingError(push.responseDescription || "M-Pesa could not start the payment. Try again.", 502);
  }

  // Drop any prior still-PENDING checkout for this invoice so history is clean.
  await prisma.platformMpesaCheckout.updateMany({
    where: { invoiceId: invoice.id, status: "PENDING" },
    data: { status: "EXPIRED", failureReason: "Replaced by a newer payment request." },
  });

  const expiresAt = checkoutExpiresAt(new Date());
  const checkout = await prisma.platformMpesaCheckout.upsert({
    where: { checkoutRequestId: push.checkoutRequestId },
    create: {
      checkoutRequestId: push.checkoutRequestId,
      merchantRequestId: push.merchantRequestId,
      accountReference: invoice.number.slice(0, 12),
      invoiceId: invoice.id,
      subscriptionId: subscription.id,
      organizationId,
      phoneNumber: msisdn,
      amount: whole,
      currency: "KES",
      purpose: "SUBSCRIPTION",
      status: "PENDING",
      requestedAt: now,
      expiresAt,
    },
    update: {
      merchantRequestId: push.merchantRequestId,
      status: "PENDING",
      requestedAt: now,
      expiresAt,
      phoneNumber: msisdn,
    },
  });

  // The PlatformPayment stays PENDING until the callback/query confirms it.
  const paymentId = `mpesa_${push.checkoutRequestId}`.slice(0, 60);
  await prisma.platformPayment.upsert({
    where: { providerPaymentId: paymentId },
    create: {
      invoiceId: invoice.id,
      provider: "mpesa",
      providerPaymentId: paymentId,
      status: "PENDING",
      amount: whole,
      currency: "KES",
    },
    update: { status: "PENDING", attemptedAt: now },
  });

  return {
    status: push.accepted ? "PENDING" : "FAILED",
    accepted: push.accepted,
    checkoutRequestId: checkout.checkoutRequestId,
    expiresAt: subIso(expiresAt),
    amount: whole,
    phone: msisdn,
    customerMessage: push.customerMessage || push.responseDescription,
  };
}

/**
 * On-demand renewal. If the subscription is still paid through, this is a no-op
 * (returns ACTIVE + period end). Otherwise it opens the next invoice and reuses
 * the stored phone number to push a fresh prompt.
 */
export async function renewSubscription({ organizationId, phone }: { organizationId: string; phone?: string }): Promise<Record<string, any>> {
  const subscription = await prisma.platformSubscription.findUnique({
    where: { organizationId },
    include: { plan: { select: { key: true } }, planVersion: true },
  });
  if (!subscription) throw new BillingError("No subscription to renew.", 404);

  const now = new Date();
  if (
    subscription.currentPeriodEnd &&
    new Date(subscription.currentPeriodEnd).getTime() > now.getTime() &&
    subscription.status === "ACTIVE"
  ) {
    return { status: "ACTIVE", renewed: false, currentPeriodEnd: subIso(subscription.currentPeriodEnd) };
  }

  const usePhone = phone || (await lastKnownPhone(organizationId));
  if (!usePhone) throw new BillingError("Provide the M-Pesa number to charge.", 400);
  const normalized = normalizeDarajaPhone(usePhone);
  if (!normalized.ok) throw new BillingError(normalized.error ?? "Enter a valid M-Pesa number.", 400);
  const msisdn = normalized.msisdn as string;

  const version = await currentPlanVersion(subscription.plan.key);
  if (!version) throw new BillingError("The plan is no longer available. Contact support.", 404);

  const whole = toWholeShillings(Number(version.price));
  const invoice = await openInvoice(organizationId, subscription.id, whole, version.interval, "RENEWAL");

  const push = await initiateStkPush({
    phoneNumber: msisdn,
    amount: whole,
    accountReference: invoice.number.slice(0, 12),
    transactionDesc: version.plan.name,
  });
  if (!push.checkoutRequestId) {
    throw new BillingError(push.responseDescription || "M-Pesa could not start the renewal.", 502);
  }

  const expiresAt = checkoutExpiresAt(new Date());
  await prisma.platformMpesaCheckout.create({
    data: {
      checkoutRequestId: push.checkoutRequestId,
      merchantRequestId: push.merchantRequestId,
      accountReference: invoice.number.slice(0, 12),
      invoiceId: invoice.id,
      subscriptionId: subscription.id,
      organizationId,
      phoneNumber: msisdn,
      amount: whole,
      currency: "KES",
      purpose: "RENEWAL",
      status: "PENDING",
      requestedAt: now,
      expiresAt,
    },
  });
  const paymentId = `mpesa_${push.checkoutRequestId}`.slice(0, 60);
  await prisma.platformPayment.upsert({
    where: { providerPaymentId: paymentId },
    create: { invoiceId: invoice.id, provider: "mpesa", providerPaymentId: paymentId, status: "PENDING", amount: whole, currency: "KES" },
    update: { status: "PENDING", attemptedAt: now },
  });

  return {
    status: "PENDING",
    renewed: true,
    checkoutRequestId: push.checkoutRequestId,
    expiresAt: subIso(expiresAt),
    amount: whole,
  };
}

/**
 * Cancel at period end (status-driven, keeps access until `currentPeriodEnd`).
 * A cancel with no active subscription is a 404.
 */
export async function cancelSubscription(organizationId: string): Promise<Record<string, any>> {
  const subscription = await prisma.platformSubscription.findUnique({ where: { organizationId } });
  if (!subscription) throw new BillingError("No subscription to cancel.", 404);
  const updated = await prisma.platformSubscription.update({
    where: { id: subscription.id },
    data: { cancelAtPeriodEnd: true },
  });
  return {
    status: updated.status,
    cancelAtPeriodEnd: updated.cancelAtPeriodEnd,
    currentPeriodEnd: subIso(updated.currentPeriodEnd),
  };
}

async function lastKnownPhone(organizationId: string): Promise<string | null> {
  const last = await prisma.platformMpesaCheckout.findFirst({
    where: { organizationId, status: "PAID" },
    orderBy: { confirmedAt: "desc" },
    select: { phoneNumber: true },
  });
  return last?.phoneNumber || null;
}

/**
 * Create the subscription on first checkout, or update the plan if the org
 * switched plans. A trial plan starts TRIALING; a paid plan is created in a
 * provisional state (TRIALING until the first successful charge flips it to
 * ACTIVE) so entitlements are not granted before payment is confirmed.
 */
async function ensureSubscription(organizationId: string, version: any, now: Date, mode: string): Promise<any> {
  const amount = Number(version.price);
  const existing = await prisma.platformSubscription.findUnique({ where: { organizationId } });
  if (existing) {
    const data: Record<string, any> = {
      planId: version.plan.id,
      planVersionId: version.id,
      amount,
      currency: version.currency || "KES",
      interval: version.interval,
      provider: "mpesa",
    };
    if (mode === "FREE" && existing.status !== "ACTIVE") {
      data.status = "ACTIVE";
      data.currentPeriodStart = now;
      data.currentPeriodEnd = addInterval(now, version.interval);
    }
    return prisma.platformSubscription.update({ where: { id: existing.id }, data });
  }
  return prisma.platformSubscription.create({
    data: {
      organizationId,
      planId: version.plan.id,
      planVersionId: version.id,
      amount,
      currency: version.currency || "KES",
      interval: version.interval,
      provider: "mpesa",
      status: mode === "FREE" ? "ACTIVE" : "TRIALING",
      currentPeriodStart: mode === "FREE" ? now : null,
      currentPeriodEnd: mode === "FREE" ? addInterval(now, version.interval) : null,
    },
  });
}

/**
 * Apply a confirmed M-Pesa result to the ledger. Idempotent: returns the current
 * state unchanged if the checkout is already settled. `source` is "callback" or
 * "query". Amount mismatches never credit — they are recorded and left for a
 * human, because a forged or wrong-amount callback must not grant a plan.
 */
export async function applyCheckoutResult(organizationId: string | null, parsed: ParsedStk, source = "callback"): Promise<Record<string, any>> {
  if (!parsed?.checkoutRequestId) return { handled: false, reason: "no_checkout_id" };

  const checkout = await prisma.platformMpesaCheckout.findUnique({
    where: { checkoutRequestId: parsed.checkoutRequestId },
  });
  if (!checkout) return { handled: false, reason: "unknown_checkout" };
  if (organizationId && checkout.organizationId !== organizationId) {
    return { handled: false, reason: "tenant_mismatch" };
  }
  await recordWebhookEvent(checkout, parsed, source);
  if (isSettled(checkout.status)) return { handled: true, status: checkout.status, idempotent: true };

  const mapped = mapResultCode(parsed.resultCode);

  if (mapped.state === "PAID") {
    const expected = Number(checkout.amount);
    const reported = parsed.amount != null ? Number(parsed.amount) : null;
    if (reported != null && Math.round(reported) !== Math.round(expected)) {
      await prisma.platformMpesaCheckout.update({
        where: { id: checkout.id },
        data: {
          status: "FAILED",
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc || mapped.message,
          failureReason: `Amount mismatch: expected KSh ${expected}, M-Pesa reported ${reported}.`,
          payloadSummary: redactStkBody(parsed),
          confirmedAt: new Date(),
          lastPolledAt: new Date(),
        },
      });
      return { handled: true, status: "FAILED", reason: "amount_mismatch" };
    }

    const now = new Date();
    await prisma.$transaction(async (tx: any) => {
      await tx.platformMpesaCheckout.update({
        where: { id: checkout.id },
        data: {
          status: "PAID",
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc || mapped.message,
          receiptNumber: parsed.receiptNumber || null,
          payloadSummary: redactStkBody(parsed),
          confirmedAt: now,
          lastPolledAt: now,
        },
      });

      if (checkout.invoiceId) {
        await tx.platformInvoice.update({
          where: { id: checkout.invoiceId },
          data: { status: "PAID", paidAt: now, amountPaid: checkout.amount },
        });
        await tx.platformPayment.updateMany({
          where: { invoiceId: checkout.invoiceId, provider: "mpesa" },
          data: { status: "SUCCEEDED" },
        });
      }

      if (checkout.subscriptionId) {
        const sub = await tx.platformSubscription.findUnique({ where: { id: checkout.subscriptionId } });
        if (sub) {
          // Renewals extend from the current period end; first charges start now.
          const start =
            checkout.purpose === "RENEWAL" && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > now
              ? new Date(sub.currentPeriodEnd)
              : now;
          await tx.platformSubscription.update({
            where: { id: sub.id },
            data: {
              status: "ACTIVE",
              provider: "mpesa",
              cancelAtPeriodEnd: false,
              trialStart: sub.trialStart || (sub.status === "TRIALING" ? now : null),
              currentPeriodStart: sub.currentPeriodStart && checkout.purpose === "RENEWAL" ? sub.currentPeriodStart : start,
              currentPeriodEnd: addInterval(start, sub.interval),
            },
          });
        }
      }
    });

    return { handled: true, status: "PAID" };
  }

  // A terminal non-paid outcome: record it and fail the matching payment.
  if (mapped.state !== "PENDING") {
    // A *query* result is authoritative for an outright cancellation, but while
    // the prompt is still open Safaricom returns ambiguous "processing" codes.
    // Never mark a live checkout FAILED/EXPIRED from a query before its TTL —
    // the real callback may still land. Callbacks are always trusted.
    const now = new Date();
    const stillOpen = checkout.expiresAt && new Date(checkout.expiresAt) > now;
    const prematureQueryFail =
      source === "query" && stillOpen && mapped.state !== "CANCELED";
    if (prematureQueryFail) {
      await prisma.platformMpesaCheckout.update({
        where: { id: checkout.id },
        data: { lastPolledAt: now, attempts: { increment: 1 }, resultDesc: parsed.resultDesc || null },
      });
      return { handled: true, status: "PENDING" };
    }
    await prisma.platformMpesaCheckout.update({
      where: { id: checkout.id },
      data: {
        status: asCheckoutStatus(mapped.state),
        resultCode: parsed.resultCode,
        resultDesc: parsed.resultDesc || mapped.message,
        failureReason: mapped.message,
        payloadSummary: redactStkBody(parsed),
        lastPolledAt: new Date(),
      },
    });
    if (checkout.invoiceId) {
      await prisma.platformPayment.updateMany({
        where: { invoiceId: checkout.invoiceId, provider: "mpesa", status: "PENDING" },
        data: { status: "FAILED", failureMessage: mapped.message },
      });
    }
    return { handled: true, status: mapped.state };
  }

  // Still pending — refresh the poll marker only.
  await prisma.platformMpesaCheckout.update({
    where: { id: checkout.id },
    data: { lastPolledAt: new Date(), attempts: { increment: 1 } },
  });
  return { handled: true, status: "PENDING" };
}

async function recordWebhookEvent(checkout: any, parsed: ParsedStk, source: string): Promise<void> {
  const eventId = buildEventId(checkout.checkoutRequestId, parsed.resultCode);
  try {
    await prisma.platformWebhookEvent.upsert({
      where: { providerEventId: eventId },
      create: {
        providerEventId: eventId,
        type: `daraja.stk.${source}`,
        status: isSettled(mapResultCode(parsed.resultCode).state) ? "SUCCEEDED" : "PENDING",
        organizationId: checkout.organizationId,
        subscriptionId: checkout.subscriptionId,
        invoiceId: checkout.invoiceId,
        payloadSummary: redactStkBody(parsed),
        processedAt: new Date(),
      },
      update: { attempts: { increment: 1 } },
    });
  } catch (err) {
    // Never let an audit-write failure abort the money path.
    console.error("daraja webhook event write failed", err);
  }
}

/**
 * Server-authoritative status check used by the browser poller. If the checkout
 * is still PENDING and the callback has not landed, ask Daraja directly — do not
 * guess. Also flips a timed-out prompt to EXPIRED once past its TTL.
 */
export async function getCheckoutStatus(organizationId: string, checkoutRequestId: string): Promise<Record<string, any>> {
  const checkout = await prisma.platformMpesaCheckout.findUnique({ where: { checkoutRequestId } });
  if (!checkout || checkout.organizationId !== organizationId) {
    throw new BillingError("Payment request not found.", 404);
  }

  if (!isSettled(checkout.status)) {
    if (isMpesaEnabled()) {
      try {
        const parsed = await queryStkPush(checkoutRequestId);
        await applyCheckoutResult(organizationId, parsed as ParsedStk, "query");
      } catch (err) {
        if (!(err instanceof DarajaNotConfiguredError)) {
          // A query failure is not a payment failure; keep it pending.
          console.error("stk query failed", err);
        }
      }
    } else if (checkout.expiresAt && new Date(checkout.expiresAt) < new Date()) {
      await prisma.platformMpesaCheckout.update({
        where: { id: checkout.id },
        data: { status: "EXPIRED", failureReason: "The payment request timed out." },
      });
    }
  }

  const fresh = await prisma.platformMpesaCheckout.findUnique({ where: { id: checkout.id } });
  // The row can only vanish if it was deleted under us; treat it as gone.
  if (!fresh) throw new BillingError("Payment request not found.", 404);
  // Past its TTL and still unresolved → the customer never acted. Expire it.
  if (fresh.status === "PENDING" && fresh.expiresAt && new Date(fresh.expiresAt) <= new Date()) {
    await prisma.platformMpesaCheckout.update({
      where: { id: fresh.id },
      data: { status: "EXPIRED", failureReason: "The payment request timed out." },
    });
    fresh.status = "EXPIRED";
    fresh.failureReason = "The payment request timed out.";
  }
  const mapped = mapResultCode(fresh.resultCode);
  return {
    ...serializeCheckout(fresh),
    message: mapped.message,
    settled: isSettled(fresh.status),
  };
}

/** Whether checkout is enabled — for gating the UI without importing env. */
export { isMpesaEnabled, getDarajaConfig };
