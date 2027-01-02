import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  splitInvoiceReceipt,
  buildInvoiceReceiptLines,
  buildUnappliedReceiptLines,
} from "../../src/lib/accounting/invoicePostingCore.mjs";
import { trialBalance, profitAndLoss, balanceSheet } from "../../src/lib/accounting/ledgerSummary.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const ALL = new Set(["1000", "1010", "1100", "2010", "2200", "4001", "5001"]);

// Posting lines for a whole sequence of receipts against one invoice.
function postAll(invoice, receipts, method = "CASH") {
  const lines = [];
  let paid = "0";
  for (const r of receipts) {
    const split = splitInvoiceReceipt({ total: invoice.total, tax: invoice.tax, priorPaid: paid, receipt: r });
    lines.push(...buildInvoiceReceiptLines({ split, paymentMethod: method, availableCodes: ALL }));
    paid = String(Number(paid) + Number(r)); // test-only arithmetic on whole shillings
  }
  return lines;
}

test("end-to-end: KES 100,000 invoice, KES 40,000 part payment (no VAT)", () => {
  const invoice = { total: "100000", tax: "0" };
  // Issuing the invoice posts nothing (cash basis). Only the receipt posts.
  const lines = postAll(invoice, ["40000"]);

  // GL lines
  assert.deepEqual(lines, [
    { account: "1000", side: "debit", amount: "40000.0000", description: "Invoice receipt (CASH)" },
    { account: "4001", side: "credit", amount: "40000.0000", description: "Sales revenue (cash basis)" },
  ]);

  // Trial balance
  const tb = trialBalance(lines);
  assert.equal(tb.balanced, true);
  assert.equal(tb.debitTotal, "40000.0000");
  assert.equal(tb.creditTotal, "40000.0000");

  // P&L: revenue recognised on cash received
  assert.deepEqual(profitAndLoss(lines), { income: "40000.0000", expense: "0.0000", netIncome: "40000.0000" });

  // Balance sheet: cash 40,000 = retained (current-period) earnings 40,000.
  // AR is not posted under cash basis, so the KES 60,000 balance due is
  // reported from the invoice (operational AR), not from the GL.
  const bs = balanceSheet(lines);
  assert.equal(bs.assets, "40000.0000");
  assert.equal(bs.netIncome, "40000.0000");
  assert.equal(bs.balances, true);
});

test("end-to-end: the balance due is settled by the second receipt and the GL still balances", () => {
  const invoice = { total: "100000", tax: "0" };
  const lines = postAll(invoice, ["40000", "60000"]);
  const tb = trialBalance(lines);
  assert.equal(tb.balanced, true);
  assert.equal(profitAndLoss(lines).netIncome, "100000.0000");
  assert.equal(balanceSheet(lines).balances, true);
});

test("VAT is split out of revenue with exact totals across receipts", () => {
  // KES 116,000 gross including 16,000 VAT (subtotal 100,000 at 16%).
  const invoice = { total: "116000", tax: "16000" };
  const lines = postAll(invoice, ["58000", "58000"]);
  const vat = lines.filter((l) => l.account === "2010").reduce((s, l) => s + Number(l.amount), 0);
  const rev = lines.filter((l) => l.account === "4001").reduce((s, l) => s + Number(l.amount), 0);
  assert.equal(vat, 16000, "VAT across all receipts equals invoice tax");
  assert.equal(rev, 100000, "revenue across all receipts equals invoice subtotal");
  assert.equal(trialBalance(lines).balanced, true);
});

test("cumulative rounding never drifts, even with one minor unit of VAT", () => {
  // Total 3 minor units (0.0003), tax 1 minor unit, paid in three steps.
  const invoice = { total: "0.0003", tax: "0.0001" };
  const splits = [];
  let paid = "0";
  for (const r of ["0.0001", "0.0001", "0.0001"]) {
    const s = splitInvoiceReceipt({ total: invoice.total, tax: invoice.tax, priorPaid: paid, receipt: r });
    splits.push(s);
    paid = (Number(paid) + Number(r)).toFixed(4);
  }
  const vatSum = splits.reduce((a, s) => a + s.vatMinor, 0n);
  const netSum = splits.reduce((a, s) => a + s.netMinor, 0n);
  assert.equal(vatSum, 1n);
  assert.equal(netSum, 2n);
});

