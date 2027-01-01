import test from "node:test";
import assert from "node:assert/strict";
import {
  parseCsvText,
  parseAmountToCents,
  parseStatementDate,
  categorizeStatementRow,
  parseBankStatementCsv,
  reconcileRows,
  rowsToCsv,
} from "../../src/lib/bankReconciliation.mjs";

const BANK_CSV = [
  "Account Statement - Current Account",
  "Date,Description,Debit,Credit,Balance,Reference",
  '02/01/2027,"Payment from ACME STORES, Nairobi",,15000.00,115000.00,QH7X1ABC23',
  '03/01/2027,SALARY - DECEMBER STAFF,42000.00,,73000.00,TRF991',
  '04/01/2027,KPLC TOKENS,3000.00,,70000.00,BIL88',
  '05/01/2027,Bank charges - ledger fee,250.00,,69750.00,CHG12',
  '06/01/2027,KRA PAYE REMITTANCE,8500.00,,61250.00,KRA77',
].join("\n");

test("parseCsvText handles quoted commas and escaped quotes", () => {
  const rows = parseCsvText('a,"b, c","say ""hi"""\r\n1,2,3');
  assert.deepEqual(rows, [["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
});

test("parseAmountToCents handles KES, commas, parentheses and DR/CR", () => {
  assert.deepEqual(parseAmountToCents("KES 1,234.56"), { cents: 123456, drCrKind: null });
  assert.deepEqual(parseAmountToCents("(300.00)"), { cents: -30000, drCrKind: null });
  assert.deepEqual(parseAmountToCents("500.00 DR"), { cents: 50000, drCrKind: "DR" });
  assert.equal(parseAmountToCents("not money"), null);
  assert.equal(parseAmountToCents(""), null);
});

test("parseStatementDate is day-first for Kenyan formats and validates real dates", () => {
  assert.equal(parseStatementDate("02/01/2027"), "2027-01-02");
  assert.equal(parseStatementDate("2027-01-02"), "2027-01-02");
  assert.equal(parseStatementDate("31/02/2027"), null); // Feb 31 does not exist
  assert.equal(parseStatementDate("13/13/2027"), null);
  assert.equal(parseStatementDate("garbage"), null);
});

test("parseBankStatementCsv finds the header after title lines and parses rows", () => {
  const { rows, errors, summary } = parseBankStatementCsv(BANK_CSV);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].date, "2027-01-02");
  assert.equal(rows[0].amountIn, 15000);
  assert.equal(rows[0].amountOut, 0);
  assert.equal(rows[0].balance, 115000);
  assert.equal(rows[0].reference, "QH7X1ABC23");
  assert.equal(summary.totalIn, 15000);
  assert.equal(summary.totalOut, 53750);
  assert.equal(summary.net, -38750);
  assert.equal(summary.balanceOk, true);
  assert.equal(summary.openingBalance, 100000);
  assert.equal(summary.closingBalance, 61250);
});

test("categorisation maps Kenyan expense/income patterns", () => {
  const { rows } = parseBankStatementCsv(BANK_CSV);
  const byDesc = Object.fromEntries(rows.map((r) => [r.description, r.categoryKey]));
  assert.equal(byDesc["SALARY - DECEMBER STAFF"], "SALARIES");
  assert.equal(byDesc["KPLC TOKENS"], "UTILITIES");
  assert.equal(byDesc["Bank charges - ledger fee"], "BANK_CHARGES");
  assert.equal(byDesc["KRA PAYE REMITTANCE"], "TAX_STATUTORY");
  assert.match(categorizeStatementRow({ description: "Shop rent January", amountIn: 0 }).key, /RENT/);
  assert.equal(categorizeStatementRow({ description: "Random inflow", amountIn: 10 }).key, "OTHER_INCOME");
  assert.equal(categorizeStatementRow({ description: "Random outflow", amountIn: 0 }).key, "OTHER_EXPENSE");
});

test("duplicates are flagged, not silently dropped", () => {
  const dup = [
    "Date,Description,Debit,Credit,Balance,Reference",
    "2027-01-05,Payment from ACME,,5000.00,5000.00,QH1",
    "2027-01-05,Payment from ACME,,5000.00,10000.00,QH1",
  ].join("\n");
  const { summary } = parseBankStatementCsv(dup);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.duplicates[0].duplicateOf, 0);
});

test("running-balance breaks are reported with expected vs actual", () => {
  const broken = [
    "Date,Description,Debit,Credit,Balance",
    "2027-01-01,Opening deposit,,1000.00,1000.00",
    "2027-01-02,Cash purchase,400.00,,999.00", // should be 600
  ].join("\n");
  const { summary } = parseBankStatementCsv(broken);
  assert.equal(summary.balanceOk, false);
  assert.deepEqual(summary.balanceMismatches, [{ index: 1, expected: 600, actual: 999 }]);
});

test("single Amount column with DR/CR suffix splits in/out correctly", () => {
  const csv = [
    "Date,Narrative,Amount,Balance",
    "2027-02-01,Customer payment,2000.00 CR,2000.00 CR",
    "2027-02-02,Stationery purchase,500.00 DR,1500.00 DR",
  ].join("\n");
  const { rows, errors } = parseBankStatementCsv(csv);
  assert.deepEqual(errors, []);
  assert.equal(rows[0].amountIn, 2000);
  assert.equal(rows[1].amountOut, 500);
});

test("reconcileRows matches exact amounts within the window, each candidate once", () => {
  const { rows } = parseBankStatementCsv(BANK_CSV);
  const candidates = [
    { id: "sale-1", date: "2027-01-02", description: "Sale receipt ACME", amount: 15000 },
    { id: "sale-2", date: "2027-01-02", description: "Another sale same amount", amount: 15000 },
    { id: "sale-far", date: "2027-01-20", description: "Old sale", amount: 15000 },
  ];
  const { rows: enriched, summary } = reconcileRows(rows, candidates, { windowDays: 3 });
  const credit = enriched.find((r) => r.amountIn === 15000);
  assert.equal(credit.match.candidateId, "sale-1");
  assert.equal(summary.matchedCount, 1);
  assert.equal(summary.matchedTotal, 15000);
  assert.equal(summary.unusedCandidateCount, 2);
  // Debits are never matched.
  assert.equal(enriched.find((r) => r.amountOut > 0).match, null);
});

test("reconcileRows does not match a different amount (no fuzzy money)", () => {
  const { rows } = parseBankStatementCsv(BANK_CSV);
  const { summary } = reconcileRows(rows, [
    { id: "sale-x", date: "2027-01-02", amount: 14999 },
  ]);
  assert.equal(summary.matchedCount, 0);
});

test("rowsToCsv escapes commas and marks matches", () => {
  const { rows } = parseBankStatementCsv(BANK_CSV);
  const { rows: enriched } = reconcileRows(rows, [
    { id: "sale-1", date: "2027-01-02", amount: 15000 },
  ]);
  const csv = rowsToCsv(enriched);
  const lines = csv.split("\n");
  assert.match(lines[0], /^Date,Description,Reference/);
  assert.ok(lines[1].includes('"Payment from ACME STORES, Nairobi"'));
  assert.ok(lines[1].includes(",Yes,2027-01-02"));
});

test("unrecognisable input yields a helpful error, not a crash", () => {
  const { rows, errors } = parseBankStatementCsv("hello\nworld");
  assert.deepEqual(rows, []);
  assert.ok(errors[0].includes("header"));
});
