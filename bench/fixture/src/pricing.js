const SHIPPING_PER_KG = 3;
const FREE_SHIPPING_FROM = 50;

export function subtotal(cart) {
  return cart.lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
}

export function shipping(cart) {
  if (subtotal(cart) >= FREE_SHIPPING_FROM) return 0;
  const kg = cart.lines.reduce((sum, l) => sum + l.weight * l.quantity, 0);
  return Math.ceil(kg) * SHIPPING_PER_KG;
}

export function total(cart) {
  return subtotal(cart) + shipping(cart);
}
