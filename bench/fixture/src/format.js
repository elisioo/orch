export function formatPrice(amount) {
  return '$' + Math.abs(amount).toString();
}

export function formatReceipt(cart, totals) {
  const lines = cart.lines.map((l) => `${l.quantity} x ${l.id}  ${formatPrice(l.price * l.quantity)}`);
  return [...lines, `Shipping  ${formatPrice(totals.shipping)}`, `Total  ${formatPrice(totals.total)}`].join('\n');
}
