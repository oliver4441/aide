import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { PaymentMethod, Prisma } from "@prisma/client";
import { AccountingPostingError, closedMonthsFor, ensureCoreAccounts, postEntry } from "@/lib/accounting/post";
import { nairobiPeriod } from "@/lib/accounting/postingCore.mjs";
import { buildUnappliedReceiptLines } from "@/lib/accounting/invoicePostingCore.mjs";
import { CORE_ACCOUNT_CODES, postingKeys } from "@/lib/accounting/postingCore.mjs";

/**
 * AIDE-08: General customer payment API.
 *
 * POST /api/customers/[id]/pay — Record payment against customer balance
 * (not tied to a specific invoice)
 */

export const dynamic = "force-dynamic";

/**
 * POST — Record a payment against a customer's general balance.
 *
 * Body: { amount: number, paymentMethod?: PaymentMethod, reference?: string, notes?: string }
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.CUSTOMER_UPDATE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: params.id },
    });

    if (!customer) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }

    if (customer.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    // Decimal, never float. Receipts are money: at most 4 dp, as stored.
    let amount: Prisma.Decimal;
    try {
      amount = new Prisma.Decimal(body?.amount ?? NaN);
    } catch {
      return NextResponse.json({ error: "Amount must be positive" }, { status: 400 });
    }
    if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 4) {
      return NextResponse.json(
        { error: "Amount must be positive with at most 4 decimal places" },
        { status: 400 }
      );
    }

    const paymentMethod = (body?.paymentMethod as PaymentMethod) || PaymentMethod.CASH;
    if (!Object.values(PaymentMethod).includes(paymentMethod)) {
      return NextResponse.json({ error: "Invalid payment method" }, { status: 400 });
    }

    await ensureCoreAccounts(businessId);

    // This route has no closed-period approval hold yet, so a payment dated in a
    // closed month is refused before any write. Payments are dated now (open month).
    const closed = await closedMonthsFor(businessId);
    const paidMonth = nairobiPeriod(new Date());
    const paidKey = `${paidMonth.year}-${String(paidMonth.month).padStart(2, "0")}`;
    if (closed.has(paidKey)) {
      return NextResponse.json(
        { error: `Customer payment rejected: period ${paidKey} is closed` },
        { status: 422 }
      );
    }

    // Record payment, post it, and update the customer balance atomically.
    const result = await prisma.$transaction(async (tx) => {
      const freshCustomer = await tx.customer.findUnique({ where: { id: params.id } });
      if (!freshCustomer || freshCustomer.businessId !== businessId) {
        throw new Error("Customer not found");
      }

      const payment = await tx.paymentAllocation.create({
        data: {
          businessId,
          customerId: params.id,
          amount,
          paymentMethod,
          reference: body?.reference?.trim() || null,
          notes: body?.notes?.trim() || null,
        },
      });

      // Not tied to an invoice, so no revenue is recognised. Held as a customer
      // deposit until it is applied to an invoice.
      try {
        const accounts = await tx.account.findMany({
          where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] }, isActive: true },
          select: { code: true },
        });
        const lines = buildUnappliedReceiptLines({
          amount: amount.toString(),
          paymentMethod,
          availableCodes: new Set(accounts.map((a) => a.code)),
        });
        await postEntry({
          businessId,
          description: `Customer receipt — ${freshCustomer.name}`,
          sourceType: "customer_receipt",
          sourceId: payment.id,
          idempotencyKey: postingKeys.customerReceipt(payment.id),
          postings: lines.map((l) => ({
            account: l.account,
            amount: l.amount,
            side: l.side as "debit" | "credit",
            description: l.description,
          })),
          date: payment.paidAt,
          tx,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AccountingPostingError(`Customer receipt could not be posted: ${message}`);
      }

      const updatedCustomer = await tx.customer.update({
        where: { id: params.id },
        data: {
          balance: {
            decrement: amount,
          },
        },
      });

      return { payment, customer: updatedCustomer };
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AccountingPostingError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return toAuthError(err);
  }
}
