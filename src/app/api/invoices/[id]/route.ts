import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { InvoiceStatus, PaymentMethod, Prisma } from "@prisma/client";
import { AccountingPostingError, closedMonthsFor, ensureCoreAccounts, postEntry } from "@/lib/accounting/post";
import { splitInvoiceReceipt, buildInvoiceReceiptLines, invoiceReceiptKey } from "@/lib/accounting/invoicePostingCore.mjs";
import { CORE_ACCOUNT_CODES } from "@/lib/accounting/postingCore.mjs";
import { routeLedgerEvent, nairobiDay } from "@/lib/accounting/closedPeriodPolicy.mjs";
import { loadClosedPeriodPolicy, ensureClosedPeriodApprovalPolicies } from "@/lib/accounting/closedPeriodConfig";
import { gateRequest, approvalResponse } from "@/lib/approvalReplay";

/**
 * AIDE-08: Invoice detail and payment operations.
 *
 * GET    /api/invoices/[id]       Get invoice details
 * PATCH  /api/invoices/[id]       Update status (PAID and CANCELLED-with-receipts are refused)
 * POST   /api/invoices/[id]/pay   Record a receipt (cash basis; posts to the GL)
 */

export const dynamic = "force-dynamic";

/**
 * GET: invoice details with customer and line items.
 */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.CUSTOMER_READ)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id: params.id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            address: true,
            city: true,
            balance: true,
          },
        },
        lines: true,
        payments: {
          orderBy: { paidAt: "desc" },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    if (invoice.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return NextResponse.json(invoice);
  } catch (err) {
    return toAuthError(err);
  }
}

/**
 * PATCH: update invoice status or notes.
 *
 * Body: { status?: InvoiceStatus, notes?: string }
 */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.CUSTOMER_UPDATE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id: params.id },
    });

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    if (invoice.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const updateData: any = {};

    if (body?.status !== undefined) {
      const status = body.status as InvoiceStatus;
      if (!Object.values(InvoiceStatus).includes(status)) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      // Cash-basis revenue is posted only when a receipt is recorded. Marking an
      // invoice PAID here would create revenue-free state with no journal entry.
      if (status === InvoiceStatus.PAID) {
        return NextResponse.json(
          { error: "Record a payment to mark an invoice paid; status cannot be set directly" },
          { status: 409 }
        );
      }
      // Cancelling with receipts would leave posted revenue behind an invoice that
      // no longer exists. Reverse the receipts first.
      if (status === InvoiceStatus.CANCELLED && new Prisma.Decimal(invoice.amountPaid).gt(0)) {
        return NextResponse.json(
          { error: "Reverse the receipts on this invoice before cancelling it" },
          { status: 409 }
        );
      }
      updateData.status = status;
    }

    if (body?.notes !== undefined) {
      updateData.notes = body.notes?.trim() || null;
    }

    const updated = await prisma.invoice.update({
      where: { id: params.id },
      data: updateData,
      include: {
        customer: {
          select: { id: true, name: true, phone: true, email: true },
        },
        lines: true,
      },
    });

    return NextResponse.json(updated);
  } catch (err) {
    return toAuthError(err);
  }
}

