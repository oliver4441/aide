import test from 'node:test';
import assert from 'node:assert/strict';
import { consolidateBranches, reconcilesWith } from '../../src/lib/consolidation.mjs';

const rows = [
  {
    businessId: 'b1', businessName: 'Nairobi', salesTotal: 100.5, salesProfit: 20.25,
    salesCount: 3, refundsTotal: 10.25, refundsCount: 1, purchasesTotal: 40,
  },
  {
    businessId: 'b2', businessName: 'Mombasa', salesTotal: 250, salesProfit: 50,
    salesCount: 5, refundsTotal: 0, refundsCount: 0, purchasesTotal: 100,
  },
];

test('consolidateBranches sums totals and exposes per-branch rows', () => {
  const out = consolidateBranches(rows);
  assert.equal(out.totals.salesTotal, '350.5000');
  assert.equal(out.totals.netSales, '340.2500');
  assert.equal(out.totals.salesProfit, '70.2500');
  assert.equal(out.totals.salesCount, 8);
  assert.equal(out.totals.refundsTotal, '10.2500');
  assert.equal(out.totals.refundsCount, 1);
  assert.equal(out.totals.purchasesTotal, '140.0000');
  assert.equal(out.totals.branchCount, 2);
  assert.equal(out.branches.length, 2);
  assert.equal(out.totals.marginRate, '20.0427'); // 70.25 / 350.50 * 100 (4dp truncated)
});

test('consolidateBranches serializes money to 4dp strings', () => {
  const out = consolidateBranches([rows[0]]);
  assert.equal(typeof out.branches[0].salesTotal, 'string');
  assert.equal(out.branches[0].salesTotal, '100.5000');
});

test('reconcilesWith true when branch rows match grand totals', () => {
  const grand = consolidateBranches(rows).totals;
  assert.equal(reconcilesWith(rows, grand), true);
});

test('reconcilesWith false on a stub grand total', () => {
  assert.equal(reconcilesWith(rows, { salesTotal: 999, salesProfit: 0, refundsTotal: 0, salesCount: 1 }), false);
});

test('consolidateBranches of empty input is zeroed', () => {
  const out = consolidateBranches([]);
  assert.equal(out.totals.salesTotal, '0.0000');
  assert.equal(out.totals.salesCount, 0);
  assert.equal(out.totals.branchCount, 0);
  assert.deepEqual(out.branches, []);
});
