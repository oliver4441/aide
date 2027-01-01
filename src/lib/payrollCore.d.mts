// Type declarations for the framework-free JS module src/lib/payrollCore.mjs

export interface ShiftLike {
  cashierId?: string | null;
  cashierName?: string | null;
  cashier?: { id?: string; name?: string | null; email?: string | null } | null;
  openedAt: string | Date;
  closedAt?: string | Date | null;
  totalSales?: number | string | null;
  totalTips?: number | string | null;
  totalRefunds?: number | string | null;
  cashDifference?: number | string | null;
}

export interface PayrollRow {
  cashierId: string;
  name: string;
  shiftCount: number;
  closedCount: number;
  openCount: number;
  hours: number;
  salesHandled: number;
  tips: number;
  refundsHandled: number;
  cashDifference: number;
  firstShiftAt: string | null;
  lastShiftAt: string | null;
}

export interface PayrollTotals {
  cashierCount: number;
  shiftCount: number;
  closedCount: number;
  openCount: number;
  hours: number;
  salesHandled: number;
  tips: number;
  refundsHandled: number;
  cashDifference: number;
}

export function summarizeShifts(
  shifts?: ShiftLike[],
  options?: { from?: string | Date; to?: string | Date }
): { rows: PayrollRow[]; totals: PayrollTotals };

export const payrollCore: Readonly<{
  summarizeShifts: typeof summarizeShifts;
}>;
