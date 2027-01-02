import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { Prisma } from "@prisma/client";
import { AccountingPostingError, reverseEntryInTx } from "@/lib/accounting/post";
import { invoiceReceiptKey } from "@/lib/accounting/invoicePostingCore.mjs";

export const dynamic = "force-dynamic";

/**
 * POST /api/invoices/[id]/payments/[paymentId]/reverse
 *
 * Reverses a receipt. The receipt row and its journal entry are kept. The
 * journal entry is reversed with a mirror entry, the invoice balance and customer
 * balance are restored, and the receipt is marked reversed. Nothing is deleted.
 *
 * Body: { reason?: string }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string; paymentId: string } }
) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    // Reversing money is stronger than taking it: same permission as refunds.
    if (!membership || !hasPermission(membership.role, Permission.REFUND_CREATE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return NextResponse.json({ error: "A reason is required to reverse a receipt" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${params.id} FOR UPDATE`;

      const invoice = await tx.invoice.findUnique({ where: { id: params.id } });
      if (!invoice || invoice.businessId !== businessId) return { error: "Invoice not found", code: 404 as const };

      const payment = await tx.paymentAllocation.findUnique({ where: { id: params.paymentId } });
      if (!payment || payment.businessId !== businessId || payment.invoiceId !== invoice.id) {
        return { error: "Receipt not found on this invoice", code: 404 as const };
      }
      if (payment.reversedAt) return { error: "Receipt is already reversed", code: 409 as const };

      const original = await tx.journalEntry.findUnique({
        where: { idempotencyKey: invoiceReceiptKey(payment.id) },
        select: { id: true, businessId: true },
      });
      if (!original || original.businessId !== businessId) {
        // Never reverse what was never posted. Post the receipt first.
        return { error: "Receipt has no journal entry to reverse; it must be posted first", code: 409 as const };
      }

      let reversal;
      try {
        reversal = await reverseEntryInTx(tx, original.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AccountingPostingError(`Reversal could not be posted: ${message}`);
      }

      // Claim the receipt atomically so two reversals cannot both succeed.
      const claimed = await tx.paymentAllocation.updateMany({
        where: { id: payment.id, reversedAt: null },
        data: {
          reversedAt: new Date(),
          reversalJournalEntryId: reversal.entryId,
          notes: `${payment.notes ? `${payment.notes} | ` : ""}Reversed: ${reason}`,
        },
      });
      // Throw, not return: a returned value would COMMIT the mirror entry above.
      if (claimed.count === 0) {
        throw new AccountingPostingError("Receipt was reversed by a concurrent request; nothing was changed");
      }

      const amount = new Prisma.Decimal(payment.amount);
      const newPaid = new Prisma.Decimal(invoice.amountPaid).sub(amount);
      if (newPaid.lt(0)) {
        throw new AccountingPostingError("Reversal would make the invoice paid amount negative");
      }
      const total = new Prisma.Decimal(invoice.total);

      let newStatus = invoice.status;
      if (invoice.status === "PAID" || invoice.status === "PARTIALLY_PAID") {
        newStatus = newPaid.lte(0) ? "ISSUED" : "PARTIALLY_PAID";
      }

      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: newPaid,
          balanceDue: Prisma.Decimal.max(total.sub(newPaid), 0),
          status: newStatus,
        },
        include: { lines: true, payments: { orderBy: { paidAt: "desc" } } },
      });

      await tx.customer.update({
        where: { id: invoice.customerId },
        data: { balance: { increment: amount } },
      });

      return {
        invoice: updatedInvoice,
        reversalEntryId: reversal.entryId,
        reversedPaymentId: payment.id,
      };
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