/** Parse an optional receivedOn (YYYY-MM-DD or ISO timestamp). Null when absent. */
function parseReceivedOn(value: unknown, now: Date): Date | null | "invalid" | "future" {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return "invalid";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00+03:00`) // noon Nairobi on that day
    : new Date(value);
  if (Number.isNaN(parsed.getTime())) return "invalid";
  if (parsed.getTime() > now.getTime() + 24 * 60 * 60 * 1000) return "future";
  return parsed;
}

/**
 * POST: record a receipt against an invoice (cash basis).
 *
 * Body: { amount, paymentMethod?, reference?, notes?, receivedOn? }
 *
 * receivedOn back-dates the receipt. If its period is closed, closed-period
 * routing decides: post now, require approval (returns 202, nothing written
 * until approved), or reject (422).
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

    const invoice = await prisma.invoice.findUnique({
      where: { id: params.id },
      include: { customer: true },
    });

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    if (invoice.businessId !== businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (invoice.status === "PAID" || invoice.status === "CANCELLED" || invoice.status === "WRITTEN_OFF") {
      return NextResponse.json({ error: "Cannot pay this invoice" }, { status: 409 });
    }

    const body = await request.json();
    // Decimal, never float: a payment must be positive, at most 4 dp, and is
    // capped at the outstanding balance below.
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

    const now = new Date();
    const receivedOn = parseReceivedOn(body?.receivedOn, now);
    if (receivedOn === "invalid") {
      return NextResponse.json({ error: "Invalid receivedOn date" }, { status: 400 });
    }
    if (receivedOn === "future") {
      return NextResponse.json({ error: "receivedOn cannot be in the future" }, { status: 400 });
    }
    const eventDate = receivedOn ?? now;

    // Closed-period routing. A receipt on today's Nairobi date is an online event;
    // anything earlier is back-dated.
    const sameDay = nairobiDay(eventDate) === nairobiDay(now);
    const closed = await closedMonthsFor(businessId);
    const route = routeLedgerEvent({
      kind: sameDay ? "ONLINE" : "BACKDATED_INVOICE",
      eventDate,
      now,
      amountKes: amount.toString(),
      isPeriodClosed: (month) => closed.has(month),
      policy: await loadClosedPeriodPolicy(businessId),
    });

    if (route.decision === "REJECT") {
      return NextResponse.json({ error: `Receipt rejected: ${route.reason}` }, { status: 422 });
    }

    if (route.decision === "REQUIRE_APPROVAL") {
      // A replayed request has already been approved, so post it now.
    // Safe to trust: apiAuth verifies this header against NEXTAUTH_SECRET and rejects
    // an invalid token before this line runs, so only a real approval replay sets it.
      const isApprovedReplay = Boolean(request.headers.get("x-aide-replay"));
      if (!isApprovedReplay) {
        await ensureClosedPeriodApprovalPolicies(businessId);
        const approval = await gateRequest(request, body, {
          businessId,
          userId: user.id,
          actionType: route.approvalAction as never,
          resourceType: "invoice_receipt",
          resourceId: `${invoice.id}:${eventDate.toISOString()}:${amount.toString()}`,
          amount: Number(amount.toString()),
          params: { id: params.id },
        });
        if (!approval) {
          // No policy means no approval. Refuse rather than post unapproved.
          return NextResponse.json({ error: "Closed-period approval policy is missing" }, { status: 409 });
        }
        return approvalResponse(approval);
      }
    }

    const postDate = route.decision === "POST_EVENT_DATE" ? eventDate : now;
    const reasonCode = route.reasonCode ?? null;

    // Chart must exist before the transaction so posting never seeds inside it.
    await ensureCoreAccounts(businessId);

    // Use transaction with fresh invoice read to prevent double-payment races
    const outcome = await prisma.$transaction(async (tx) => {
      // Lock the invoice row so concurrent payments serialise. Without the lock
      // two requests could read the same balance and both apply it.
      await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${params.id} FOR UPDATE`;

      const freshInvoice = await tx.invoice.findUnique({
        where: { id: params.id },
      });
      if (!freshInvoice) return { error: "Invoice not found", code: 404 as const };
      if (freshInvoice.businessId !== businessId) return { error: "Forbidden", code: 403 as const };
      if (
        freshInvoice.status === "PAID" ||
        freshInvoice.status === "CANCELLED" ||
        freshInvoice.status === "WRITTEN_OFF"
      ) {
        return { error: "Cannot pay this invoice", code: 409 as const };
      }

      const outstanding = new Prisma.Decimal(freshInvoice.total).sub(freshInvoice.amountPaid);
      if (amount.gt(outstanding)) {
        return {
          error: `Payment exceeds the balance due of ${outstanding.toFixed(2)}`,
          code: 409 as const,
        };
      }

      const payment = await tx.paymentAllocation.create({
        data: {
          businessId,
          customerId: freshInvoice.customerId,
          invoiceId: params.id,
          amount,
          paymentMethod,
          reference: body?.reference?.trim() || null,
          notes: body?.notes?.trim() || null,
          paidAt: eventDate,
        },
      });

      // Cash-basis posting: the receipt is the revenue event. It commits or rolls
      // back with the payment row, so a payment can never persist unposted.
      try {
        const accounts = await tx.account.findMany({
          where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] }, isActive: true },
          select: { code: true },
        });
        const split = splitInvoiceReceipt({
          total: freshInvoice.total.toString(),
          tax: freshInvoice.tax.toString(),
          priorPaid: freshInvoice.amountPaid.toString(),
          receipt: amount.toString(),
        });
        const receiptLines = buildInvoiceReceiptLines({
          split,
          paymentMethod,
          availableCodes: new Set(accounts.map((a) => a.code)),
        });
        await postEntry({
          businessId,
          description: `Invoice ${freshInvoice.invoiceNumber} receipt`,
          sourceType: "invoice_payment",
          sourceId: payment.id,
          idempotencyKey: invoiceReceiptKey(payment.id),
          postings: receiptLines.map((l) => ({
            account: l.account,
            amount: l.amount,
            side: l.side as "debit" | "credit",
            description: l.description,
          })),
          date: postDate,
          eventDate: eventDate.getTime() !== postDate.getTime() ? eventDate : undefined,
          reasonCode: reasonCode ?? undefined,
          tx,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AccountingPostingError(`Receipt for ${freshInvoice.invoiceNumber} could not be posted: ${message}`);
      }

      const newAmountPaid = new Prisma.Decimal(freshInvoice.amountPaid).add(amount);
      const newBalanceDue = outstanding.sub(amount);

      let newStatus: InvoiceStatus = freshInvoice.status;
      if (newBalanceDue.lte(0)) {
        newStatus = InvoiceStatus.PAID;
      } else if (newAmountPaid.gt(0)) {
        newStatus = InvoiceStatus.PARTIALLY_PAID;
      }

      const updatedInvoice = await tx.invoice.update({
        where: { id: params.id },
        data: {
          amountPaid: newAmountPaid,
          balanceDue: Prisma.Decimal.max(newBalanceDue, 0),
          status: newStatus,
        },
        include: {
          customer: {
            select: { id: true, name: true, phone: true, email: true },
          },
          lines: true,
          payments: { orderBy: { paidAt: "desc" } },
        },
      });

      await tx.customer.update({
        where: { id: freshInvoice.customerId },
        data: {
          balance: {
            decrement: amount,
          },
        },
      });

      return { invoice: updatedInvoice, payment };
    });

    if ("error" in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.code });
    }

    return NextResponse.json({ ...outcome, routing: { decision: route.decision, reasonCode } });
  } catch (err) {
    if (err instanceof AccountingPostingError) {
      // The transaction rolled back, so no payment and no balance change persisted.
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return toAuthError(err);
  }
}
