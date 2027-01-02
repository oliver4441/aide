import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nairobiPeriod } from "../../src/lib/accounting/postingCore.mjs";
import { mergeClosedPeriodPolicy, DEFAULT_CLOSED_PERIOD_POLICY, routeLedgerEvent } from "../../src/lib/accounting/closedPeriodPolicy.mjs";
import { splitInvoiceReceipt, buildDepositApplicationLines, buildInvoiceReceiptLines } from "../../src/lib/accounting/invoicePostingCore.mjs";
import { trialBalance, profitAndLoss, balanceSheet } from "../../src/lib/accounting/ledgerSummary.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const ALL = new Set(["1000", "1010", "1100", "2010", "2200", "4001", "5001"]);

// ---- Period calendar -------------------------------------------------------

test("periods use the Nairobi calendar: 00:30 EAT on the 1st is the new month", () => {
  // 2026-12-31T21:30Z is 2027-01-01 00:30 in Nairobi. UTC says December.
  assert.deepEqual(nairobiPeriod(new Date("2026-12-31T21:30:00Z")), { year: 2027, month: 1 });
  assert.deepEqual(nairobiPeriod(new Date("2026-12-31T20:59:59Z")), { year: 2026, month: 12 });
});

test("the posting engine keys periods on nairobiPeriod, not UTC getters", () => {
  const src = read("src/lib/accounting/post.ts");
  assert.match(src, /nairobiPeriod\(entryDate\)/);
  assert.doesNotMatch(src, /entryDate\.getUTCMonth/);
});

// ---- Policy overrides ------------------------------------------------------

test("no overrides means the documented defaults", () => {
  assert.deepEqual(mergeClosedPeriodPolicy(null), {
    offlineSale: { ...DEFAULT_CLOSED_PERIOD_POLICY.offlineSale },
    backdatedInvoice: { ...DEFAULT_CLOSED_PERIOD_POLICY.backdatedInvoice },
  });
});

test("valid overrides change only the named threshold", () => {
  const p = mergeClosedPeriodPolicy({ offlineSale: { approvalThresholdKes: 10000 } });
  assert.equal(p.offlineSale.approvalThresholdKes, 10000);
  assert.equal(p.offlineSale.maxAutoPostAgeDays, 7);
  assert.equal(p.backdatedInvoice.approvalThresholdKes, 0);
});

test("bad overrides are refused, never silently loosened", () => {
  assert.throws(() => mergeClosedPeriodPolicy({ offlineSale: { approvalThresholdKes: -1 } }), /non-negative/);
  assert.throws(() => mergeClosedPeriodPolicy({ offlineSale: { approvalThresholdKes: "50000" } }), /non-negative/);
  assert.throws(() => mergeClosedPeriodPolicy({ offlineSale: { approvalThresholdKes: NaN } }), /non-negative/);
  assert.throws(() => mergeClosedPeriodPolicy({ offlineSale: { typo: 1 } }), /Unknown field/);
  assert.throws(() => mergeClosedPeriodPolicy([]), /object/);
});

test("a tighter override changes the routing decision for a back-dated receipt", () => {
  const args = {
    kind: "BACKDATED_INVOICE",
    eventDate: new Date("2026-12-28T08:00:00Z"),
    now: new Date("2027-01-02T09:00:00Z"),
    amountKes: 500,
    isPeriodClosed: (m) => m <= "2026-12",
  };
  assert.equal(routeLedgerEvent({ ...args, policy: { backdatedInvoice: { approvalThresholdKes: 1000 } } }).decision, "POST_TO_CURRENT_PERIOD");
  assert.equal(routeLedgerEvent({ ...args, policy: { backdatedInvoice: { approvalThresholdKes: 100 } } }).decision, "REQUIRE_APPROVAL");
});

// ---- Deposit application ---------------------------------------------------

test("applying a KES 40,000 deposit to a KES 100,000 invoice releases 2200 and recognises revenue", () => {
  const split = splitInvoiceReceipt({ total: "100000", tax: "0", priorPaid: "0", receipt: "40000" });
  const lines = buildDepositApplicationLines({ split, availableCodes: ALL });
  assert.deepEqual(lines.map((l) => [l.account, l.side, l.amount]), [
    ["2200", "debit", "40000.0000"],
    ["4001", "credit", "40000.0000"],
  ]);
  const tb = trialBalance(lines);
  assert.equal(tb.balanced, true);
  assert.equal(profitAndLoss(lines).netIncome, "40000.0000");
  // The liability falls by 40,000 and net income rises by 40,000, so the equation holds.
  assert.equal(balanceSheet(lines).balances, true);
});

