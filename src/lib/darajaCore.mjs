/**
 * Pure Daraja (M-Pesa STK Push) helpers.
 *
 * Dependency-free and network-free on purpose: phone normalisation, the
 * East-Africa-time timestamp, the base64 password, request/callback/query
 * parsing, result-code mapping, expiry and idempotency keys all live here so
 * they are unit-testable without a database or Safaricom credentials. The
 * network client in `daraja.ts` calls into these.
 *
 * Field names mirror the Daraja API, which is PascalCase for requests and
 * returns both synchronous acknowledgements and asynchronous callback bodies.
 */

/** Daraja STK Push limits, in whole Kenyan shillings. */
export const STK_MIN_AMOUNT = 1;
/**
 * A sanity ceiling, not Safaricom's per-transaction limit (which is
 * configurable per paybill and can be far higher). Guards against a fat-finger
 * or a mis-published plan price firing an absurd charge; legitimate plans —
 * including annual enterprise — stay under this.
 */
export const STK_MAX_AMOUNT = 1_000_000;

/** A checkout prompt the customer must act on; treat as unknown after this. */
export const STK_PROMPT_TTL_SECONDS = 110;

/**
 * Normalise a Kenyan MSISDN to the 2547XXXXXXXX / 2541XXXXXXXX form Daraja
 * requires. Accepts 07XX/01XX, 7XX/1XX, +254…, 254… and the 2540… legacy form.
 * Returns `{ ok, msisdn, error }` and never throws.
 */
export function normalizeDarajaPhone(input) {
  if (typeof input !== "string" && typeof input !== "number") {
    return { ok: false, msisdn: null, error: "Enter a phone number." };
  }
  let digits = String(input).replace(/[^\d+]/g, "");
  // Strip a single leading plus only; everything after this is digits.
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return { ok: false, msisdn: null, error: "Enter a valid phone number." };

  // Promote the 9-digit "7XXXXXXXX" / "1XXXXXXXX" local forms.
  if (digits.length === 9 && /^[71]/.test(digits)) digits = `254${digits}`;
  // Local 0X (10 digits starting with 0).
  if (digits.length === 10 && digits.startsWith("0")) digits = `254${digits.slice(1)}`;
  // Legacy 2540XXXXXXXX → 2547XXXXXXXX (rare, kept for tolerance).
  if (digits.length === 12 && digits.startsWith("2540")) digits = `2547${digits.slice(5)}`;

  if (digits.length !== 12) return { ok: false, msisdn: null, error: "Enter a 12-digit M-Pesa number, e.g. 07XX XXX XXX." };
  if (!/^254[71]\d{8}$/.test(digits)) {
    return { ok: false, msisdn: null, error: "This must be a Safaricom M-Pesa number (07… or 01…)." };
  }
  return { ok: true, msisdn: digits, error: null };
}

/**
 * Daraja password = base64(shortcode + passkey + timestamp). The timestamp fed
 * here MUST be the exact same string sent as the top-level `Timestamp` field.
 */
export function buildDarajaPassword(shortcode, passkey, timestamp) {
  const raw = `${shortcode}${passkey}${timestamp}`;
  // Buffer is available in Node; tests import this module under `node --test`.
  return Buffer.from(raw, "utf8").toString("base64");
}

/**
 * Format a Date as Daraja's `YYYYMMDDHHmmss` in **Africa/Nairobi** (EAT).
 * Safaricom checks the password against Kenyan time regardless of where the
 * server runs, so a UTC clock that forgets the +3 offset is rejected.
 */
export function darajaTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  let hour = get("hour");
  if (hour === "24") hour = "00"; // Intl quirk at midnight in some locales.
  return `${get("year")}${get("month")}${get("day")}${hour}${get("minute")}${get("second")}`;
}

/** Coerce an arbitrary price to a positive whole-shilling integer, or throw. */
export function toWholeShillings(amount) {
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n)) throw new Error("Amount must be a number.");
  const rounded = Math.round(n);
  if (rounded < STK_MIN_AMOUNT) throw new Error(`Amount must be at least KSh ${STK_MIN_AMOUNT}.`);
  if (rounded > STK_MAX_AMOUNT) throw new Error(`Amount must be at most KSh ${STK_MAX_AMOUNT}.`);
  return rounded;
}

