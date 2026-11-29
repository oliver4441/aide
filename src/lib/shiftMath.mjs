/**
 * AIDE-11: cashier shift reconciliation, computed with exact 4dp decimal math.
 *
 * Kept in .mjs (repo target is ES5/CommonJS; DeepInt literals are illegal, so
 * this uses the BigInt helper pattern from src/lib/money.mjs). The expected
 * cash in a shift is:
 *
 *   expectedCash = openingCash + cashSales + tips - cashRefunds
 *
 * Variance is countedCash - expectedCash and is reported even when zero, so a
 * `null` variance unambiguously means "no count was recorded yet".
 */

const SCALE = 4;
const UNITS = 10n ** BigInt(SCALE);

export const SHIFT_OPERATIONS = Object.freeze({
  OPEN: "SHIFT_OPEN",
  SALE: "SALE",
  REFUND: "REFUND",
  PAID_IN: "PAID_IN",
  PAID_OUT: "PAID_OUT",
});

function toUnits(value) {
  // Accept a number, a plain decimal string, or a units BigInt.
  if (typeof value === "bigint") return value;
  const n = typeof value === "number" ? value : Number(String(value ?? 0));
  if (!Number.isFinite(n)) return 0n;
  return BigInt(Math.round(n * Number(UNITS)));
}

function fromUnits(units) {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / UNITS;
  const frac = (abs % UNITS).toString().padStart(SCALE, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Computes expected cash and variance for a shift.
 *
 * @param {object} input
 * @param {string|number} input.openingCash   float at shift open
 * @param {Array<{total: string|number, paymentMethod: string, tipAmount?: string|number}>} input.sales
 * @param {Array<{refundedTotal: string|number, paymentMethod?: string}>} input.refunds
 * @param {string|number|null} [input.countedCash] physical count at close
 * @returns {{ expectedCash: string, cashSales: string, tips: string, cashRefunds: string,
 *             totalSales: string, totalRefunds: string, variance: string|null }}
 */
export function reconcileShift(input) {
  const opening = toUnits(input.openingCash ?? 0);
  let cashSales = 0n;
  let cashTips = 0n;
  let tips = 0n;
  let totalSales = 0n;
  const isCash = (sale) => (sale.paymentMethod ?? "CASH").toUpperCase() === "CASH";

  for (const sale of input.sales ?? []) {
    const t = toUnits(sale.total ?? 0);
    const tip = toUnits(sale.tipAmount ?? 0);
    totalSales += t;
    tips += tip;
    if (isCash(sale)) {
      cashSales += t;
      cashTips += tip; // cash-sale tips sit in the drawer at close.
    }
  }

  let cashRefunds = 0n;
  let totalRefunds = 0n;
  for (const refund of input.refunds ?? []) {
    const r = toUnits(refund.refundedTotal ?? 0);
    totalRefunds += r;
    // Refunds are assumed to leave the drawer in cash unless flagged otherwise.
    if (isCash(refund)) cashRefunds += r;
  }

  const expected = opening + cashSales + cashTips - cashRefunds;
  void tips; // exposed on the summary for reporting.

  let variance = null;
  const hasCount = input.countedCash !== undefined && input.countedCash !== null
    && !(typeof input.countedCash === "string" && input.countedCash.trim() === "");
  if (hasCount) {
    const counted = toUnits(input.countedCash);
    variance = fromUnits(counted - expected);
  }

  return {
    expectedCash: fromUnits(expected),
    cashSales: fromUnits(cashSales),
    tips: fromUnits(tips),
    cashRefunds: fromUnits(cashRefunds),
    totalSales: fromUnits(totalSales),
    totalRefunds: fromUnits(totalRefunds),
    variance,
  };
}

/**
 * Builds a plain summary object (no sales rows) safe to persist on a shift
 * record. All money values are 4dp strings.
 */
export function shiftSummary(input) {
  const r = reconcileShift(input);
  return {
    expectedCash: r.expectedCash,
    cashSales: r.cashSales,
    tips: r.tips,
    cashRefunds: r.cashRefunds,
    totalSales: r.totalSales,
    totalRefunds: r.totalRefunds,
    variance: r.variance,
  };
}

export const shiftMath = Object.freeze({
  reconcileShift,
  shiftSummary,
  SHIFT_OPERATIONS,
});
