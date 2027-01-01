import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { vatSummary } from "@/lib/accounting/statements";

export const dynamic = "force-dynamic";

function parseEndDate(raw: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T23:59:59.999Z`) : new Date(raw);
}

/**
 * GET /api/statements/vat?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Period VAT summary (output / input / other VAT accounts) from the
 * general ledger, with the net amount payable to (or receivable from) KRA
 * for the period. Same REPORT_READ gate as the other statements.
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
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const dateRange = from && to
      ? { from: new Date(from), to: parseEndDate(to) }
      : undefined;

    const summary = await vatSummary(businessId, dateRange);

    return NextResponse.json(summary);
  } catch (err) {
    return toAuthError(err);
  }
}
