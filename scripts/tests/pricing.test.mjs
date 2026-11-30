import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBarcode, barcodeChecksumValid, resolveActivePrice, resolvePriceForBranch } from '../../src/lib/pricing.mjs';

test('normalizeBarcode accepts EAN-8/12/13 and strips spaces', () => {
  assert.equal(normalizeBarcode(' 12345670 '), '12345670');
  assert.equal(normalizeBarcode('123456789012'), '123456789012'); // 12
  assert.equal(normalizeBarcode('4006381333931'), '4006381333931'); // 13
  assert.equal(normalizeBarcode('abc123'), null);
  assert.equal(normalizeBarcode('1234567890'), null); // 10 digits invalid
});

test('barcodeChecksumValid verifies mod-10 check digit', () => {
  assert.equal(barcodeChecksumValid('4006381333931'), true); // known-valid EAN-13
  assert.equal(barcodeChecksumValid('4006381333932'), false);
  assert.equal(barcodeChecksumValid('012345678905'), true); // valid UPC-A
  assert.equal(barcodeChecksumValid('012345678906'), false);
});

test('resolveActivePrice picks the latest effectiveFrom wins', () => {
  const n = new Date('2026-06-01T00:00:00Z');
  const lines = [
    { price: '100.0000', effectiveFrom: '2026-01-01T00:00:00Z' },
    { price: '90.0000', effectiveFrom: '2026-05-01T00:00:00Z' },
    { price: '80.0000', effectiveFrom: '2026-07-01T00:00:00Z' }, // future, inactive
  ];
  assert.equal(resolveActivePrice(lines, n), '90.0000');
});

test('resolveActivePrice respects effectiveTo (staged price takes over on date)', () => {
  const lines = [
    { price: '100.0000', effectiveFrom: '2026-01-01T00:00:00Z' },
    { price: '95.0000', effectiveFrom: '2026-03-01T00:00:00Z', effectiveTo: '2026-05-01T00:00:00Z' },
  ];
  assert.equal(resolveActivePrice(lines, new Date('2026-02-01T00:00:00Z')), '100.0000');
  assert.equal(resolveActivePrice(lines, new Date('2026-04-01T00:00:00Z')), '95.0000');
  assert.equal(resolveActivePrice(lines, new Date('2026-06-01T00:00:00Z')), '100.0000');
});

test('resolveActivePrice null when nothing active', () => {
  const lines = [{ price: '99.0000', effectiveFrom: '2099-01-01T00:00:00Z' }];
  assert.equal(resolveActivePrice(lines, new Date('2026-01-01T00:00:00Z')), null);
  assert.equal(resolveActivePrice([], new Date()), null);
});

test('resolvePriceForBranch: branch override wins, else org default applies', () => {
  const n = new Date('2026-06-01T00:00:00Z');
  const orgLines = [{ price: '100.0000', effectiveFrom: '2026-01-01T00:00:00Z' }];
  const branchLines = [{ price: '88.0000', effectiveFrom: '2026-02-01T00:00:00Z' }];
  assert.equal(resolvePriceForBranch(orgLines, branchLines, n), '88.0000');
  assert.equal(resolvePriceForBranch(orgLines, [], n), '100.0000');
  assert.equal(resolvePriceForBranch([], [], n), null);
});
