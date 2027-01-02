/**
 * Pure, dependency-free posting helpers for the accounting engine.
 *
 * Money is handled as integer minor units at 4 decimal places (Decimal(19,4)
 * in the database) using BigInt, so journal balancing never depends on
 * floating-point arithmetic. Values with more than 4 decimal places are
 * rejected rather than silently rounded.
 */

export const MONEY_SCALE = 4;
const SCALE = 10n ** BigInt(MONEY_SCALE);
const PLAIN_DECIMAL_RE = /^-?\d+(\.\d+)?$/;

/** Account codes the standard chart seeds and that sale postings depend on. */
export const CORE_ACCOUNT_CODES = Object.freeze(["1000", "1010", "1100", "2010", "2200", "4001", "5001"]);

/** Payment method → cash/bank account. Falls back to Cash (1000) when the mapped account is absent. */
export const PAYMENT_ACCOUNT_CODE = Object.freeze({
  CASH: "1000",
  MOBILE_MONEY: "1010",
  CARD: "1000",
  OTHER: "1000",
});

/**
 * Convert a money value (string, integer/decimal number, bigint or any object
 * whose String() is a plain decimal, such as Prisma.Decimal) to BigInt minor units.
 */
export function toMinor(value, label = "amount") {
  if (typeof value === "bigint") return value * SCALE;
  if (value === null || value === undefined || value === "") {
    throw new Error(`${label} is required`);
  }
  const text = typeof value === "number" ? String(value) : String(value).trim();
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  if (!PLAIN_DECIMAL_RE.test(text)) {
    throw new Error(`${label} must be a plain decimal value, got "${text}"`);
  }
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const [intPart, fracPart = ""] = unsigned.split(".");
  if (fracPart.length > MONEY_SCALE) {
    throw new Error(`${label} has more than ${MONEY_SCALE} decimal places`);
  }
  const minor = BigInt(intPart) * SCALE + BigInt(fracPart.padEnd(MONEY_SCALE, "0"));
  return negative ? -minor : minor;
}

/** Format BigInt minor units as a fixed 4-dp decimal string. */
export function fromMinor(minor) {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(MONEY_SCALE, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Build the journal lines for a completed sale.
 *
 * - Payment account is debited for the gross total.
 * - VAT (when the VAT payable account exists and tax > 0) is split out of revenue.
 * - Cost of goods sold is debited and inventory credited for the cost.
 *
 * Returns lines with string amounts; `assertBalanced` must hold for the result.
 */
export function buildSalePostingLines({ total, cost = "0", tax = "0", paymentMethod = "CASH", availableCodes }) {
  const totalMinor = toMinor(total, "total");
  const costMinor = toMinor(cost ?? 0, "cost");
  const taxMinor = toMinor(tax ?? 0, "tax");
  const has = (code) => !availableCodes || availableCodes.has(code);

  if (totalMinor < 0n || costMinor < 0n || taxMinor < 0n) {
    throw new Error("Sale amounts cannot be negative");
  }
  if (taxMinor > totalMinor) {
    throw new Error("Sale tax cannot exceed the sale total");
  }

  const lines = [];
  if (totalMinor > 0n) {
    const preferred = PAYMENT_ACCOUNT_CODE[paymentMethod] || "1000";
    const paymentCode = has(preferred) ? preferred : "1000";
    lines.push({ account: paymentCode, side: "debit", amount: fromMinor(totalMinor), description: `Sale payment (${paymentMethod})` });

    const vatApplies = taxMinor > 0n && has("2010");
    const netMinor = vatApplies ? totalMinor - taxMinor : totalMinor;
    if (netMinor > 0n) {
      lines.push({ account: "4001", side: "credit", amount: fromMinor(netMinor), description: "Sales revenue" });
    }
    if (vatApplies) {
      lines.push({ account: "2010", side: "credit", amount: fromMinor(taxMinor), description: "VAT liability" });
    }
  }

  if (costMinor > 0n) {
    lines.push({ account: "5001", side: "debit", amount: fromMinor(costMinor), description: "Cost of goods sold" });
    lines.push({ account: "1100", side: "credit", amount: fromMinor(costMinor), description: "Inventory reduction" });
  }

  return lines;
}

/** Throws unless debits equal credits and every line amount is strictly positive. */
export function assertBalanced(lines) {
  let debit = 0n;
  let credit = 0n;
  for (const line of lines) {
    const minor = toMinor(line.amount, `amount for ${line.account}`);
    if (minor <= 0n) {
      throw new Error(`Posting amount must be positive for account ${line.account}`);
    }
    if (line.side === "debit") debit += minor;
    else if (line.side === "credit") credit += minor;
    else throw new Error(`Invalid posting side "${line.side}" for account ${line.account}`);
  }
  if (debit !== credit) {
    throw new Error(`Unbalanced entry: debits ${fromMinor(debit)} !== credits ${fromMinor(credit)}`);
  }
  return { debit: fromMinor(debit), credit: fromMinor(credit) };
}

/** Stable idempotency keys so a replayed request never posts twice. */
export const postingKeys = Object.freeze({
  sale: (saleId) => `sale:${saleId}`,
  reversal: (entryId) => `reversal:${entryId}`,
  depreciation: (assetId, year, month) =>
    `depreciation:${assetId}:${year}-${String(month).padStart(2, "0")}`,
  invoicePayment: (paymentId) => `invoice_payment:${paymentId}`,
  customerReceipt: (paymentId) => `customer_receipt:${paymentId}`,
  depositApplication: (applicationId) => `deposit_application:${applicationId}`,
});

/**
 * Accounting period (year, month) for a timestamp, on the Nairobi calendar
 * (EAT, UTC+3, no DST). Periods are keyed on this, never on UTC, so a receipt
 * at 01:30 EAT on the 1st belongs to the 1st's month.
 */
export const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
export function nairobiPeriod(date) {
  const local = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1 };
}

/** First instant of the Nairobi calendar month containing `date`. */
export function nairobiMonthStart(date) {
  const { year, month } = nairobiPeriod(date);
  // 00:00 EAT is 21:00 UTC on the previous day (EAT is UTC+3, no DST).
  return new Date(Date.UTC(year, month - 1, 1) - NAIROBI_OFFSET_MS);
}
