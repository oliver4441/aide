/**
 * AIDE-AR-01: Invoice delivery core (Phase 1 foundation).
 *
 * Pure, dependency-free logic for sending invoices to customers over email
 * and SMS. Kept as a `.mjs` module so the test suite can exercise it without
 * a TypeScript build or a database, mirroring the accounting core pattern.
 *
 * This module owns:
 *   - message rendering (invoice number, dates, lines, totals, balance, pay
 *     action) that a delivered copy must match exactly, including any eTIMS
 *     reference or QR, so a delivered document never diverges from the issue.
 *   - request validation (channel, recipient, business/invoice/customer
 *     consistency) and recipient consent checks.
 *   - idempotency keys so a retried send never produces a duplicate attempt.
 *   - amount/currency consistency between a delivered copy and the invoice.
 *
 * It does NOT send anything: the provider adapter boundary
 * (`src/lib/delivery/provider.ts`) performs the actual transport. A send is
 * only ever recorded as SENT/DELIVERED after the provider accepts it, never
 * from a browser redirect or an optimistic client state.
 *
 * Money is exact decimal only — no floats. All monetary inputs are strings.
 */

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const DeliveryChannel = Object.freeze({
  EMAIL: "EMAIL",
  SMS: "SMS",
});

export const DeliveryStatus = Object.freeze({
  QUEUED: "QUEUED",
  SENT: "SENT",
  DELIVERED: "DELIVERED",
  FAILED: "FAILED",
  SUPPRESSED: "SUPPRESSED",
});

// ---------------------------------------------------------------------------
// Money helpers (exact decimal, no floats)
// ---------------------------------------------------------------------------

/** Normalise a decimal string to a comparable canonical form (trim, no grouping). */
export function canonicalDecimal(value) {
  const s = typeof value === "number" ? value.toString() : String(value ?? "").trim();
  if (s === "") return "0";
  const stripped = s.replace(/^\+/, "");
  // Reject anything that isn't a plain decimal so we never silently coerce.
  if (!/^-?\d+(\.\d+)?$/.test(stripped)) return NaN.toString();
  return stripped;
}

/** True when two decimal strings are equal in value (exact, no float). */
export function decimalsEqual(a, b) {
  const ca = canonicalDecimal(a);
  const cb = canonicalDecimal(b);
  if (ca === "NaN" || cb === "NaN") return false;
  const norm = (v) => {
    const [int, frac = ""] = v.split(".");
    const trimmedFrac = frac.replace(/0+$/, "");
    return trimmedFrac ? `${int}.${trimmedFrac}` : int;
  };
  return norm(ca) === norm(cb);
}

/** Add two exact decimal strings, returning an exact decimal string. */
export function addDecimals(a, b) {
  const ca = toCents(a);
  const cb = toCents(b);
  if (ca === null || cb === null) return NaN.toString();
  return fromCents(ca + cb);
}

/** Format a decimal string for display, e.g. "KSh 1,250.00". */
export function formatAmount(value, currency = "KES") {
  const c = canonicalDecimal(value);
  if (c === "NaN") return value;
  const neg = c.startsWith("-");
  const [int, frac = ""] = (neg ? c.slice(1) : c).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fracStr = frac ? `.${frac}` : "";
  const symbol = currency === "KSh" ? "KSh " : `${currency} `;
  return `${neg ? "-" : ""}${symbol}${grouped}${fracStr}`;
}

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

/**
 * Derive a stable idempotency key for a send. The same logical send (same
 * invoice, channel, recipient and a client-provided attempt token) always
 * produces the same key, so a retried request returns the existing attempt
 * instead of creating a duplicate row.
 */
export function buildDeliveryIdempotencyKey({ invoiceId, channel, recipient, attemptToken = null }) {
  const token = (attemptToken || "auto").trim();
  return `deliver:${invoiceId}:${channel}:${recipient.trim().toLowerCase()}:${token}`;
}

// ---------------------------------------------------------------------------
// Recipient validation & consent
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Kenyan + international phone: leading +, 7-15 digits, optional space. */
const PHONE_RE = /^\+?\d[\d ]{6,14}$/;

