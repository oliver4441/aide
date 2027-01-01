import test from "node:test";
import assert from "node:assert/strict";
import { summarizeShifts } from "../../src/lib/payrollCore.mjs";

const SHIFTS = [
  {
    cashierId: "u1", cashierName: "Amina Otieno",
    openedAt: "2027-01-02T08:00:00Z", closedAt: "2027-01-02T16:00:00Z", // 8h
    totalSales: 12000, totalTips: 300, totalRefunds: 0, cashDifference: -50,
  },
  {
    cashierId: "u1", cashierName: "Amina Otieno",
    openedAt: "2027-01-03T08:00:00Z", closedAt: "2027-01-03T12:30:00Z", // 4.5h
    totalSales: 5000, totalTips: 100, totalRefunds: 200, cashDifference: 0,
  },
  {
    cashierId: "u2", cashierName: "Brian Mwangi",
    openedAt: "2027-01-02T09:00:00Z", closedAt: "2027-01-02T17:00:00Z", // 8h
    totalSales: 9000, totalTips: 0, totalRefunds: 0, cashDifference: 25,
  },
  {
    // Still open: counted and flagged, contributes no hours.
    cashierId: "u2", cashierName: "Brian Mwangi",
    openedAt: "2027-01-04T09:00:00Z", closedAt: null,
    totalSales: 1000, totalTips: 0, totalRefunds: 0, cashDifference: 0,
  },
  {
    // Outside the January window used below.
    cashierId: "u1", cashierName: "Amina Otieno",
    openedAt: "2026-12-31T08:00:00Z", closedAt: "2026-12-31T16:00:00Z",
    totalSales: 7777, totalTips: 0, totalRefunds: 0, cashDifference: 0,
  },
];

test("summarizeShifts builds a per-cashier time register from closed shifts", () => {
  const { rows, totals } = summarizeShifts(SHIFTS, {
    from: "2027-01-01T00:00:00Z",
    to: "2027-01-31T23:59:59Z",
  });

  assert.equal(rows.length, 2);
  const amina = rows.find((r) => r.cashierId === "u1");
  assert.equal(amina.shiftCount, 2);
  assert.equal(amina.closedCount, 2);
  assert.equal(amina.openCount, 0);
  assert.equal(amina.hours, 12.5);
  assert.equal(amina.salesHandled, 17000);
  assert.equal(amina.tips, 400);
  assert.equal(amina.refundsHandled, 200);
  assert.equal(amina.cashDifference, -50);

  const brian = rows.find((r) => r.cashierId === "u2");
  assert.equal(brian.hours, 8); // open shift contributes no hours
  assert.equal(brian.openCount, 1);
  assert.equal(brian.closedCount, 1);

  assert.equal(totals.cashierCount, 2);
  assert.equal(totals.shiftCount, 4);
  assert.equal(totals.hours, 20.5);
  assert.equal(totals.salesHandled, 27000);
});

test("rows sort by hours desc, then name", () => {
  const { rows } = summarizeShifts(SHIFTS);
  assert.equal(rows[0].name, "Amina Otieno"); // 20.5h incl. December shift
  assert.equal(rows[0].hours, 20.5);
});

test("empty input yields empty register and zero totals, never NaN", () => {
  const { rows, totals } = summarizeShifts([]);
  assert.deepEqual(rows, []);
  assert.equal(totals.hours, 0);
  assert.equal(totals.salesHandled, 0);
});

test("missing money fields count as zero", () => {
  const { rows } = summarizeShifts([
    { cashierId: "u9", openedAt: "2027-01-05T08:00:00Z", closedAt: "2027-01-05T10:00:00Z" },
  ]);
  assert.equal(rows[0].name, "Cashier");
  assert.equal(rows[0].salesHandled, 0);
  assert.equal(rows[0].hours, 2);
});
