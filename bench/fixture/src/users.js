const users = new Map();

export function addUser(email, name) {
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error('Invalid email');
  users.set(email, { email, name, orders: [] });
  return users.get(email);
}

export function getUser(email) {
  return users.get(email) || null;
}

export function recordOrder(email, cart) {
  const user = getUser(email);
  if (!user) throw new Error('No such user');
  user.orders.push(cart.lines.map((l) => ({ ...l })));
  return user;
}
