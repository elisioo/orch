import { findProduct } from './catalog.js';

export function createCart() {
  return { lines: [] };
}

export function addItem(cart, id, quantity = 1) {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Quantity must be a whole number above 0');
  const product = findProduct(id);
  const line = cart.lines.find((l) => l.id === id);
  if (line) line.quantity += quantity;
  else cart.lines.push({ id, price: product.price, weight: product.weight, quantity });
  return cart;
}

export function removeItem(cart, id) {
  cart.lines = cart.lines.filter((l) => l.id !== id);
  return cart;
}