/**
 * Build the STK Push request body. `opts` supplies the credential bits from
 * `getDarajaConfig()` plus the charge details; a fresh timestamp+password pair
 * is generated together so they can never disagree.
 */
export function buildStkPushPayload(opts) {
  const { shortcode, passkey, callbackUrl, phoneNumber, amount, accountReference, transactionDesc, at } = opts;
  const timestamp = opts.timestamp || darajaTimestamp(at || new Date());
  const ref = String(accountReference || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 12) || "AIDE";
  const desc = String(transactionDesc || "Subscription").slice(0, 13);
  return {
    BusinessShortCode: Number(shortcode),
    Password: buildDarajaPassword(shortcode, passkey, timestamp),
    Timestamp: timestamp,
    TransactionType: opts.transactionType || "CustomerPayBillOnline",
    Amount: toWholeShillings(amount),
    PartyA: phoneNumber,
    PartyB: Number(shortcode),
    PhoneNumber: phoneNumber,
    CallBackURL: callbackUrl,
    AccountReference: ref,
    TransactionDesc: desc,
  };
}

/** Build an STK Query request body against a stored CheckoutRequestID. */
export function buildStkQueryPayload(opts) {
  const { shortcode, passkey, checkoutRequestId, at } = opts;
  const timestamp = opts.timestamp || darajaTimestamp(at || new Date());
  return {
    BusinessShortCode: Number(shortcode),
    Password: buildDarajaPassword(shortcode, passkey, timestamp),
    Timestamp: timestamp,
    CheckoutRequestID: checkoutRequestId,
  };
}

/** True only when the synchronous STK response was accepted (ResponseCode "0"). */
export function isAccepted(body) {
  return String(body?.ResponseCode ?? body?.responseCode ?? "") === "0";
}

/** Read the CheckoutRequestID (+ merchant ref, customer message) from a request. */
export function extractCheckout(body) {
  return {
    checkoutRequestId: body?.CheckoutRequestID || body?.checkoutRequestId || null,
    merchantRequestId: body?.MerchantRequestID || body?.merchantRequestId || null,
    responseCode: body?.ResponseCode != null ? String(body.ResponseCode) : null,
    responseDescription: body?.ResponseDescription || null,
    customerMessage: body?.CustomerMessage || null,
  };
}

/** Read a `{ Name, Value }` metadata array into a plain object. */
function readMetadata(item) {
  const out = {};
  const list = item?.CallbackMetadata?.Item || item?.CallbackMetadata?.item || [];
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || entry.Name == null) continue;
    const value = entry.Value;
    out[entry.Name] =
      value && typeof value === "object" && "Integer" in value
        ? value.Integer
        : value && typeof value === "object" && "Text" in value
          ? value.Text
          : value;
  }
  return out;
}

/**
 * Normalise the asynchronous callback body (`Body.stkCallback`) or a query
 * response (`Body.stkCheckoutQuery`) into one flat shape. Reads defensively so
 * a failure callback with no CallbackMetadata never throws.
 */
export function parseStkResult(body) {
  const root = body && typeof body === "object" ? body : {};
  const inner = root.Body || root.body || root;
  const cb =
    inner?.stkCallback ||
    inner?.stkCheckoutQuery ||
    inner?.StkCallback ||
    inner?.StkCheckoutQuery ||
    inner ||
    {};

  const meta = readMetadata(cb);
  const amountRaw = meta.Amount ?? cb.amount ?? cb.Amount ?? null;
  const transDateRaw = meta.TransactionDate ?? cb.TransactionDate ?? null;

  return {
    checkoutRequestId: cb.CheckoutRequestID || cb.checkoutRequestId || null,
    merchantRequestId: cb.MerchantRequestID || cb.merchantRequestId || null,
    // Query responses use QueryResultCode / "success" markers instead.
    resultCode:
      cb.ResultCode != null
        ? String(cb.ResultCode)
        : cb.QueryResultCode != null
          ? String(cb.QueryResultCode)
          : null,
    resultDesc: cb.ResultDesc || cb.QueryResultDesc || null,
    receiptNumber: meta.MpesaReceiptNumber || cb.MpesaReceiptNumber || null,
    amount: amountRaw != null && amountRaw !== "" ? Number(amountRaw) : null,
    phone: meta.PhoneNumber ? String(meta.PhoneNumber) : null,
    transactionDate: transDateRaw ? parseDarajaCompactDate(transDateRaw) : null,
  };
}

