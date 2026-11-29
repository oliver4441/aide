import test from 'node:test';
import assert from 'node:assert/strict';
import { sumDenominations, normalizeDenominations } from '../../src/lib/tillCount.mjs';

test('sumDenominations totals denomination x quantity in minor units', () => {
  assert.equal(sumDenominations([
    { denomination: 1000, quantity: 5 },  // 5000
    { denomination: 500, quantity: 2 },   // 1000
    { denomination: 200, quantity: 4 },   // 800
    { denomination: 50, quantity: 3 },    // 150
    { denomination: 0.05, quantity: 20 }, // 1
  ]), '6951.0000');
});

test('sumDenominations drops invalid rows', () => {
  assert.equal(sumDenominations([
    { denomination: 100, quantity: 0 },   // zero qty dropped
    { denomination: 100, quantity: -2 },  // negative qty dropped
    { denomination: 0, quantity: 10 },    // zero denomination dropped
    { denomination: 250, quantity: 1 },
  ]), '250.0000');
});

test('sumDenominations of empty input is zero', () => {
  assert.equal(sumDenominations([]), '0.0000');
  assert.equal(sumDenominations(null), '0.0000');
  assert.equal(sumDenominations(undefined), '0.0000');
});

test('normalizeDenominations returns clean lines or null', () => {
  const out = normalizeDenominations([
    { denomination: '1000', quantity: 5 },
    { denomination: 123.45, quantity: 1 },
    { denomination: 50, quantity: 0 },
    { denomination: 'bad', quantity: 3 },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { denomination: '1000.0000', quantity: 5 });
  assert.deepEqual(out[1], { denomination: '123.4500', quantity: 1 });
  assert.equal(normalizeDenominations([]), null);
  assert.equal(normalizeDenominations([{ denomination: 10, quantity: 0 }]), null);
});

test('handles decimal denominations without float drift', () => {
  assert.equal(sumDenominations([{ denomination: 0.1, quantity: 3 }]), '0.3000');
});