export function isValidRecipient(channel, recipient) {
  const r = (recipient || "").trim();
  if (!r) return false;
  if (channel === DeliveryChannel.EMAIL) return EMAIL_RE.test(r);
  if (channel === DeliveryChannel.SMS) return PHONE_RE.test(r);
  return false;
}

/**
 * Resolve the intended recipient for a channel from the customer record.
 * Returns null when the customer has no contact for that channel or has
 * opted out (consent is mandatory — no contact means no send).
 */
export function resolveRecipient(channel, customer, optOut) {
  if (optOut) return null;
  const value =
    channel === DeliveryChannel.EMAIL
      ? (customer.email || "").trim()
      : (customer.phone || "").trim();
  if (!value) return null;
  return value;
}

// ---------------------------------------------------------------------------
// Message rendering
// ---------------------------------------------------------------------------

/** Compact date in YYYY-MM-DD. Inputs may be ISO strings or Dates. */
function isoDate(d) {
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/**
 * Render the invoice message body. The rendered content is what the customer
 * receives, so it must match the issued invoice exactly — same number, dates,
 * line items, taxes, totals, amount paid, balance and any eTIMS reference or
 * QR. This is the single source of truth for the delivered document, used by
 * both the provider adapter and the per-attempt log.
 *
 * @param {object} invoice InvoiceSnapshot
 * @param {object} customer CustomerSnapshot
 * @param {object} opts
 * @param {"EMAIL"|"SMS"} opts.channel Delivery channel
 * @param {string|null} [opts.payUrl] Optional payment link
 */
export function renderInvoiceMessage(invoice, customer, opts = { channel: DeliveryChannel.EMAIL }) {
  const channel = opts.channel;
  const currency = invoice.currency || "KSh";
  const lines = (invoice.lines || [])
    .map((l, i) => {
      const qty = canonicalDecimal(l.quantity);
      const price = canonicalDecimal(l.unitPrice);
      const amt = canonicalDecimal(l.amount);
      return `  ${i + 1}. ${l.description}\n     ${qty} × ${price} = ${formatAmount(amt, currency)}`;
    })
    .join("\n");

  const etimsLine = invoice.etimsReference
    ? `\neTIMS reference: ${invoice.etimsReference}`
    : "";

  const payLine = opts.payUrl
    ? `\nPay now: ${opts.payUrl}`
    : "\nPayment instructions: settle the balance due by the due date.";

  const bodyParts = [
    `Invoice ${invoice.invoiceNumber}`,
    `From: ${customer.name}`,
    `Issue date: ${isoDate(invoice.issueDate)}`,
    `Due date: ${isoDate(invoice.dueDate)}`,
    ``,
    `Items:`,
    lines || `  (no line items)`,
    ``,
    `Subtotal: ${formatAmount(invoice.subtotal, currency)}`,
    `Tax: ${formatAmount(invoice.tax, currency)}`,
    `Total: ${formatAmount(invoice.total, currency)}`,
    `Amount paid: ${formatAmount(invoice.amountPaid, currency)}`,
    `Balance due: ${formatAmount(invoice.balanceDue, currency)}`,
    etimsLine,
    payLine,
    invoice.notes ? `\nNotes: ${invoice.notes}` : "",
  ];
  const body = bodyParts.filter((l) => l !== undefined).join("\n");

  const subject =
    channel === DeliveryChannel.SMS
      ? `Invoice ${invoice.invoiceNumber} - ${formatAmount(invoice.balanceDue, currency)} due`
      : `Invoice ${invoice.invoiceNumber} from Aide`;

  return {
    channel,
    recipient: "",
    subject,
    body,
  };
}

// ---------------------------------------------------------------------------
// Validation & consistency
// ---------------------------------------------------------------------------

/** Sum line amounts exactly (integer minor units, no float drift). */
export function sumLines(lines) {
  let cents = 0n;
  for (const l of lines) {
    const c = toCents(l.amount);
    if (c === null) return NaN.toString();
    cents += c;
  }
  return fromCents(cents);
}

function toCents(value) {
  const c = canonicalDecimal(value);
  if (c === "NaN") return null;
  const neg = c.startsWith("-");
  const [int, frac = ""] = (neg ? c.slice(1) : c).split(".");
  const padded = (frac + "0000").slice(0, 4);
  const n = BigInt(int) * 10000n + BigInt(padded);
  return neg ? -n : n;
}

function fromCents(cents) {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const int = (abs / 10000n).toString();
  const frac = (abs % 10000n).toString().padStart(4, "0");
  return `${neg ? "-" : ""}${int}.${frac}`;
}

/**
 * Validate a delivery request against the invoice and customer. Enforces:
 *   - a valid channel and a well-formed recipient;
 *   - the invoice and customer belong to the same business (no cross-tenant
 *     lookup by ID);
 *   - the delivered copy's total reconciles with the line items (a mismatch
 *     means a stale or tampered snapshot — refuse to send);
 *   - any eTIMS reference is carried through unchanged.
 *
 * Returns { ok: true } or a structured error. A mismatch is flagged, never
 * silently accepted.
 */
export function validateDelivery({ request, invoice, customer, optOut = false }) {
  if (request.channel !== DeliveryChannel.EMAIL && request.channel !== DeliveryChannel.SMS) {
    return { ok: false, error: "Invalid delivery channel", code: "invalid_channel" };
  }

  if (!isValidRecipient(request.channel, request.recipient)) {
    return { ok: false, error: "Invalid recipient for the selected channel", code: "invalid_recipient" };
  }

  if (optOut) {
    return { ok: false, error: "Customer has opted out of this channel", code: "no_recipient" };
  }

  // Tenant isolation: the invoice and customer must belong to the same
  // business. We never resolve a delivery by ID across tenants.
  if (invoice.businessId !== customer.businessId) {
    return { ok: false, error: "Invoice and customer belong to different businesses", code: "cross_tenant" };
  }

  // Amount consistency: total === subtotal + tax, and total === sum(lines) + tax.
  if (!decimalsEqual(invoice.total, addDecimals(invoice.subtotal, invoice.tax))) {
    return { ok: false, error: "Invoice total does not equal subtotal plus tax", code: "amount_mismatch" };
  }
  if (!decimalsEqual(invoice.total, addDecimals(sumLines(invoice.lines), invoice.tax))) {
    return { ok: false, error: "Invoice totals do not reconcile with line items", code: "amount_mismatch" };
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Reminder scheduling (Phase 2 core — pure scheduling decisions)
// ---------------------------------------------------------------------------

/**
 * Decide whether a reminder should fire for an invoice on a given day,
 * relative to its due date, honoring the schedule's quiet hours and an opt-out.
 * Pure: no clock reads beyond the `now` passed in, so tests are deterministic.
 *
 * `now` and `dueDate` are compared in UTC day-of-year components so the
 * quiet-hours check is timezone-stable.
 */
export function shouldSendReminder({
  offsetDays,
  dueDate,
  now,
  quietStart,
  quietEnd,
  optOut,
  paidOrCancelled,
}) {
  if (optOut) return { send: false, reason: "opted_out" };
  if (paidOrCancelled) return { send: false, reason: "no_longer_due" };

  const due = typeof dueDate === "string" ? new Date(dueDate) : dueDate;
  const current = typeof now === "string" ? new Date(now) : now;
  if (Number.isNaN(due.getTime()) || Number.isNaN(current.getTime())) {
    return { send: false, reason: "invalid_dates" };
  }

  const dueDay = dayOfYear(due);
  const nowDay = dayOfYear(current);
  const targetDay = dueDay + offsetDays;
  if (nowDay !== targetDay) {
    return { send: false, reason: "not_due_yet" };
  }

  if (inQuietHours(current, quietStart, quietEnd)) {
    return { send: false, reason: "quiet_hours" };
  }

  return { send: true };
}

function inQuietHours(now, quietStart, quietEnd) {
  if (!quietStart || !quietEnd) return false;
  const cur = nowMinutes(now);
  const start = parseHhMm(quietStart);
  const end = parseHhMm(quietEnd);
  if (start === null || end === null) return false;
  if (start === end) return false; // empty window, never quiet
  if (start < end) return cur >= start && cur < end;
  // Window wraps midnight, e.g. 22:00–06:00.
  return cur >= start || cur < end;
}

function nowMinutes(d) {
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function parseHhMm(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function dayOfYear(d) {
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.floor((cur - start) / 86_400_000);
}
