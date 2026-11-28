import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileShift, shiftSummary, shiftMath } from "../../src/lib/shiftMath.mjs";

test("empty shift: expected is just the opening float, zero variance", () => {
  const r = reconcileShift({ openingCash: "100.0000", sales: [], refunds: [] });
  assert.deepEqual(r, {
    expectedCash: "100.0000",
    cashSales: "0.0000",
    tips: "0.0000",
    cashRefunds: "0.0000",
    totalSales: "0.0000",
    totalRefunds: "0.0000",
    variance: null,
  });
});

test("cash sales and tips count toward expected cash; card sales do not", () => {
  const r = reconcileShift({
    openingCash: "100.0000",
    sales: [
      { total: "50.0000", paymentMethod: "CASH", tipAmount: "5.0000" },
      { total: "75.5000", paymentMethod: "CARD", tipAmount: "0.0000" },
      { total: "20.0000", paymentMethod: "MOBILE_MONEY", tipAmount: "2.0000" },
    ],
    refunds: [],
  });
  assert.equal(r.expectedCash, "155.0000"); // 100 + 50 + 5
  assert.equal(r.cashSales, "50.0000");
  assert.equal(r.totalSales, "145.5000");
  assert.equal(r.tips, "7.0000");
});

test("cash refunds reduce expected cash; variance accounts for the count", () => {
  const r = reconcileShift({
    openingCash: "100.0000",
    sales: [
      { total: "40.0000", paymentMethod: "CASH", tipAmount: "0.0000" },
      { total: "60.0000", paymentMethod: "MOBILE_MONEY", tipAmount: "0.0000" },
    ],
    refunds: [
      { refundedTotal: "15.0000", paymentMethod: "CASH" },
      { refundedTotal: "10.0000", paymentMethod: "CARD" }, // not out of the drawer
    ],
    countedCash: "125.0000",
  });
  assert.equal(r.expectedCash, "125.0000"); // 100 + 40 - 15
  assert.equal(r.cashRefunds, "15.0000");
  assert.equal(r.totalRefunds, "25.0000");
  assert.equal(r.variance, "0.0000");
});

test("card refund does not reduce expected drawer cash", () => {
  const r = reconcileShift({
    openingCash: "100.0000",
    sales: [
      { total: "40.0000", paymentMethod: "CASH" },
      { total: "60.0000", paymentMethod: "CARD" },
    ],
    // A refund of a card sale must not take cash out of the till.
    refunds: [{ refundedTotal: "10.0000", paymentMethod: "CARD" }],
    countedCash: "140.0000",
  });
  assert.equal(r.expectedCash, "140.0000"); // 100 + 40 only
  assert.equal(r.cashRefunds, "0.0000");
  assert.equal(r.totalRefunds, "10.0000");
  assert.equal(r.variance, "0.0000");
});

test("variance is null when no count recorded, exact string otherwise", () => {
  const r = reconcileShift({
    openingCash: "100.0000",
    sales: [{ total: "10.5000", paymentMethod: "CASH", tipAmount: "0.0000" }],
    refunds: [],
    countedCash: "108.0000",
  });
  assert.equal(r.variance, "-2.5000"); // 108 - (100 + 10.5)
  const noCount = reconcileShift({
    openingCash: "100.0000",
    sales: [{ total: "10.5000", paymentMethod: "CASH" }],
    refunds: [],
  });
  assert.equal(noCount.variance, null);
});

test("exact 4dp math avoids float drift (0.1 + 0.2 case)", () => {
  const r = reconcileShift({
    openingCash: "0.0000",
    sales: [
      { total: "0.1000", paymentMethod: "CASH" },
      { total: "0.2000", paymentMethod: "CASH" },
    ],
    refunds: [],
    countedCash: "0.3000",
  });
  assert.equal(r.expectedCash, "0.3000");
  assert.equal(r.variance, "0.0000");
});

test("empty-string countedCash is treated as no count", () => {
  const r = reconcileShift({
    openingCash: "100.0000",
    sales: [],
    refunds: [],
    countedCash: "",
  });
  assert.equal(r.variance, null);
});

test("shiftSummary returns only persistable scalar fields", () => {
  const s = shiftSummary({
    openingCash: "50.0000",
    sales: [{ total: "25.0000", paymentMethod: "CASH", tipAmount: "1.0000" }],
    refunds: [],
    countedCash: "76.0000",
  });
  assert.deepEqual(s, {
    expectedCash: "76.0000",
    cashSales: "25.0000",
    tips: "1.0000",
    cashRefunds: "0.0000",
    totalSales: "25.0000",
    totalRefunds: "0.0000",
    variance: "0.0000",
  });
  assert.equal(shiftMath.SHIFT_OPERATIONS.OPEN, "SHIFT_OPEN");
});
