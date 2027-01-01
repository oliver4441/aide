// Payroll-ready time register from cashier shifts (pure core).
//
// Aide does not run payroll disbursement or issue payslips — salary rates
// and statutory deductions stay with the employer's payroll process. What
// Aide can truthfully provide is the time-and-activity register payroll is
// built from: for each cashier, closed-shift hours in a period, shift
// count, sales handled, refunds and tips. Export it to your accountant or
// payroll provider; permissions stay controlled by Team role templates.

function toMoneyCents(n) { return Math.round(Number(n || 0) * 100); }
function fromCents(c) { return Math.round(c) / 100; }

function parseTime(value) {
  if (!value) return null;
  const t = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(t) ? t : null;
}

/**
 * Summarise shifts into a per-cashier payroll/time register.
 *
 * Input shifts: { cashierId, cashierName?, openedAt, closedAt|null,
 *                 totalSales?, totalTips?, totalRefunds?, cashDifference? }
 * Hours count CLOSED shifts only (openedAt → closedAt). Open shifts are
 * counted and flagged, never silently treated as worked time.
 *
 * Options: { from?: string|Date, to?: string|Date } — filters by openedAt,
 * inclusive on both ends.
 */
export function summarizeShifts(shifts = [], options = {}) {
  const fromMs = options.from ? parseTime(options.from) : null;
  const toMs = options.to ? parseTime(options.to) : null;

  const byCashier = new Map();
  const totals = {
    cashierCount: 0,
    shiftCount: 0,
    closedCount: 0,
    openCount: 0,
    hoursCents: 0, // hundredths of an hour, to avoid float drift
    salesCents: 0,
    tipsCents: 0,
    refundsCents: 0,
    cashDifferenceCents: 0,
  };

  for (const shift of shifts) {
    const openedMs = parseTime(shift.openedAt);
    if (openedMs === null) continue;
    if (fromMs !== null && openedMs < fromMs) continue;
    if (toMs !== null && openedMs > toMs) continue;

    const cashierId = String(shift.cashierId ?? shift.cashier?.id ?? "unknown");
    const name = shift.cashierName || shift.cashier?.name || shift.cashier?.email || "Cashier";
    let entry = byCashier.get(cashierId);
    if (!entry) {
      entry = {
        cashierId,
        name,
        shiftCount: 0,
        closedCount: 0,
        openCount: 0,
        hoursCents: 0,
        salesCents: 0,
        tipsCents: 0,
        refundsCents: 0,
        cashDifferenceCents: 0,
        firstOpenMs: null,
        lastOpenMs: null,
      };
      byCashier.set(cashierId, entry);
    }

    entry.shiftCount += 1;
    totals.shiftCount += 1;
    if (openedMs !== null && (entry.firstOpenMs === null || openedMs < entry.firstOpenMs)) entry.firstOpenMs = openedMs;
    if (openedMs !== null && (entry.lastOpenMs === null || openedMs > entry.lastOpenMs)) entry.lastOpenMs = openedMs;

    const closedMs = parseTime(shift.closedAt);
    if (closedMs !== null && closedMs >= openedMs) {
      entry.closedCount += 1;
      totals.closedCount += 1;
      const hundredths = Math.round(((closedMs - openedMs) / 3600000) * 100);
      entry.hoursCents += hundredths;
      totals.hoursCents += hundredths;
    } else {
      entry.openCount += 1;
      totals.openCount += 1;
    }

    const salesC = toMoneyCents(shift.totalSales);
    const tipsC = toMoneyCents(shift.totalTips);
    const refundsC = toMoneyCents(shift.totalRefunds);
    const diffC = toMoneyCents(shift.cashDifference);
    entry.salesCents += salesC; entry.tipsCents += tipsC;
    entry.refundsCents += refundsC; entry.cashDifferenceCents += diffC;
    totals.salesCents += salesC; totals.tipsCents += tipsC;
    totals.refundsCents += refundsC; totals.cashDifferenceCents += diffC;
  }

  const rows = [...byCashier.values()]
    .map((e) => ({
      cashierId: e.cashierId,
      name: e.name,
      shiftCount: e.shiftCount,
      closedCount: e.closedCount,
      openCount: e.openCount,
      hours: e.hoursCents / 100,
      salesHandled: fromCents(e.salesCents),
      tips: fromCents(e.tipsCents),
      refundsHandled: fromCents(e.refundsCents),
      cashDifference: fromCents(e.cashDifferenceCents),
      firstShiftAt: e.firstOpenMs ? new Date(e.firstOpenMs).toISOString() : null,
      lastShiftAt: e.lastOpenMs ? new Date(e.lastOpenMs).toISOString() : null,
    }))
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));

  totals.cashierCount = rows.length;
  return {
    rows,
    totals: {
      cashierCount: totals.cashierCount,
      shiftCount: totals.shiftCount,
      closedCount: totals.closedCount,
      openCount: totals.openCount,
      hours: totals.hoursCents / 100,
      salesHandled: fromCents(totals.salesCents),
      tips: fromCents(totals.tipsCents),
      refundsHandled: fromCents(totals.refundsCents),
      cashDifference: fromCents(totals.cashDifferenceCents),
    },
  };
}

export const payrollCore = Object.freeze({ summarizeShifts });
