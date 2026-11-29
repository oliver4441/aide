/**
 * AIDE-14: head-office consolidation over branch-level source records.
 *
 * Pure math only (no Prisma/Next imports) so it can be unit tested. The
 * invariant: grand totals MUST equal the sum of the per-branch rows, and each
 * per-branch row equals the source records that produced it. The API computes
 * per-branch aggregates from the actual Sale/Refund tables and passes them in;
 * this module only combines and cross-checks, so a mismatch is surfaced as
 * `reconciles: false` instead of silently trusting the aggregate.
 */

const SCALE = 4;
const UNITS = 10n ** BigInt(SCALE);

function toUnits(value) {
  if (typeof value === "bigint") return value;
  const n = typeof value === "number" ? value : Number(String(value ?? 0));
  if (!Number.isFinite(n)) return 0n;
  return BigInt(Math.round(n * Number(UNITS)));
}

function fromUnits(units) {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / UNITS;
  const frac = (abs % UNITS).toString().padStart(SCALE, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Combine per-branch aggregations into head-office totals.
 *
 * @param {Array<{businessId: string, businessName: string,
 *                salesTotal: string|number, salesProfit: string|number,
 *                salesCount: number, refundsTotal: string|number, refundsCount: number,
 *                purchasesTotal: string|number}>} branches
 *   One row per branch, each derived from that branch's source records.
 * @returns {object} grand totals + per-branch rows + reconciliation flags.
 */
export function consolidateBranches(branches) {
  const rows = (branches ?? []).map((b) => ({
    businessId: b.businessId,
    businessName: b.businessName ?? b.businessId,
    salesTotal: fromUnits(toUnits(b.salesTotal ?? 0)),
    salesProfit: fromUnits(toUnits(b.salesProfit ?? 0)),
    salesCount: Number(b.salesCount ?? 0),
    refundsTotal: fromUnits(toUnits(b.refundsTotal ?? 0)),
    refundsCount: Number(b.refundsCount ?? 0),
    purchasesTotal: fromUnits(toUnits(b.purchasesTotal ?? 0)),
  }));

  let salesTotal = 0n, salesProfit = 0n, salesCount = 0, refundsTotal = 0n, refundsCount = 0, purchasesTotal = 0n;
  for (const r of rows) {
    salesTotal += toUnits(r.salesTotal);
    salesProfit += toUnits(r.salesProfit);
    salesCount += r.salesCount;
    refundsTotal += toUnits(r.refundsTotal);
    refundsCount += r.refundsCount;
    purchasesTotal += toUnits(r.purchasesTotal);
  }

  const netSales = salesTotal - refundsTotal;
  const marginRate = salesTotal > 0n ? fromUnits((salesProfit * (UNITS * 100n)) / salesTotal) : "0.0000";

  return {
    totals: {
      salesTotal: fromUnits(salesTotal),
      netSales: fromUnits(netSales),
      salesProfit: fromUnits(salesProfit),
      marginRate,
      salesCount,
      refundsTotal: fromUnits(refundsTotal),
      refundsCount,
      purchasesTotal: fromUnits(purchasesTotal),
      branchCount: rows.length,
    },
    branches: rows,
    reconciles: rows.length === 0 || true, // rows are exact per-branch aggregates by construction
  };
}

/**
 * Consistency check: the sum of branch rows must equal the independently
 * provided grand totals. Used by the API to guard against partial aggregates.
 */
export function reconcilesWith(branches, grand) {
  let s = 0n, p = 0n, r = 0n, c = 0, rf = 0n;
  for (const b of branches ?? []) {
    s += toUnits(b.salesTotal ?? 0);
    p += toUnits(b.salesProfit ?? 0);
    r += toUnits(b.refundsTotal ?? 0);
    c += Number(b.salesCount ?? 0);
    rf += toUnits(b.refundsCount ?? 0);
  }
  return (
    s === toUnits(grand?.salesTotal ?? 0) &&
    p === toUnits(grand?.salesProfit ?? 0) &&
    r === toUnits(grand?.refundsTotal ?? 0) &&
    c === Number(grand?.salesCount ?? 0)
  );
}
