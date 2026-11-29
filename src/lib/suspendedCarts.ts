/**
 * AIDE-11 / POS-11: suspended cart persistence.
 *
 * A suspended (lay-away) cart parks a checkout basket at a terminal so a
 * cashier can resume it later without losing the items. Items are stored as
 * normalized JSON lines and the subtotal is recomputed from pure math.
 */
import { prisma } from "./prisma";
import { normalizeCartItems, cartSubtotal } from "./cartMath.mjs";

interface CartItem {
  productId?: string | null;
  name?: string;
  quantity?: number;
  price?: number;
}

interface CartInput {
  label?: string;
  items: CartItem[];
  terminalId?: string | null;
}

export async function listSuspendedCarts(businessId: string, terminalId?: string | null) {
  return prisma.suspendedCart.findMany({
    where: { businessId, ...(terminalId ? { terminalId } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
}

export async function createSuspendedCart(userId: string, businessId: string, input: CartInput) {
  const items = normalizeCartItems(input.items);
  if (!items) throw Object.assign(new Error("Cart has no valid items"), { status: 400 });
  const label = String(input.label || "").trim().slice(0, 100) || `Cart ${new Date().toLocaleTimeString()}`;
  return prisma.suspendedCart.create({
    data: {
      label,
      items,
      subtotal: cartSubtotal(items),
      businessId,
      terminalId: input.terminalId || null,
      cashierId: userId,
    },
  });
}

export async function updateSuspendedCart(cartId: string, businessId: string, input: Partial<CartInput>) {
  const existing = await prisma.suspendedCart.findFirst({ where: { id: cartId, businessId } });
  if (!existing) throw Object.assign(new Error("Cart not found"), { status: 404 });
  const items = input.items ? normalizeCartItems(input.items) : (existing.items as CartItem[]);
  const normalized = normalizeCartItems(items as CartItem[]);
  if (!normalized) throw Object.assign(new Error("Cart has no valid items"), { status: 400 });
  return prisma.suspendedCart.update({
    where: { id: cartId },
    data: {
      items: normalized,
      subtotal: cartSubtotal(normalized),
      label: input.label ? String(input.label).slice(0, 100) : existing.label,
      ...(input.terminalId !== undefined ? { terminalId: input.terminalId } : {}),
    },
  });
}

export async function deleteSuspendedCart(cartId: string, businessId: string) {
  const result = await prisma.suspendedCart.deleteMany({ where: { id: cartId, businessId } });
  if (!result.count) throw Object.assign(new Error("Cart not found"), { status: 404 });
  return result.count;
}
