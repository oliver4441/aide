import { test } from "node:test";
import assert from "node:assert/strict";
import {
  toMinor,
  fromMinor,
  buildSalePostingLines,
  assertBalanced,
  postingKeys,
  CORE_ACCOUNT_CODES,
} from "../../src/lib/accounting/postingCore.mjs";

const ALL = new Set(CORE_ACCOUNT_CODES);

test("decimal money is exact: 0.1 + 0.2 equals 0.3 in minor units", () => {
  assert.equal(toMinor("0.1") + toMinor("0.2"), toMinor("0.3"));
  assert.equal(fromMinor(toMinor("-12.5")), "-12.5000");
  assert.equal(fromMinor(toMinor("1234567.8901")), "1234567.8901");
});

test("money rejects floats with exponents, junk and over-precision instead of rounding", () => {
  assert.throws(() => toMinor("1e-7"), /plain decimal/);
  assert.throws(() => toMinor("12.34567"), /more than 4 decimal places/);
  assert.throws(() => toMinor("abc"), /plain decimal/);
  assert.throws(() => toMinor(Number.NaN), /finite|plain/);
  assert.throws(() => toMinor(undefined), /required/);
});

test("cash sale with VAT and COGS is balanced and splits revenue from VAT", () => {
  const lines = buildSalePostingLines({
    total: "116.0000",
    cost: "60.0000",
    tax: "16.0000",
    paymentMethod: "CASH",
    availableCodes: ALL,
  });
  const byAccount = Object.fromEntries(lines.map((l) => [`${l.account}:${l.side}`, l.amount]));
  assert.equal(byAccount["1000:debit"], "116.0000");
  assert.equal(byAccount["4001:credit"], "100.0000");
  assert.equal(byAccount["2010:credit"], "16.0000");
  assert.equal(byAccount["5001:debit"], "60.0000");
  assert.equal(byAccount["1100:credit"], "60.0000");
  assert.deepEqual(assertBalanced(lines), { debit: "176.0000", credit: "176.0000" });
});

test("M-Pesa sale debits Mobile Money and falls back to Cash when the account is missing", () => {
  const mm = buildSalePostingLines({ total: "50", cost: "0", tax: "0", paymentMethod: "MOBILE_MONEY", availableCodes: ALL });
  assert.equal(mm[0].account, "1010");
  const noMm = buildSalePostingLines({
    total: "50",
    cost: "0",
    tax: "0",
    paymentMethod: "MOBILE_MONEY",
    availableCodes: new Set(["1000", "4001"]),
  });
  assert.equal(noMm[0].account, "1000");
});

test("without a VAT account the full total is revenue and the entry still balances", () => {
  const lines = buildSalePostingLines({
    total: "116.0000",
    cost: "0",
    tax: "16.0000",
    paymentMethod: "CASH",
    availableCodes: new Set(["1000", "4001"]),
  });
  assert.equal(lines.find((l) => l.account === "4001").amount, "116.0000");
  assert.ok(!lines.some((l) => l.account === "2010"));
  assertBalanced(lines);
});

test("zero-total sale with no cost produces no lines", () => {
  assert.deepEqual(buildSalePostingLines({ total: "0", cost: "0", tax: "0", paymentMethod: "CASH" }), []);
});

test("tax greater than total and negative amounts are rejected", () => {
  assert.throws(() => buildSalePostingLines({ total: "10", tax: "11", cost: "0", paymentMethod: "CASH" }), /cannot exceed/);
  assert.throws(() => buildSalePostingLines({ total: "-10", tax: "0", cost: "0", paymentMethod: "CASH" }), /negative/);
});

test("assertBalanced catches unbalanced, zero and invalid-side postings", () => {
  assert.throws(
    () => assertBalanced([
      { account: "1000", side: "debit", amount: "10.0000" },
      { account: "4001", side: "credit", amount: "9.9999" },
    ]),
    /Unbalanced entry/,
  );
  assert.throws(() => assertBalanced([{ account: "1000", side: "debit", amount: "0" }]), /must be positive|plain/);
  assert.throws(() => assertBalanced([{ account: "1000", side: "both", amount: "1" }]), /Invalid posting side/);
});

test("posting idempotency keys are stable and scoped", () => {
  assert.equal(postingKeys.sale("s1"), "sale:s1");
  assert.equal(postingKeys.reversal("e1"), "reversal:e1");
  assert.equal(postingKeys.depreciation("a1", 2027, 3), "depreciation:a1:2027-03");
  assert.notEqual(postingKeys.sale("s1"), postingKeys.reversal("s1"));
});
