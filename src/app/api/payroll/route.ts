import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { summarizeShifts } from "@/lib/payrollCore.mjs";
import { nairobiMonthStart } from "@/lib/accounting/postingCore.mjs";

export const dynamic = "force-dynamic";

/**
 * GET /api/payroll?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Payroll-ready time register for a period: per-cashier closed-shift
 * hours, shift counts, sales handled, refunds and tips (see
 * payrollCore.mjs). Aide tracks time — it does not calculate salaries or
 * payslips; export the register to your payroll provider/accountant.
 * Gated by REPORT_READ like the financial statements.
 */
export async function GET(request: NextRequest) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.REPORT_READ)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const now = new Date();
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const from = fromParam
      ? new Date(fromParam)
      : nairobiMonthStart(now);
    const to = toParam
      ? (/^\d{4}-\d{2}-\d{2}$/.test(toParam) ? new Date(`${toParam}T23:59:59.999Z`) : new Date(toParam))
      : now;
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
      return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
    }

    const [shifts, business] = await Promise.all([
      prisma.cashierShift.findMany({
        where: { businessId, openedAt: { gte: from, lte: to } },
        include: { cashier: { select: { id: true, name: true, email: true } } },
        orderBy: { openedAt: "asc" },
      }),
      prisma.business.findUnique({
        where: { id: businessId },
        select: { currency: true },
      }),
    ]);

    type ShiftRow = {
      cashierId: string;
      openedAt: Date;
      closedAt: Date | null;
      totalSales: unknown;
      totalTips: unknown;
      totalRefunds: unknown;
      cashDifference: unknown;
      cashier: { name: string | null; email: string | null } | null;
    };
    const { rows, totals } = summarizeShifts(
      shifts.map((s: ShiftRow) => ({
        cashierId: s.cashierId,
        cashierName: s.cashier?.name ?? s.cashier?.email ?? "Cashier",
        openedAt: s.openedAt.toISOString(),
        closedAt: s.closedAt ? s.closedAt.toISOString() : null,
        totalSales: s.totalSales ? Number(s.totalSales) : 0,
        totalTips: s.totalTips ? Number(s.totalTips) : 0,
        totalRefunds: s.totalRefunds ? Number(s.totalRefunds) : 0,
        cashDifference: s.cashDifference ? Number(s.cashDifference) : 0,
      })),
      { from, to }
    );

    return NextResponse.json({
      period: {
        from: from.toISOString().split("T")[0],
        to: to.toISOString().split("T")[0],
      },
      currency: business?.currency || "KES",
      rows,
      totals,
    });
  } catch (err) {
    return toAuthError(err);
  }
}
