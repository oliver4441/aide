import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { Prisma } from "@prisma/client";
import { AccountingPostingError, ensureCoreAccounts, postEntry } from "@/lib/accounting/post";
import { splitInvoiceReceipt, buildDepositApplicationLines } from "@/lib/accounting/invoicePostingCore.mjs";
import { CORE_ACCOUNT_CODES, postingKeys } from "@/lib/accounting/postingCore.mjs";

export const dynamic = "force-dynamic";

/**
 * POST /api/invoices/[id]/apply-deposit
 *
 * Applies part or all of an unapplied customer receipt to this invoice. Releases
 * Customer Deposits (2200) and recognises revenue and VAT on the cash-basis split.
 * The customer balance was already reduced when the receipt was recorded, so it
 * is not changed again here.
 *
 * Body: { receiptId: string, amount: number|string }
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

    const body = await request.json();
    const receiptId = typeof body?.receiptId === "string" ? body.receiptId : "";
    if (!receiptId) return NextResponse.json({ error: "receiptId is required" }, { status: 400 });

    let amount: Prisma.Decimal;
    try {
      amount = new Prisma.Decimal(body?.amount ?? NaN);
    } catch {
      return NextResponse.json({ error: "Amount must be positive" }, { status: 400 });
    }
    if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 4) {
      return NextResponse.json({ error: "Amount must be positive with at most 4 decimal places" }, { status: 400 });
    }

    await ensureCoreAccounts(businessId);

    const result = await prisma.$transaction(async (tx) => {
      // Serialise on the invoice and the customer, so two applications cannot
      // both consume the same deposit.
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${params.id} FOR UPDATE`;

      const invoice = await tx.invoice.findUnique({ where: { id: params.id } });
      if (!invoice || invoice.businessId !== businessId) return { error: "Invoice not found", code: 404 as const };
      if (invoice.status === "PAID" || invoice.status === "CANCELLED" || invoice.status === "WRITTEN_OFF") {
        return { error: "Cannot apply a deposit to this invoice", code: 409 as const };
      }

      await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${invoice.customerId} FOR UPDATE`;

      const outstanding = new Prisma.Decimal(invoice.total).sub(invoice.amountPaid);
      if (amount.gt(outstanding)) {
        return { error: `Amount exceeds the balance due of ${outstanding.toFixed(2)}`, code: 409 as const };
      }

      const receipt = await tx.paymentAllocation.findUnique({ where: { id: receiptId } });
      if (
        !receipt ||
        receipt.businessId !== businessId ||
        receipt.customerId !== invoice.customerId ||
        receipt.invoiceId !== null ||
        receipt.reversedAt
      ) {
        return { error: "Deposit receipt not found for this customer", code: 404 as const };
      }

      const applied = await tx.depositApplication.aggregate({
        where: { receiptId: receipt.id, businessId },
        _sum: { amount: true },
      });
      const available = new Prisma.Decimal(receipt.amount).sub(applied._sum.amount ?? 0);
      if (amount.gt(available)) {
        return { error: `Only ${available.toFixed(4)} is available on this receipt`, code: 409 as const };
      }

      const application = await tx.depositApplication.create({
        data: {
          businessId,
          receiptId: receipt.id,
          invoiceId: invoice.id,
          amount,
          createdById: user.id,
        },
      });

      try {
        const accounts = await tx.account.findMany({
          where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] }, isActive: true },
          select: { code: true },
        });
        const split = splitInvoiceReceipt({
          total: invoice.total.toString(),
          tax: invoice.tax.toString(),
          priorPaid: invoice.amountPaid.toString(),
          receipt: amount.toString(),
        });
        const lines = buildDepositApplicationLines({
          split,
          availableCodes: new Set(accounts.map((a) => a.code)),
        });
        const entry = await postEntry({
          businessId,
          description: `Deposit applied to invoice ${invoice.invoiceNumber}`,
          sourceType: "deposit_application",
          sourceId: application.id,
          idempotencyKey: postingKeys.depositApplication(application.id),
          postings: lines.map((l) => ({
            account: l.account,
            amount: l.amount,
            side: l.side as "debit" | "credit",
            description: l.description,
          })),
          tx,
        });
        await tx.depositApplication.update({
          where: { id: application.id },
          data: { journalEntryId: entry.entryId },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AccountingPostingError(`Deposit application could not be posted: ${message}`);
      }

      const newPaid = new Prisma.Decimal(invoice.amountPaid).add(amount);
      const newBalance = outstanding.sub(amount);
      const newStatus = newBalance.lte(0) ? "PAID" : "PARTIALLY_PAID";

      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: newPaid,
          balanceDue: Prisma.Decimal.max(newBalance, 0),
          status: newStatus,
        },
        include: { lines: true, payments: { orderBy: { paidAt: "desc" } } },
      });

      return { invoice: updatedInvoice, applicationId: application.id };
    });

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.code });
    }
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AccountingPostingError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return toAuthError(err);
  }
}