test("over-payment is refused by the split itself", () => {
  assert.throws(
    () => splitInvoiceReceipt({ total: "100000", tax: "0", priorPaid: "40000", receipt: "60001" }),
    /exceeds the balance due/
  );
});

test("zero, negative, and tax-greater-than-total inputs are refused", () => {
  assert.throws(() => splitInvoiceReceipt({ total: "100", tax: "0", priorPaid: "0", receipt: "0" }), /positive/);
  assert.throws(() => splitInvoiceReceipt({ total: "100", tax: "0", priorPaid: "0", receipt: "-5" }));
  assert.throws(() => splitInvoiceReceipt({ total: "100", tax: "101", priorPaid: "0", receipt: "1" }), /tax/);
});

test("receipt refuses a method with no posting account rather than defaulting", () => {
  const split = splitInvoiceReceipt({ total: "100", tax: "0", priorPaid: "0", receipt: "10" });
  assert.throws(() => buildInvoiceReceiptLines({ split, paymentMethod: "CHEQUE", availableCodes: ALL }), /Unsupported/);
});

test("mobile money receipts post to the mobile money account", () => {
  const split = splitInvoiceReceipt({ total: "100", tax: "0", priorPaid: "0", receipt: "10" });
  const lines = buildInvoiceReceiptLines({ split, paymentMethod: "MOBILE_MONEY", availableCodes: ALL });
  assert.equal(lines[0].account, "1010");
});

test("missing VAT account blocks a VAT receipt instead of dropping the VAT line", () => {
  const split = splitInvoiceReceipt({ total: "116", tax: "16", priorPaid: "0", receipt: "116" });
  assert.throws(
    () => buildInvoiceReceiptLines({ split, paymentMethod: "CASH", availableCodes: new Set(["1000", "4001"]) }),
    /2010/
  );
});

test("unapplied customer receipt credits Customer Deposits, not revenue", () => {
  const lines = buildUnappliedReceiptLines({ amount: "5000", paymentMethod: "CASH", availableCodes: ALL });
  assert.deepEqual(lines.map((l) => [l.account, l.side]), [["1000", "debit"], ["2200", "credit"]]);
  assert.equal(profitAndLoss(lines).income, "0.0000");
  assert.equal(trialBalance(lines).balanced, true);
});

test("static guards: invoice receipts post inside the payment transaction", () => {
  const src = read("src/app/api/invoices/[id]/route.ts");
  const txStart = src.indexOf("Use transaction with fresh invoice read");
  const postIdx = src.indexOf("await postEntry({", txStart);
  const paymentIdx = src.indexOf("tx.paymentAllocation.create", txStart);
  const returnIdx = src.indexOf("return { invoice: updatedInvoice", txStart);
  assert.ok(paymentIdx > 0 && postIdx > paymentIdx && postIdx < returnIdx, "posting must sit between payment create and return");
  assert.match(src.slice(postIdx, returnIdx), /tx,/);
  assert.match(src, /invoiceReceiptKey\(payment\.id\)/);
  assert.match(src, /status: 422/);
  assert.match(src, /Record a payment to mark an invoice paid/);
});

test("static guards: general customer receipts post and use Decimal amounts", () => {
  const src = read("src/app/api/customers/[id]/pay/route.ts");
  assert.match(src, /buildUnappliedReceiptLines/);
  assert.match(src, /postingKeys\.customerReceipt\(payment\.id\)/);
  assert.doesNotMatch(src, /Number\(body\?\.amount\)/);
  assert.match(src, /new Prisma\.Decimal/);
});
