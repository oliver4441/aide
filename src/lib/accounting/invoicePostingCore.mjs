// Cash-basis posting for invoice receipts. Pure logic, no Prisma imports.
//
// Policy (decided 2027-01-02): invoice revenue is recognised when cash is received.
// Issuing an invoice creates no GL entry. Each receipt is split into net revenue
// and VAT in proportion to the invoice, using cumulative rounding so the parts
// across all receipts sum exactly to the invoice tax. No rounding drift.
// The VAT timing treatment for cash-basis receipts needs confirmation by a tax
// adviser before any compliance claim. This module does not make one.

import { toMinor, fromMinor, assertBalanced, postingKeys } from "./postingCore.mjs";

export const ACCOUNTS = Object.freeze({
  REVENUE: "4001",
  VAT_PAYABLE: "2010",
  CUSTOMER_DEPOSITS: "2200",
  CASH: "1000",
  MOBILE_MONEY: "1010",
});

/** Payment method to cash/bank account. Unknown methods are refused, not defaulted. */
export const RECEIPT_ACCOUNT = Object.freeze({
  CASH: ACCOUNTS.CASH,
  MOBILE_MONEY: ACCOUNTS.MOBILE_MONEY,
  CARD: ACCOUNTS.CASH,
  OTHER: ACCOUNTS.CASH,
});

export const invoiceReceiptKey = (paymentId) => postingKeys.invoicePayment(paymentId);

/**
 * Split one receipt into net and VAT parts.
 *
 * The cumulative VAT after a receipt is floor(tax * paidAfter / total). The
 * receipt's VAT is the difference from the previous cumulative figure. When the
 * invoice is fully paid, the cumulative figure equals the tax exactly.
 *
 * @param {object} p
 * @param {string|number} p.total        invoice total (gross)
 * @param {string|number} p.tax          invoice tax included in total
 * @param {string|number} p.priorPaid    amount already received before this receipt
 * @param {string|number} p.receipt      amount of this receipt
 * @returns {{ netMinor: bigint, vatMinor: bigint, receiptMinor: bigint, paidAfterMinor: bigint, balanceAfterMinor: bigint }}
 */
export function splitInvoiceReceipt({ total, tax, priorPaid, receipt }) {
  const totalMinor = toMinor(total, "total");
  const taxMinor = toMinor(tax ?? "0", "tax");
  const priorMinor = toMinor(priorPaid ?? "0", "priorPaid");
  const receiptMinor = toMinor(receipt, "receipt");

  if (totalMinor <= 0n) throw new Error("Invoice total must be positive");
  if (taxMinor < 0n || taxMinor > totalMinor) throw new Error("Invoice tax must be between 0 and the total");
  if (priorMinor < 0n) throw new Error("Prior paid amount cannot be negative");
  if (receiptMinor <= 0n) throw new Error("Receipt must be positive");

  const paidAfterMinor = priorMinor + receiptMinor;
  if (paidAfterMinor > totalMinor) {
    throw new Error(`Receipt exceeds the balance due (${fromMinor(totalMinor - priorMinor)})`);
  }

  const vatBefore = (taxMinor * priorMinor) / totalMinor;
  const vatAfter = (taxMinor * paidAfterMinor) / totalMinor;
  const vatMinor = vatAfter - vatBefore;
  const netMinor = receiptMinor - vatMinor;

  return {
    netMinor,
    vatMinor,
    receiptMinor,
    paidAfterMinor,
    balanceAfterMinor: totalMinor - paidAfterMinor,
  };
}

/**
 * Journal lines for an invoice receipt:
 *   Dr cash/bank (receipt)
 *   Cr sales revenue (net)
 *   Cr VAT payable (VAT part, only when > 0)
 */
