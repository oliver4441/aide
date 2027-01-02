import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

/**
 * AIDE-AR-01: Invoice delivery log.
 *
 * GET /api/invoices/[id]/deliveries — List the per-attempt delivery log for an
 * invoice, scoped to the authenticated business. Requires INVOICE_DELIVERY_READ.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.INVOICE_DELIVERY_READ)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Tenant-scoped: never expose an invoice that belongs to another business.
    const invoice = await prisma.invoice.findUnique({
      where: { id: params.id },
      select: { id: true, businessId: true },
    });
    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }
    if (invoice.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const deliveries = await prisma.invoiceDelivery.findMany({
      where: { businessId, invoiceId: params.id },
      orderBy: { queuedAt: "desc" },
    });

    return NextResponse.json({ deliveries });
  } catch (err) {
    return toAuthError(err);
  }
}
