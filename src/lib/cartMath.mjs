/**
 * AIDE-11 / POS-11: pure suspended-cart math.
 * Money is computed with integer minor units to avoid float drift.
 */
export function minor(amount) {
  return Math.round(Number(amount || 0) * 100);
}

export function cartSubtotal(items) {
  if (!Array.isArray(items)) return 0;
  const cents = items.reduce((sum, i) => sum + minor(i.price) * Math.max(0, Number(i.quantity) || 0), 0);
  return cents / 100;
}

export function normalizeCartItems(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const out = [];
  for (const i of items) {
    const qty = Number(i.quantity);
    const price = Number(i.price);
    if (!Number.isInteger(qty) || qty <= 0) continue;
    if (!Number.isFinite(price) || price < 0) continue;
    out.push({
      productId: i.productId ?? null,
      name: String(i.name ?? "").trim().slice(0, 200) || "Item",
      quantity: qty,
      price: price,
    });
  }
  return out.length ? out : null;
}