export function buildInvoiceReceiptLines({ split, paymentMethod, availableCodes }) {
  const has = (code) => !availableCodes || availableCodes.has(code);
  const cashCode = RECEIPT_ACCOUNT[paymentMethod];
  if (!cashCode) throw new Error(`Unsupported payment method for posting: ${paymentMethod}`);
  if (!has(cashCode)) throw new Error(`Account ${cashCode} is required for this receipt`);
  if (!has(ACCOUNTS.REVENUE)) throw new Error(`Account ${ACCOUNTS.REVENUE} is required for this receipt`);
  if (split.vatMinor > 0n && !has(ACCOUNTS.VAT_PAYABLE)) {
    throw new Error(`Account ${ACCOUNTS.VAT_PAYABLE} is required for VAT on this receipt`);
  }

  const lines = [
    { account: cashCode, side: "debit", amount: fromMinor(split.receiptMinor), description: `Invoice receipt (${paymentMethod})` },
  ];
  if (split.netMinor > 0n) {
    lines.push({ account: ACCOUNTS.REVENUE, side: "credit", amount: fromMinor(split.netMinor), description: "Sales revenue (cash basis)" });
  }
  if (split.vatMinor > 0n) {
    lines.push({ account: ACCOUNTS.VAT_PAYABLE, side: "credit", amount: fromMinor(split.vatMinor), description: "VAT on receipt" });
  }
  assertBalanced(lines);
  return lines;
}

/**
 * Journal lines for a customer receipt not tied to an invoice. Revenue is not
 * recognised; the amount is held as a customer deposit until applied.
 */
export function buildUnappliedReceiptLines({ amount, paymentMethod, availableCodes }) {
  const cashCode = RECEIPT_ACCOUNT[paymentMethod];
  if (!cashCode) throw new Error(`Unsupported payment method for posting: ${paymentMethod}`);
  const has = (code) => !availableCodes || availableCodes.has(code);
  if (!has(cashCode)) throw new Error(`Account ${cashCode} is required for this receipt`);
  if (!has(ACCOUNTS.CUSTOMER_DEPOSITS)) throw new Error(`Account ${ACCOUNTS.CUSTOMER_DEPOSITS} is required for this receipt`);
  const lines = [
    { account: cashCode, side: "debit", amount: fromMinor(toMinor(amount, "amount")), description: `Customer receipt (${paymentMethod})` },
    { account: ACCOUNTS.CUSTOMER_DEPOSITS, side: "credit", amount: fromMinor(toMinor(amount, "amount")), description: "Unapplied customer receipt" },
  ];
  assertBalanced(lines);
  return lines;
}

/**
 * Applying an unapplied customer receipt (deposit) to an invoice. The deposit
 * liability is released and revenue and VAT are recognised, split as for a receipt:
 *   Dr 2200 Customer Deposits (amount)
 *   Cr 4001 Sales Revenue (net)
 *   Cr 2010 VAT Payable (VAT)
 */
export function buildDepositApplicationLines({ split, availableCodes }) {
  const has = (code) => !availableCodes || availableCodes.has(code);
  if (!has(ACCOUNTS.CUSTOMER_DEPOSITS)) throw new Error(`Account ${ACCOUNTS.CUSTOMER_DEPOSITS} is required`);
  if (!has(ACCOUNTS.REVENUE)) throw new Error(`Account ${ACCOUNTS.REVENUE} is required`);
  if (split.vatMinor > 0n && !has(ACCOUNTS.VAT_PAYABLE)) throw new Error(`Account ${ACCOUNTS.VAT_PAYABLE} is required for VAT`);
  const lines = [
    { account: ACCOUNTS.CUSTOMER_DEPOSITS, side: "debit", amount: fromMinor(split.receiptMinor), description: "Customer deposit applied" },
  ];
  if (split.netMinor > 0n) {
    lines.push({ account: ACCOUNTS.REVENUE, side: "credit", amount: fromMinor(split.netMinor), description: "Sales revenue (deposit applied)" });
  }
  if (split.vatMinor > 0n) {
    lines.push({ account: ACCOUNTS.VAT_PAYABLE, side: "credit", amount: fromMinor(split.vatMinor), description: "VAT on deposit applied" });
  }
  assertBalanced(lines);
  return lines;
}
