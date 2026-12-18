import test from 'node:test';
import assert from 'node:assert/strict';
import { addUser, getUser, recordOrder } from '../src/users.js';
import { addItem, createCart } from '../src/cart.js';

test('a recorded order is kept on the user', () => {
  addUser('a@b.co', 'Ann');
  recordOrder('a@b.co', addItem(createCart(), 'tea'));
  assert.equal(getUser('a@b.co').orders.length, 1);
});
