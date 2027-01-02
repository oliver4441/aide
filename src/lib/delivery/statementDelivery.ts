/**
 * AIDE-AR-01: Statement delivery service (Phase 2).
 *
 * Sends an aged-balance statement to a customer, reusing the existing
 * statement data (`getCustomerStatement`) and the delivery provider boundary.
 * Every attempt is logged in the `StatementDelivery` log with idempotency,
 * consent enforcement and the same send-only-when-accepted rule as invoice
 * deliveries.
 */
import { prisma } from "@/lib/prisma";
import { getCustomerStatement } from "@/lib/accounting/ar";
import {
  DeliveryChannel,
  DeliveryStatus,
  isValidRecipient,
  resolveRecipient,
} from "./deliveryCore.mjs";
import { getDeliveryProvider } from "./provider";
import type { DeliveryChannel as DeliveryChannelT } from "./types";

export type StatementOutcome =
  | {
      ok: true;
      delivery: Awaited<ReturnType<typeof prisma.statementDelivery.findUnique>>;
      idempotentReplay: boolean;
    }
  | { ok: false; error: string; status: number; code: string };

/** Render a statement message from the statement data returned by ar.ts. */
function renderStatementMessage(
  statement: { customerName: string; endingBalance: number; transactions: any[] },
  channel: DeliveryChannelT,
  opts: { recipient: string; payUrl?: string | null }
): { subject: string; body: string } {
  const currency = "KSh";
  const fmt = (n: number) =>
    `${currency} ${Math.abs(n).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const txLines = statement.transactions
    .map((t, i) => `  ${i + 1}. ${t.date.slice(0, 10)}  ${t.description}  ${t.reference}  ${fmt(t.amount)}`)
    .join("\n");

  const body = [
    `Statement for ${statement.customerName}`,
    ``,
    `Transactions:`,
    txLines || `  (no transactions)`,
    ``,
    `Ending balance: ${fmt(statement.endingBalance)}`,
    opts.payUrl ? `\nPay now: ${opts.payUrl}` : "\nPlease settle the outstanding balance.",
  ].join("\n");

  const subject =
    channel === DeliveryChannel.SMS
      ? `Statement: ${fmt(statement.endingBalance)} outstanding`
      : `Statement for ${statement.customerName}`;

  return { subject, body };
}

/**
 * Send a statement to a customer. Scoped to the authenticated business; the
 * customer must belong to it. Consent is enforced and the send is idempotent.
 */
export async function sendStatement({
  businessId,
  customerId,
  channel,
  recipient,
  idempotencyKey,
  payUrl = null,
  from,
  to,
}: {
  businessId: string;
  customerId: string;
  channel: DeliveryChannelT;
  recipient: string;
  idempotencyKey?: string;
  payUrl?: string | null;
  from?: Date;
  to?: Date;
}): Promise<StatementOutcome> {
  // Tenant-scoped customer check.
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, businessId: true, name: true, email: true, phone: true },
  });
  if (!customer) {
    return { ok: false, error: "Customer not found", status: 404, code: "not_found" };
  }
  if (customer.businessId !== businessId) {
    return { ok: false, error: "Forbidden", status: 403, code: "forbidden" };
  }

  // Consent: load opt-out for this customer + channel.
  const pref = await prisma.customerDeliveryPreference.findUnique({
    where: { businessId_customerId_channel: { businessId, customerId, channel } },
    select: { optOut: true },
  });
  const optOut = pref?.optOut ?? false;

  const resolved = recipient ? recipient : resolveRecipient(channel, customer, optOut) || "";
  if (optOut && !recipient) {
    return {
      ok: false,
      error: "Customer has opted out of this channel",
      status: 409,
      code: "opted_out",
    };
  }
  if (!isValidRecipient(channel, resolved)) {
    return { ok: false, error: "Invalid recipient for the selected channel", status: 400, code: "invalid_recipient" };
  }

  // Reuse the existing statement data and authorization.
  let statement;
  try {
    statement = await getCustomerStatement(businessId, customerId, from, to);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message, status: 404, code: "statement_not_found" };
  }

  const key =
    idempotencyKey ||
    `statement:${businessId}:${customerId}:${channel}:${resolved.trim().toLowerCase()}`;

  // Idempotency: a replayed key returns the existing attempt.
  const existing = await prisma.statementDelivery.findUnique({
    where: { idempotencyKey: key },
  });
  if (existing) {
    return { ok: true, delivery: existing, idempotentReplay: true };
  }

  const rendered = renderStatementMessage(statement, channel, { recipient: resolved, payUrl });

  const provider = getDeliveryProvider(channel === DeliveryChannel.SMS ? "SMS" : "EMAIL");
  const result = provider.isConfigured()
    ? await provider.send({ channel, recipient: resolved, subject: rendered.subject, body: rendered.body })
    : {
        accepted: false as const,
        reason: "not_configured" as const,
        error: `No ${channel} delivery provider is configured.`,
      };

  const now = new Date();
  const status: DeliveryStatus = result.accepted ? DeliveryStatus.SENT : DeliveryStatus.FAILED;

  const delivery = await prisma.statementDelivery.create({
    data: {
      businessId,
      customerId,
      channel,
      recipient: resolved,
      subject: rendered.subject,
      body: rendered.body,
      status,
      providerMessageId: result.accepted ? result.providerMessageId : null,
      providerEvent: result.accepted ? result.providerEvent ?? "accepted" : null,
      attempt: 1,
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
