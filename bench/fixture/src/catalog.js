export const products = [
  { id: 'tea', name: 'Green tea', price: 4.5, weight: 0.2 },
  { id: 'mug', name: 'Stoneware mug', price: 12, weight: 0.4 },
  { id: 'kettle', name: 'Kettle', price: 39.99, weight: 1.3 },
];

export function findProduct(id) {
  const product = products.find((p) => p.id === id);
  if (!product) throw new Error(`Unknown product: ${id}`);
  return product;
}
