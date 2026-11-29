import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { reconcileShift } from "@/lib/shiftMath.mjs";
import { sumDenominations } from "@/lib/tillCount.mjs";
import { recordTillCount } from "@/lib/cashOffice";

/**
 * AIDE-11: Shift detail and close.
 *
 * GET    /api/shifts/[id] — Get shift details with summary
 * PATCH  /api/shifts/[id] — Close a shift with cash count
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { businessId } = await requireBusiness(null, request);

    const shift = await prisma.cashierShift.findUnique({
      where: { id: params.id },
      include: {
        cashier: {
          select: { id: true, name: true, email: true },
        },
        sales: {
          select: {
            id: true,
            total: true,
            paymentMethod: true,
            tipAmount: true,
            createdAt: true,
          },
        },
      },
    });

    if (!shift) {
      return NextResponse.json({ error: "Shift not found" }, { status: 404 });
    }
    if (shift.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const refunds = await prisma.refund.findMany({
      where: {
        businessId,
        status: "COMPLETED",
        saleId: { in: shift.sales.map((s: { id: string }) => s.id) },
      },
      select: { refundedTotal: true, saleId: true },
    });
    const saleMethod = new Map(shift.sales.map((s: any) => [s.id, s.paymentMethod]));
    const summary = reconcileShift({
      openingCash: shift.openingCash.toFixed(4),
      sales: shift.sales.map((s: any) => ({
        total: s.total.toFixed(4),
        paymentMethod: s.paymentMethod,
        tipAmount: s.tipAmount.toFixed(4),
      })),
      refunds: refunds.map((r) => ({
        refundedTotal: r.refundedTotal.toFixed(4),
        paymentMethod: saleMethod.get(r.saleId) ?? "CASH",
      })),
      countedCash: shift.closingCash?.toFixed(4) ?? null,
    });

    return NextResponse.json({
      ...shift,
      summary: {
        totalSales: summary.totalSales,
        totalTips: summary.tips,
        cashSales: summary.cashSales,
        cashRefunds: summary.cashRefunds,
        totalRefunds: summary.totalRefunds,
        expectedCash: summary.expectedCash,
        variance: summary.variance,
        salesCount: shift.sales.length,
      },
    });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.SHIFT_CLOSE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const shift = await prisma.cashierShift.findUnique({
      where: { id: params.id },
      include: {
        sales: {
          select: {
            id: true,
            total: true,
            paymentMethod: true,
            tipAmount: true,
          },
        },
        // AIDE-11: refunds against sales in this shift reduce expected cash.
      },
    });

    if (!shift) {
      return NextResponse.json({ error: "Shift not found" }, { status: 404 });
    }
    if (shift.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (shift.status !== "OPEN") {
      return NextResponse.json(
        { error: "Only open shifts can be closed" },
        { status: 400 }
      );
    }

    const body = await request.json();
    let cashCount = body?.cashCount !== undefined && body?.cashCount !== null
      ? Number(body.cashCount)
      : null;
    if (cashCount !== null && (!Number.isFinite(cashCount) || cashCount < 0)) {
      return NextResponse.json({ error: "Invalid cashCount" }, { status: 400 });
    }

    // AIDE-13: a denomination breakdown is the authoritative physical count.
    // When supplied it replaces a bare cashCount so the close is reproducible.
    const denominations = Array.isArray(body?.denominations) ? body.denominations : null;
    if (denominations && denominations.length) {
      const countedCash = sumDenominations(denominations);
      const parsed = Number(cashCount); // cashCount may be null
      if (cashCount !== null && parsed !== Number(countedCash)) {
        return NextResponse.json(
          { error: "cashCount does not match the sum of the denominations" },
          { status: 400 }
        );
      }
      cashCount = Number(countedCash);
    }

    const tillCount = denominations && denominations.length
      ? await recordTillCount({
          shiftId: params.id,
          businessId,
          userId: user.id,
          denominations,
        })
      : null;

    // AIDE-11: refunds against this shift's sales are cash out of the drawer.
    // Only fully-processed (COMPLETED) refunds count against the till.
    const refunds = await prisma.refund.findMany({
      where: {
        businessId,
        status: "COMPLETED",
        saleId: { in: shift.sales.map((s: { id: string }) => s.id) },
      },
      select: { refundedTotal: true, saleId: true },
    });

    const saleMethod = new Map(shift.sales.map((s: any) => [s.id, s.paymentMethod]));
    const summary = reconcileShift({
      openingCash: shift.openingCash.toFixed(4),
      sales: shift.sales.map((s: any) => ({
        total: s.total.toFixed(4),
        paymentMethod: s.paymentMethod,
        tipAmount: s.tipAmount.toFixed(4),
      })),
      refunds: refunds.map((r) => ({
        refundedTotal: r.refundedTotal.toFixed(4),
        paymentMethod: saleMethod.get(r.saleId) ?? "CASH",
      })),
      countedCash: cashCount,
    });

    const pendingSaleCount = Number(body?.pendingSaleCount ?? 0);
    const warnings: string[] = [];
    if (Number.isFinite(pendingSaleCount) && pendingSaleCount > 0) {
      warnings.push(
        `${pendingSaleCount} sale(s) are still queued for sync and are not yet included in this shift's expected cash. Close again after they sync for a final variance.`
      );
    }

    const updated = await prisma.cashierShift.update({
      where: { id: params.id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        totalSales: summary.totalSales,
        totalTips: summary.tips,
        totalRefunds: summary.totalRefunds,
        expectedCash: summary.expectedCash,
        closingCash: cashCount,
        cashDifference: summary.variance,
        notes: body?.notes ? `${shift.notes || ""} ${body.notes}`.trim() : shift.notes,
      },
      include: {
        cashier: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return NextResponse.json({ ...updated, reconciliation: summary, warnings, tillCount });
  } catch (err) {
    return toAuthError(err);
  }
}