/** Parse Daraja's compact `20260901123045` date (Kenya time) to a Date. */
export function parseDarajaCompactDate(value) {
  const s = String(value).replace(/\D/g, "");
  if (s.length !== 14) return null;
  const year = +s.slice(0, 4);
  const month = +s.slice(4, 6) - 1;
  const day = +s.slice(6, 8);
  const hour = +s.slice(8, 10);
  const minute = +s.slice(10, 12);
  const second = +s.slice(12, 14);
  // Interpret as East Africa Time (UTC+3).
  return new Date(Date.UTC(year, month, day, hour - 3, minute, second));
}

/**
 * Map a Daraja result code to a platform checkout state + a human message.
 * Codes come back as strings; compare loosely. Anything unrecognised that is
 * non-zero is FAILED, and a still-open prompt has no code (null) → PENDING.
 */
export function mapResultCode(resultCode) {
  const code = resultCode == null ? null : String(resultCode);
  if (code === null || code === "" || code === "Pending") {
    return { state: "PENDING", message: "Still waiting for the customer to enter their M-Pesa PIN." };
  }
  if (code === "0") {
    return { state: "PAID", message: "Payment received." };
  }
  const known = RESULT_MESSAGES[code];
  if (code === "1" || code === "9999") {
    return { state: "FAILED", message: known || "The payment could not be completed." };
  }
  if (code === "1032") return { state: "CANCELED", message: known };
  if (code === "1037") return { state: "EXPIRED", message: known };
  return { state: "FAILED", message: known || "M-Pesa rejected the payment. Please try again." };
}

const RESULT_MESSAGES = {
  1: "Could not be completed. Check the M-Pesa balance and try again.",
  1032: "You cancelled the payment request.",
  1037: "The request timed out — no PIN was entered. Try again.",
  2001: "Wrong M-Pesa PIN was entered.",
  1001: "Sorry, you do not qualify for this transaction.",
  1011: "This phone number is cancelled or not active.",
  1015: "This account is not active.",
  4001: "The M-Pesa account is in a bad state. Contact support.",
  4002: "Payment is still being processed; please wait.",
  9999: "Something went wrong while contacting M-Pesa.",
};

/**
 * Is a stored checkout still waiting on the customer, or already settled?
 * `settled` states never move again and short-circuit idempotent handlers.
 */
export function isSettled(status) {
  return status === "PAID" || status === "FAILED" || status === "CANCELED" || status === "EXPIRED";
}

/**
 * A redacted, storage-safe projection of a callback/query body. Keeps only the
 * identifiers and outcome we need for the audit trail; drops the full MSISDN
 * (masked to last 4) and never persists credentials or the raw payload.
 */
export function redactStkBody(parsed) {
  const phone = parsed.phone ? maskMsisdn(parsed.phone) : null;
  return {
    checkoutRequestId: parsed.checkoutRequestId || null,
    merchantRequestId: parsed.merchantRequestId || null,
    resultCode: parsed.resultCode,
    resultDesc: parsed.resultDesc || null,
    receiptNumber: parsed.receiptNumber || null,
    amount: parsed.amount != null ? parsed.amount : null,
    phone,
  };
}

/** Mask an MSISDN to its last four digits for display/audit. */
export function maskMsisdn(phone) {
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `••••${digits.slice(-4)}`;
}

/** Expiry instant for a prompt, from its requested time. */
export function checkoutExpiresAt(requestedAt, seconds = STK_PROMPT_TTL_SECONDS) {
  const base = requestedAt instanceof Date ? requestedAt.getTime() : new Date(requestedAt || Date.now()).getTime();
  return new Date(base + seconds * 1000);
}

/**
 * Idempotency key for the webhook-event ledger. Safaricom may POST the same
 * callback more than once and our own polling may re-read a result, so the
 * event store keys on checkout + outcome to make replay a no-op.
 */
export function buildEventId(checkoutRequestId, resultCode) {
  const code = resultCode == null || resultCode === "" ? "pending" : String(resultCode);
  return `daraja:stk:${checkoutRequestId}:${code}`;
}

/** Deterministic platform invoice number, e.g. `AIDE-20261229-0007`. */
export function buildInvoiceNumber(date, sequence) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
  return `AIDE-${stamp}-${String(sequence).padStart(4, "0")}`;
}
