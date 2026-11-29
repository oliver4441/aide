import { prisma } from "./prisma";

/**
 * AIDE-11: resolves the caller's currently open cashier shift, if any.
 *
 * A sale may only attach to a shift that is OPEN and belongs to the same
 * business. Returns `null` when the cashier has no open shift — the caller
 * (sale route, sync route) decides whether to reject or create without one.
 */
export async function findOpenShift(
  businessId: string,
  cashierUserId: string,
  client: Pick<typeof prisma, "cashierShift"> = prisma
): Promise<{ id: string; shiftNo: string; openingCash: string } | null> {
  const shift = await client.cashierShift.findFirst({
    where: {
      businessId,
      cashierId: cashierUserId,
      status: "OPEN",
    },
    orderBy: { openedAt: "desc" },
    select: { id: true, shiftNo: true, openingCash: true },
  });
  if (!shift) return null;
  return {
    id: shift.id,
    shiftNo: shift.shiftNo,
    openingCash: shift.openingCash.toFixed(4),
  };
}

/**
 * Whether a requested shiftId (from an offline-synced sale) belongs to this
 * business and the given cashier, and is open. Used by the sync path so an
 * offline client cannot attach a sale to an arbitrary shift.
 */
export async function isAssignableShift(
  businessId: string,
  cashierUserId: string,
  shiftId: string
): Promise<boolean> {
  const shift = await prisma.cashierShift.findFirst({
    where: {
      id: shiftId,
      businessId,
      cashierId: cashierUserId,
      status: "OPEN",
    },
    select: { id: true },
  });
  return Boolean(shift);
}
