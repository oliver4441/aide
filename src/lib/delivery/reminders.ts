/**
 * AIDE-AR-01: Reminder dispatch service (Phase 2).
 *
 * Runs the reminder engine for a business: for each enabled reminder schedule,
 * find the invoices that are due for a reminder today, respect opt-outs,
 * quiet-hours and the per-period send cap, render the reminder, send it via
 * the provider boundary, and log every attempt in the InvoiceDelivery log.
 *
 * Safety rules:
 *   - Only unpaid / partially-paid invoices are reminded. Reminders stop once
 *     an invoice is paid, cancelled or written off (isReminderEligible).
 *   - Consent is enforced: a customer who opted out of a channel is skipped.
 *   - Idempotent: a re-run of the dispatch returns the existing attempt for the
 *     same invoice + schedule instead of sending a duplicate.
 *   - A send is only recorded SENT when the provider accepts it; otherwise it
 *     is logged FAILED with the reason. Never optimistically delivered.
 *   - The per-period send cap is enforced server-side from the attempt log.
 */
import { prisma } from "@/lib/prisma";
import {
  DeliveryChannel,
  DeliveryStatus,
  shouldSendReminder,
  resolveRecipient,
} from "./deliveryCore.mjs";
import {
  buildReminderIdempotencyKey,
  isReminderEligible,
  renderReminderMessage,
  withinCap,
} from "./remindersCore.mjs";
import { getDeliveryProvider } from "./provider";
import type { DeliveryChannel as DeliveryChannelT } from "./types";

export type DispatchResult = {
  evaluated: number;
  sent: number;
  skipped: number;
  failed: number;
  /** Per-schedule outcome detail for the caller/log. */
  details: Array<{
    invoiceId: string;
    invoiceNumber: string;
    offsetDays: number;
    channel: DeliveryChannelT;
    outcome: "sent" | "skipped" | "failed" | "idempotent_replay";
    reason?: string;
  }>;
};

/** Count reminder sends already logged for the business in the current month. */
async function countRemindersThisMonth(businessId: string, now: Date): number {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return prisma.invoiceDelivery.count({
    where: {
      businessId,
      queuedAt: { gte: start, lt: end },
      idempotencyKey: { startsWith: "remind:" },
    },
  });
}

/**
 * Dispatch reminders for a business. `now` is injectable so the dispatch is
 * deterministic and testable; it defaults to the current time.
 *
 * `cap` is the maximum number of reminder sends allowed for the business in
 * the current period. A value <= 0 means unlimited.
 */
export async function dispatchReminders({
  businessId,
  now = new Date(),
  cap = 0,
  payUrl = null,
}: {
  businessId: string;
  now?: Date;
  cap?: number;
  payUrl?: string | null;
}): Promise<DispatchResult> {
  const result: DispatchResult = {
    evaluated: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  const schedules = await prisma.reminderSchedule.findMany({
    where: { businessId, enabled: true },
  });
  if (schedules.length === 0) return result;

  // Only invoices that may still be reminded: unpaid / partially-paid, with a
  // positive balance due. Paid, cancelled and written-off are excluded.
  const invoices = await prisma.invoice.findMany({
    where: {
      businessId,
      status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] },
    },
    include: { customer: { select: { id: true, name: true, email: true, phone: true, businessId: true } } },
  });
  const eligible = invoices.filter((inv) =>
    isReminderEligible({
      status: inv.status,
      balanceDue: inv.balanceDue.toString(),
    })
  );

  // Opt-outs: one row per customer+channel that has opted out.
  const optOuts = await prisma.customerDeliveryPreference.findMany({
    where: { businessId, optOut: true },
    select: { customerId: true, channel: true },
  });
  const optedOut = new Set(optOuts.map((o) => `${o.customerId}:${o.channel}`));

  // Per-period cap from the attempt log.
  const sentThisMonth = await countRemindersThisMonth(businessId, now);
  const capCheck = withinCap({ sentCount: sentThisMonth, cap });

  for (const schedule of schedules) {
    if (!capCheck.allow && capCheck.reason === "cap_reached") {
      continue;
    }
    const channel = schedule.channel as DeliveryChannelT;

    for (const invoice of eligible) {
      result.evaluated += 1;
      const customer = invoice.customer;

      // Stop when paid/cancelled (already filtered) and respect opt-out.
      const isOptedOut = optedOut.has(`${invoice.customerId}:${channel}`);

      // Quiet-hours + due-day decision (pure, deterministic).
      const decision = shouldSendReminder({
        offsetDays: schedule.offsetDays,
        dueDate: invoice.dueDate,
        now,
        quietStart: schedule.quietStart,
        quietEnd: schedule.quietEnd,
        optOut: isOptedOut,
        paidOrCancelled: !isReminderEligible({
          status: invoice.status,
          balanceDue: invoice.balanceDue.toString(),
        }),
      });

      const base = {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        offsetDays: schedule.offsetDays,
        channel,
      };

      if (!decision.send) {
        result.skipped += 1;
        result.details.push({ ...base, outcome: "skipped", reason: decision.reason });
        continue;
      }

      // Resolve the recipient from the customer record; consent enforced.
      const recipient = resolveRecipient(channel, customer, isOptedOut) || "";
      if (!recipient) {
        result.skipped += 1;
        result.details.push({ ...base, outcome: "skipped", reason: "no_recipient" });
        continue;
      }

      // Idempotency: a replayed key returns the existing attempt.
      const key = buildReminderIdempotencyKey({
        invoiceId: invoice.id,
        offsetDays: schedule.offsetDays,
        channel,
      });
      const existing = await prisma.invoiceDelivery.findUnique({
        where: { idempotencyKey: key },
      });
      if (existing) {
        result.skipped += 1;
        result.details.push({ ...base, outcome: "idempotent_replay" });
        continue;
      }

      // Render the reminder and send via the provider boundary.
      const message = renderReminderMessage(
        {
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
          currency: "KSh",
          etimsReference: invoice.etimsReference,
          notes: invoice.notes,
          lines: [],
        },
        customer,
        { channel, payUrl }
      );
      message.recipient = recipient;

      const provider = getDeliveryProvider(channel === DeliveryChannel.SMS ? "SMS" : "EMAIL");
      const sendResult = provider.isConfigured()
        ? await provider.send(message)
        : {
            accepted: false as const,
            reason: "not_configured" as const,
            error: `No ${channel} delivery provider is configured.`,
          };

      const nowTs = new Date(now);
      const status: DeliveryStatus = sendResult.accepted
        ? DeliveryStatus.SENT
        : DeliveryStatus.FAILED;

      await prisma.invoiceDelivery.create({
        data: {
          businessId,
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          channel,
          recipient,
          subject: message.subject,
          body: message.body,
          status,
          providerMessageId: sendResult.accepted ? sendResult.providerMessageId : null,
          providerEvent: sendResult.accepted ? sendResult.providerEvent ?? "accepted" : null,
          attempt: 1,
          idempotencyKey: key,
          queuedAt: nowTs,
          sentAt: sendResult.accepted ? nowTs : null,
          deliveredAt: null,
          failedAt: sendResult.accepted ? null : nowTs,
          lastError: sendResult.accepted ? null : sendResult.error,
        },
      });

      if (sendResult.accepted) {
        result.sent += 1;
        result.details.push({ ...base, outcome: "sent" });
      } else {
        result.failed += 1;
        result.details.push({ ...base, outcome: "failed", reason: sendResult.reason });
      }
    }
  }

  return result;
}

