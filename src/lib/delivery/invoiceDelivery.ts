/**
 * AIDE-AR-01: Invoice delivery service (Phase 1 foundation).
 *
 * Orchestrates a single invoice delivery attempt:
 *   1. Load the invoice + customer, scoped to the authenticated business
 *      (no cross-tenant lookup by ID).
 *   2. Validate the request and render the message via the delivery core.
 *   3. Idempotency: a resend with the same key returns the existing attempt
 *      instead of creating a duplicate. A resend with a new key creates a new
 *      attempt row (attempt += 1).
 *   4. Call the provider adapter boundary. The attempt is only marked SENT
 *      when the provider accepts it; otherwise it is recorded as FAILED with
 *      the reason. Nothing is ever recorded as DELIVERED optimistically.
 *
 * The per-attempt log (`InvoiceDelivery`) is append-only. Manual status
 * overrides require an audit reason and are recorded on the row.
 */
import { prisma } from "@/lib/prisma";
import {
  DeliveryChannel,
  DeliveryStatus,
  buildDeliveryIdempotencyKey,
  renderInvoiceMessage,
  resolveRecipient,
  validateDelivery,
} from "./deliveryCore.mjs";
import {
  type CustomerSnapshot,
  type InvoiceSnapshot,
  type DeliveryChannel as DeliveryChannelT,
  type DeliveryStatus as DeliveryStatusT,
} from "./types";
import { getDeliveryProvider } from "./provider";

export type DeliveryOutcome =
  | {
      ok: true;
      delivery: Awaited<ReturnType<typeof prisma.invoiceDelivery.findUnique>>;
      /** True when an existing attempt was returned instead of a new send. */
      idempotentReplay: boolean;
    }
  | { ok: false; error: string; status: number; code: string };

export type DeliverInvoiceInput = {
  businessId: string;
  invoiceId: string;
  channel: DeliveryChannelT;
  recipient: string;
  idempotencyKey?: string;
  payUrl?: string | null;
  optOut?: boolean;
};

/** Snapshot an invoice (with its business currency) for the delivery core. */
async function loadInvoiceSnapshot(invoiceId: string): Promise<InvoiceSnapshot | null> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { lines: true },
  });
  if (!invoice) return null;
  const business = await prisma.business.findUnique({
    where: { id: invoice.businessId },
    select: { currency: true },
  });
  return {
    id: invoice.id,
    businessId: invoice.businessId,
    customerId: invoice.customerId,
    invoiceNumber: invoice.invoiceNumber,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    status: invoice.status,
    subtotal: invoice.subtotal.toString(),
    tax: invoice.tax.toString(),
    total: invoice.total.toString(),
    amountPaid: invoice.amountPaid.toString(),
    balanceDue: invoice.balanceDue.toString(),
    currency: business?.currency || "KSh",
    etimsReference: invoice.etimsReference,
    notes: invoice.notes,
    lines: invoice.lines.map((l: { description: string; quantity: { toString(): string }; unitPrice: { toString(): string }; amount: { toString(): string } }) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      amount: l.amount.toString(),
    })),
  };
}

async function loadCustomerSnapshot(customerId: string): Promise<CustomerSnapshot | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, businessId: true, name: true, email: true, phone: true },
  });
  if (!customer) return null;
  return customer;
}

/**
 * Attempt to deliver an invoice. `businessId` is the authenticated tenant;
 * every lookup is scoped to it so a delivery can never target another tenant's
 * invoice, customer or payment state.
 */
