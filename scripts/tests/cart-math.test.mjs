import test from 'node:test';
import assert from 'node:assert/strict';
import { cartSubtotal, normalizeCartItems, minor } from '../../src/lib/cartMath.mjs';

test('money uses integer minor units', () => {
  assert.equal(minor(10.1), 1010);
  assert.equal(minor(0.005), 1);
});

test('cart subtotal sums qty x price without float drift', () => {
  assert.equal(cartSubtotal([{ price: 10.1, quantity: 2 }, { price: 0.1, quantity: 3 }]), 20.5);
  assert.equal(cartSubtotal([]), 0);
});

test('normalizeCartItems drops invalid lines and keeps valid ones', () => {
  const out = normalizeCartItems([
    { productId: 'p1', name: 'Coffee', quantity: 2, price: 850 },
    { productId: 'p2', name: '', quantity: 0, price: 100 },
    { productId: 'p3', name: 'Tea', quantity: -1, price: 100 },
    { productId: 'p4', name: 'Milk', quantity: 1, price: 160 },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'Coffee');
  assert.equal(out[1].name, 'Milk');
  assert.equal(normalizeCartItems([]), null);
});
