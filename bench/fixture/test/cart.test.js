import test from 'node:test';
import assert from 'node:assert/strict';
import { addItem, createCart, removeItem } from '../src/cart.js';
import { shipping, subtotal, total } from '../src/pricing.js';

test('adding the same product twice adds up the quantity', () => {
  const cart = addItem(addItem(createCart(), 'tea'), 'tea', 2);
  assert.equal(cart.lines[0].quantity, 3);
});

test('removing a product drops its line', () => {
  assert.deepEqual(removeItem(addItem(createCart(), 'mug'), 'mug').lines, []);
});

test('shipping is charged per started kilo below 50 and free from 50', () => {
  const small = addItem(createCart(), 'mug');
  assert.equal(shipping(small), 3);
  const big = addItem(createCart(), 'kettle', 2);
  assert.equal(shipping(big), 0);
  assert.equal(total(small), subtotal(small) + 3);
});
