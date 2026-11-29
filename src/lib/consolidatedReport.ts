/**
 * AIDE-14: head-office consolidated report over branch source records.
 * Reads the actual Sale/Refund/PurchaseOrder rows for the caller's scoped
 * businesses, aggregates per branch, and combines them so grand totals can be
 * checked against branch-level source records.
 */
import { prisma } from "./prisma";
import { consolidateBranches } from "./consolidation.mjs";

export type Scope = {
  organizationId: string;
  businessIds: string[]; // already restricted to the caller's accessibility
};

export async function buildConsolidatedReport(scope: Scope, from?: Date, to?: Date) {
  const range = (() => {
    if (!from) return {};
    const end = to ?? new Date();
    return { createdAt: { gte: from, lte: end } };
  })();

  const businesses = await prisma.business.findMany({
    where: { id: { in: scope.businessIds }, organizationId: scope.organizationId },
    select: { id: true, name: true },
  });
  const ids = businesses.map((b) => b.id);
  if (ids.length === 0) {
    return {
      totals: {
        salesTotal: "0.0000",
        netSales: "0.0000",
        salesProfit: "0.0000",
        marginRate: "0.0000",
        salesCount: 0,
        refundsTotal: "0.0000",
        refundsCount: 0,
        purchasesTotal: "0.0000",
        branchCount: 0,
      },
      branches: [],
      paymentMethods: [],
      cashiers: [],
      reconciles: true,
    };
  }
  const where = { businessId: { in: ids }, ...range };

  // Per-branch source aggregates.
  const [salesAgg, refundAgg, purchaseAgg] = await Promise.all([
    prisma.sale.groupBy({
      by: ["businessId"],
      where,
      _sum: { total: true, profit: true },
      _count: { _all: true },
    }),
    prisma.refund.groupBy({
      by: ["businessId"],
      where: { businessId: { in: ids }, status: "COMPLETED", ...range },
      _sum: { refundedTotal: true },
      _count: { _all: true },
    }),
    prisma.purchaseOrder.groupBy({
      by: ["businessId"],
      where: { businessId: { in: ids }, ...range },
      _sum: { total: true },
    }),
  ]);

  const branchRows = businesses.map((b) => {
    const s = salesAgg.find((x) => x.businessId === b.id);
    const r = refundAgg.find((x) => x.businessId === b.id);
    const p = purchaseAgg.find((x) => x.businessId === b.id);
    return {
      businessId: b.id,
      businessName: b.name,
      salesTotal: s?._sum.total?.toString() ?? "0",
      salesProfit: s?._sum.profit?.toString() ?? "0",
      salesCount: s?._count?._all ?? 0,
      refundsTotal: r?._sum.refundedTotal?.toString() ?? "0",
      refundsCount: r?._count?._all ?? 0,
      purchasesTotal: p?._sum.total?.toString() ?? "0",
    };
  });

  const consolidated = consolidateBranches(branchRows);

  // Drill-downs (subject to the same scoped businesses).
  const [payments, cashierGroups] = await Promise.all([
    prisma.sale.groupBy({ by: ["businessId", "paymentMethod"], where, _sum: { total: true }, _count: true }),
    prisma.sale.groupBy({ by: ["businessId", "cashierUserId"], where, _sum: { total: true }, _count: true }),
  ]);

  const paymentMethods = payments.map((p) => ({
    businessId: p.businessId,
    paymentMethod: p.paymentMethod,
    total: p._sum.total?.toString() ?? "0",
    count: p._count,
  }));
  const cashiers = cashierGroups
    .filter((c) => c.cashierUserId)
    .map((c) => ({
      businessId: c.businessId,
      cashierUserId: c.cashierUserId as string,
      total: c._sum.total?.toString() ?? "0",
      count: c._count,
    }));

  return { ...consolidated, paymentMethods, cashiers };
}
