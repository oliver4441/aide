import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nairobiMonthStart, nairobiPeriod } from "../../src/lib/accounting/postingCore.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// ---- Payroll and statements use the Nairobi calendar -----------------------

test("nairobiMonthStart: 00:30 EAT on 1 Jan is the start of January, not December", () => {
  // 2026-12-31T21:30Z is 2027-01-01 00:30 in Nairobi.
  assert.equal(nairobiMonthStart(new Date("2026-12-31T21:30:00Z")).toISOString(), "2026-12-31T21:00:00.000Z");
  assert.deepEqual(nairobiPeriod(new Date("2026-12-31T21:30:00Z")), { year: 2027, month: 1 });
});

test("nairobiMonthStart is mid-month safe", () => {
  assert.equal(nairobiMonthStart(new Date("2027-01-15T10:00:00Z")).toISOString(), "2026-12-31T21:00:00.000Z");
});

test("payroll defaults its period start to the Nairobi month, not the UTC month", () => {
  const src = read("src/app/api/payroll/route.ts");
  assert.match(src, /nairobiMonthStart\(now\)/);
  assert.doesNotMatch(src, /Date\.UTC\(now\.getUTCFullYear\(\), now\.getUTCMonth\(\), 1\)/);
});

test("trial balance compares exact 4-dp units, not a float tolerance", () => {
  const src = read("src/lib/accounting/statements.ts");
  assert.match(src, /Math\.round\(totalDebit \* 10000\) === Math\.round\(totalCredit \* 10000\)/);
  assert.doesNotMatch(src, /< 0\.01/);
});

// ---- Customer payment refuses closed periods -------------------------------

test("customer payments refuse a closed period before any write", () => {
  const src = read("src/app/api/customers/[id]/pay/route.ts");
  const gate = src.indexOf("closed.has(paidKey)");
  const write = src.indexOf("tx.paymentAllocation.create");
  assert.ok(gate > 0, "closed-period check exists");
  assert.ok(gate < write, "check runs before the allocation write");
  assert.match(src, /status: 422/);
});
