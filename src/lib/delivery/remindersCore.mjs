/**
 * AIDE-AR-01: Reminder core (Phase 2).
 *
 * Pure, dependency-free logic for the reminder dispatch engine. Kept as a
 * `.mjs` module so the test suite can exercise it without a TypeScript build
 * or a database, mirroring the delivery core pattern.
 *
 * This module owns:
 *   - eligibility: only unpaid or partially-paid invoices are reminded, and
 *     reminders stop once an invoice is paid, cancelled or written off.
 *   - idempotency keys so a re-run of the dispatch never duplicates a reminder
 *     for the same invoice + schedule + attempt window.
 *   - the per-business / per-period send cap decision.
 *   - reminder message rendering (invoice number, balance due, due date, pay
 *     action) that reuses the same totals as the invoice.
 *
 * The actual send and logging live in `reminders.ts`; this module decides
 * what should be sent and renders the message.
 */
import {
  DeliveryChannel,
  canonicalDecimal,
  decimalsEqual,
  formatAmount,
} from "./deliveryCore.mjs";

/** Compact date in YYYY-MM-DD. Inputs may be ISO strings or Dates. */
function isoDate(d) {
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Eligibility
// ---------------------------------------------------------------------------

/** Invoice statuses that may still receive a reminder. */
const REMINDERABLE_STATUSES = new Set(["ISSUED", "PARTIALLY_PAID", "OVERDUE"]);

/**
 * A reminder is eligible only for invoices that still owe money and are not in
 * a terminal state. Paid, cancelled and written-off invoices stop receiving
 * reminders. A zero balance also stops them.
 */
export function isReminderEligible(invoice) {
  if (!REMINDERABLE_STATUSES.has(invoice.status)) return false;
  const balance = canonicalDecimal(invoice.balanceDue);
  if (balance === "NaN") return false;
  // Balance due must be positive (they still owe money).
  return balance !== "0" && !balance.startsWith("-");
}

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

/**
 * Derive a stable idempotency key for a reminder send. The same invoice,
 * schedule (offset + channel) and attempt token always produce the same key,
 * so re-running the dispatch returns the existing attempt instead of sending
 * a duplicate.
 */
export function buildReminderIdempotencyKey({
  invoiceId,
  offsetDays,
  channel,
  attemptToken,
}) {
  const token = (attemptToken || "auto").trim();
  return `remind:${invoiceId}:${offsetDays}:${channel}:${token}`;
}

// ---------------------------------------------------------------------------
// Caps
// ---------------------------------------------------------------------------

/**
 * Decide whether a reminder may be sent given how many have already gone out
 * in the current period and the configured cap. A cap of 0 (or negative) means
 * unlimited. Returns { allow, reason }.
 */
export function withinCap({ sentCount, cap }) {
  if (!Number.isFinite(cap) || cap <= 0) return { allow: true };
  if (sentCount >= cap) return { allow: false, reason: "cap_reached" };
  return { allow: true };
}

// ---------------------------------------------------------------------------
// Reminder message rendering
// ---------------------------------------------------------------------------

/**
 * Render a reminder message. It carries the same invoice totals and eTIMS
 * reference as the issued invoice so the customer sees a consistent amount,
 * plus the balance due, due date and a pay action.
 */
export function renderReminderMessage(invoice, customer, opts = { channel: DeliveryChannel.EMAIL }) {
  const channel = opts.channel;
  const currency = invoice.currency || "KSh";
  const overdue =
    canonicalDecimal(invoice.dueDate && new Date(invoice.dueDate).getTime() < Date.now()
      ? "1"
      : "0") === "1";

  const lines = [
    `Reminder: Invoice ${invoice.invoiceNumber}`,
    `Customer: ${customer.name}`,
    `Due date: ${isoDate(invoice.dueDate)}`,
    overdue ? `Status: Overdue` : `Status: Outstanding`,
    ``,
    `Total: ${formatAmount(invoice.total, currency)}`,
    `Amount paid: ${formatAmount(invoice.amountPaid, currency)}`,
    `Balance due: ${formatAmount(invoice.balanceDue, currency)}`,
    invoice.etimsReference ? `eTIMS reference: ${invoice.etimsReference}` : "",
    opts.payUrl
      ? `\nPay now: ${opts.payUrl}`
      : "\nPlease settle the balance due by the due date.",
  ].filter((l) => l !== undefined);

  const body = lines.join("\n");

  const subject =
    channel === DeliveryChannel.SMS
      ? `Reminder: Invoice ${invoice.invoiceNumber} - ${formatAmount(invoice.balanceDue, currency)} due`
      : `Reminder: Invoice ${invoice.invoiceNumber} balance due`;

  return { channel, recipient: "", subject, body };
}

// Re-export for callers that need the exact-decimal helpers.
export { decimalsEqual };