test("deposit application with VAT splits the VAT and stays balanced", () => {
  // Invoice 116,000 incl. 16,000 VAT. Apply 58,000 of deposit.
  const split = splitInvoiceReceipt({ total: "116000", tax: "16000", priorPaid: "0", receipt: "58000" });
  const lines = buildDepositApplicationLines({ split, availableCodes: ALL });
  const vat = lines.find((l) => l.account === "2010");
  assert.equal(vat.amount, "8000.0000");
  assert.equal(trialBalance(lines).balanced, true);
});

test("deposit application refuses a missing deposit account", () => {
  const split = splitInvoiceReceipt({ total: "100", tax: "0", priorPaid: "0", receipt: "10" });
  assert.throws(() => buildDepositApplicationLines({ split, availableCodes: new Set(["4001"]) }), /2200/);
});

// ---- Static guards: ordering and tenant isolation ---------------------------

test("invoice receipt route: routing and approval are decided before any write", () => {
  const src = read("src/app/api/invoices/[id]/route.ts");
  const routeIdx = src.indexOf("routeLedgerEvent({");
  const gateIdx = src.indexOf("gateRequest(request, body");
  const writeIdx = src.indexOf("prisma.$transaction(async (tx)");
  assert.ok(routeIdx > 0 && gateIdx > routeIdx && writeIdx > gateIdx, "route -> gate -> transaction");
  assert.match(src, /if \(!approval\) \{[\s\S]*?status: 409/, "a missing policy must refuse, never post");
  assert.match(src, /approvalResponse\(approval\)/);
  assert.match(src, /closedMonthsFor\(businessId\)/);
});

test("invoice route: cancelling an invoice with receipts is refused", () => {
  const src = read("src/app/api/invoices/[id]/route.ts");
  assert.match(src, /status === InvoiceStatus\.CANCELLED && new Prisma\.Decimal\(invoice\.amountPaid\)\.gt\(0\)/);
});

test("reversal route: the claim throws, it never returns after the mirror entry is written", () => {
  const src = read("src/app/api/invoices/[id]/payments/[paymentId]/reverse/route.ts");
  const reverseIdx = src.indexOf("reverseEntryInTx(tx, original.id)");
  const claimIdx = src.indexOf("tx.paymentAllocation.updateMany");
  assert.ok(reverseIdx > 0 && claimIdx > reverseIdx);
  const between = src.slice(claimIdx, src.indexOf("const amount = new Prisma.Decimal(payment.amount)"));
  assert.doesNotMatch(between, /return \{/, "no return between the mirror entry and the claim");
  assert.match(between, /throw new AccountingPostingError/);
  assert.match(src, /FOR UPDATE/);
  assert.match(src, /REFUND_CREATE/);
  assert.match(src, /reason is required|A reason is required/);
});

test("reversal route: a receipt that was never posted cannot be reversed", () => {
  const src = read("src/app/api/invoices/[id]/payments/[paymentId]/reverse/route.ts");
  assert.match(src, /has no journal entry to reverse/);
});

test("reversal and deposit routes check tenant ownership before acting", () => {
  const rev = read("src/app/api/invoices/[id]/payments/[paymentId]/reverse/route.ts");
  assert.match(rev, /payment\.businessId !== businessId/);
  assert.match(rev, /invoice\.businessId !== businessId/);
  const dep = read("src/app/api/invoices/[id]/apply-deposit/route.ts");
  assert.match(dep, /receipt\.businessId !== businessId/);
  assert.match(dep, /receipt\.customerId !== invoice\.customerId/);
  assert.match(dep, /invoice\.businessId !== businessId/);
});

test("deposit application: the available-balance check runs before the application row is written", () => {
  const src = read("src/app/api/invoices/[id]/apply-deposit/route.ts");
  const checkIdx = src.indexOf("if (amount.gt(available))");
  const createIdx = src.indexOf("tx.depositApplication.create");
  assert.ok(checkIdx > 0 && createIdx > checkIdx);
  assert.match(src, /FOR UPDATE/);
  assert.match(src, /SELECT "id" FROM "Customer"/);
});

test("deposit application: the customer balance is not changed a second time", () => {
  const src = read("src/app/api/invoices/[id]/apply-deposit/route.ts");
  assert.doesNotMatch(src, /tx\.customer\.update/);
});

test("sync: offline sales are routed on the device's event time before posting", () => {
  const src = read("src/app/api/sync/route.ts");
  const routeIdx = src.indexOf("routeLedgerEvent({");
  const postIdx = src.indexOf("await postSale({", routeIdx);
  assert.ok(routeIdx > 0 && postIdx > routeIdx);
  assert.match(src, /decision === "REQUIRE_APPROVAL"/);
  assert.match(src, /decision === "REJECT"/);
});

test("historic receipts: only open-period items are ever posted automatically", () => {
  const src = read("src/app/api/accounting/receipts/unposted/route.ts");
  assert.match(src, /const applicable = plan\.filter\(\(p\) => p\.applicable\)/);
  assert.match(src, /applicable: route\.decision === "POST_EVENT_DATE"|const applicable = route\.decision === "POST_EVENT_DATE"/);
  assert.match(src, /Permission\.JOURNAL_CREATE/);
  assert.match(src, /Permission\.JOURNAL_READ/);
});

test("migration for this change is additive and documents rollback", () => {
  const sql = read("prisma/migrations/20270102160000_receipts_reversal_deposits_periods/migration.sql");
  assert.match(sql, /Rollback/);
  assert.doesNotMatch(sql, /DROP (TABLE|COLUMN)(?! "DepositApplication"| "eventDate"| "reversedAt"| "closedPeriodPolicy"| "reasonCode"| "reversalJournalEntryId")/i);
});

// ---- Reversal effect on the ledger -----------------------------------------
// reverseEntryInTx posts the mirror of each original line. Model that here so the
// accounting effect of a reversal is checked without a database.
const mirror = (lines) => lines.map((l) => ({ ...l, side: l.side === "debit" ? "credit" : "debit" }));

test("reversing one of two receipts leaves exactly the other receipt in the GL", () => {
  const r1Lines = buildInvoiceReceiptLines({
    split: splitInvoiceReceipt({ total: "100000", tax: "0", priorPaid: "0", receipt: "40000" }),
    paymentMethod: "CASH",
    availableCodes: ALL,
  });
  const r2Lines = buildInvoiceReceiptLines({
    split: splitInvoiceReceipt({ total: "100000", tax: "0", priorPaid: "40000", receipt: "60000" }),
    paymentMethod: "MOBILE_MONEY",
    availableCodes: ALL,
  });
  // Reverse the first receipt only.
  const gl = [...r1Lines, ...mirror(r1Lines), ...r2Lines];
  assert.equal(trialBalance(gl).balanced, true);
  assert.equal(profitAndLoss(gl).netIncome, "60000.0000");
  assert.equal(balanceSheet(gl).balances, true);
  // Cash: +40,000 receipt, -40,000 reversal, +60,000 mobile money.
  const cash = balances2(gl, "1000");
  assert.equal(cash, "0.0000");
  assert.equal(balances2(gl, "1010"), "60000.0000");
});

function balances2(lines, account) {
  let net = 0;
  for (const l of lines) {
    if (l.account !== account) continue;
    net += l.side === "debit" ? Number(l.amount) : -Number(l.amount);
  }
  return net.toFixed(4);
}

test("platform sync payments post their receipt in the same transaction (no unposted receipts)", () => {
  const src = read("src/lib/platformSync.ts");
  const start = src.indexOf("async function applyPayment");
  const end = src.indexOf("async function applyExpense");
  const body = src.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.match(body, /postEntry\(\{/);
  assert.match(body, /invoiceReceiptKey\(allocation\.id\)/);
  assert.match(body, /Cannot pay this invoice/);
  assert.ok(body.indexOf("postEntry({") > body.indexOf("tx.paymentAllocation.create"), "posting follows the allocation write in the same tx");
  assert.doesNotMatch(body, /Number\(invoice\.amountPaid\)/, "no float arithmetic on balances");
});
