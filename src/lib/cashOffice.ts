/**
 * AIDE-13: cash office persistence helpers — denomination counts and cash drops.
 */
import { prisma } from "./prisma";
import { sumDenominations, normalizeDenominations } from "./tillCount.mjs";
import { recordAudit } from "./audit";

/** Persist a counted till's denomination lines against a shift (atomic). */
export async function recordTillCount(params: {
  shiftId: string;
  businessId: string;
  userId: string;
  denominations: Array<{ denomination: string | number; quantity: number }>;
}) {
  const lines = normalizeDenominations(params.denominations);
  if (!lines) return { countedCash: "0.0000", lines: [] as any[] };

  const countedCash = sumDenominations(lines);
  const created = await prisma.$transaction(async (tx) => {
    // Append-only: a recount adds a new set of lines; the shift keeps them all
    // so the close snapshot is reproducible.
    const rows = [];
    for (const line of lines) {
      rows.push(
        await tx.tillCount.create({
          data: {
            shiftId: params.shiftId,
            businessId: params.businessId,
            countedById: params.userId,
            denomination: line.denomination,
            quantity: line.quantity,
          },
        })
      );
    }
    return rows;
  });

  await recordAudit({
    action: "TILL.COUNTED",
    entityType: "TillCount",
    entityId: params.shiftId,
    summary: `Tilled ${countedCash} across ${lines.length} denominations`,
    metadata: { lines, countedCash },
    actorId: params.userId,
    businessId: params.businessId,
  });

  return { countedCash, lines: created };
}

/** Record a documented cash drop (drawer → safe / office / bank deposit). */
export async function createCashDrop(params: {
  businessId: string;
  userId: string;
  amount: number;
  destination: "SAFE" | "OFFICE" | "BANK_DEPOSIT";
  reference?: string | null;
  notes?: string | null;
  shiftId?: string | null;
}) {
  const amount = Number(params.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Amount must be a positive number"), { status: 400 });
  }
  if (!["SAFE", "OFFICE", "BANK_DEPOSIT"].includes(params.destination)) {
    throw Object.assign(new Error("destination must be SAFE, OFFICE or BANK_DEPOSIT"), { status: 400 });
  }

  const drop = await prisma.cashDrop.create({
    data: {
      amount,
      destination: params.destination,
      reference: params.reference?.slice(0, 100) || null,
      notes: params.notes?.slice(0, 500) || null,
      shiftId: params.shiftId || null,
      businessId: params.businessId,
      droppedById: params.userId,
    },
  });

  await recordAudit({
    action: "CASH_DROP.CREATED",
    entityType: "CashDrop",
    entityId: drop.id,
    summary: `Cash drop ${drop.reference ? `#${drop.reference} ` : ""}of ${drop.amount.toFixed(4)} to ${params.destination}`,
    metadata: { amount: drop.amount.toString(), destination: params.destination, shiftId: params.shiftId },
    actorId: params.userId,
    businessId: params.businessId,
  });

  return drop;
}

/** List cash drops for a business, optionally filtered by shift. */
export async function listCashDrops(businessId: string, shiftId?: string | null) {
  return prisma.cashDrop.findMany({
    where: { businessId, ...(shiftId ? { shiftId } : {}) },
    orderBy: { droppedAt: "desc" },
    take: 100,
    include: { droppedBy: { select: { id: true, name: true } } },
  });
}