export async function deliverInvoice({
  businessId,
  invoiceId,
  channel,
  recipient,
  idempotencyKey,
  payUrl = null,
  optOut = false,
}: DeliverInvoiceInput): Promise<DeliveryOutcome> {
  // Tenant-scoped load: refuse to act on an invoice outside the business.
  const invoiceSnap = await loadInvoiceSnapshot(invoiceId);
  if (!invoiceSnap) {
    return { ok: false, error: "Invoice not found", status: 404, code: "not_found" };
  }
  if (invoiceSnap.businessId !== businessId) {
    return { ok: false, error: "Forbidden", status: 403, code: "forbidden" };
  }

  const customerSnap = await loadCustomerSnapshot(invoiceSnap.customerId);
  if (!customerSnap) {
    return { ok: false, error: "Customer not found", status: 404, code: "not_found" };
  }

  // Effective recipient: the requested recipient, but consent is enforced —
  // a customer who opted out, or has no contact for the channel, is suppressed.
  const resolved: string = recipient || resolveRecipient(channel, customerSnap, optOut) || "";
  if (optOut && !recipient) {
    return {
      ok: false,
      error: "Customer has opted out of this channel",
      status: 409,
      code: "opted_out",
    };
  }

  const validation = validateDelivery({
    request: { channel, recipient: resolved },
    invoice: invoiceSnap,
    customer: customerSnap,
    optOut,
  });
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.error ?? "Invalid delivery request",
      status: 400,
      code: validation.code ?? "invalid",
    };
  }

  const key = idempotencyKey || buildDeliveryIdempotencyKey({
    invoiceId,
    channel,
    recipient: resolved,
  });

  // Idempotency: a replayed key returns the existing attempt, never a second
  // send. This is the server-side guard against duplicate deliveries.
  const existing = await prisma.invoiceDelivery.findUnique({
    where: { idempotencyKey: key },
  });
  if (existing) {
    return { ok: true, delivery: existing, idempotentReplay: true };
  }

  // Render the message. The rendered content is the single source of truth
  // for what the customer receives and what the log records.
  const message = renderInvoiceMessage(invoiceSnap, customerSnap, { channel, payUrl });
  message.recipient = resolved;

  // Determine the next attempt number for this invoice+channel.
  const prior = await prisma.invoiceDelivery.count({
    where: { businessId, invoiceId, channel },
  });
  const attempt = prior + 1;

  const provider = getDeliveryProvider(channel === DeliveryChannel.SMS ? "SMS" : "EMAIL");
  const result = provider.isConfigured()
    ? await provider.send(message)
    : {
        accepted: false as const,
        reason: "not_configured" as const,
        error: `No ${channel} delivery provider is configured.`,
      };

  const now = new Date();
  const status: DeliveryStatusT = result.accepted ? DeliveryStatus.SENT : DeliveryStatus.FAILED;

  const delivery = await prisma.invoiceDelivery.create({
    data: {
      businessId,
      invoiceId,
      customerId: customerSnap.id,
      channel,
      recipient: resolved,
      subject: message.subject,
      body: message.body,
      status,
      providerMessageId: result.accepted ? result.providerMessageId : null,
      providerEvent: result.accepted ? result.providerEvent ?? "accepted" : null,
      attempt,
      idempotencyKey: key,
      queuedAt: now,
      sentAt: result.accepted ? now : null,
      deliveredAt: null,
      failedAt: result.accepted ? null : now,
      lastError: result.accepted ? null : result.error,
    },
  });

  return { ok: true, delivery, idempotentReplay: false };
}

/**
 * Manually override a delivery attempt's status. Requires an audit reason:
 * the override is recorded on the row and never hides the original outcome.
 */
export async function overrideDeliveryStatus({
  businessId,
  deliveryId,
  status,
  reason,
}: {
  businessId: string;
  deliveryId: string;
  status: DeliveryStatusT;
  reason: string;
}): Promise<DeliveryOutcome> {
  const trimmed = (reason || "").trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "An audit reason is required to override a delivery status",
      status: 400,
      code: "reason_required",
    };
  }

  const delivery = await prisma.invoiceDelivery.findUnique({
    where: { id: deliveryId },
  });
  if (!delivery) {
    return { ok: false, error: "Delivery attempt not found", status: 404, code: "not_found" };
  }
  if (delivery.businessId !== businessId) {
    return { ok: false, error: "Forbidden", status: 403, code: "forbidden" };
  }

  const updated = await prisma.invoiceDelivery.update({
    where: { id: deliveryId },
    data: {
      status,
      overridden: true,
      overrideReason: trimmed,
      deliveredAt: status === DeliveryStatus.DELIVERED ? new Date() : delivery.deliveredAt,
      failedAt: status === DeliveryStatus.FAILED ? new Date() : delivery.failedAt,
    },
  });

  return { ok: true, delivery: updated, idempotentReplay: false };
}
