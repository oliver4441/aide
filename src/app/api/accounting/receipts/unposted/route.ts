import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { Prisma } from "@prisma/client";
import { AccountingPostingError, closedMonthsFor, ensureCoreAccounts, postEntry } from "@/lib/accounting/post";
import { splitInvoiceReceipt, buildInvoiceReceiptLines, buildUnappliedReceiptLines, invoiceReceiptKey } from "@/lib/accounting/invoicePostingCore.mjs";
import { CORE_ACCOUNT_CODES, postingKeys } from "@/lib/accounting/postingCore.mjs";
import { routeLedgerEvent, nairobiDay } from "@/lib/accounting/closedPeriodPolicy.mjs";
import { loadClosedPeriodPolicy } from "@/lib/accounting/closedPeriodConfig";

export const dynamic = "force-dynamic";

/**
 * Receipts recorded before cash-basis posting went live have no journal entry.
 *
 * GET  plan: read-only. Each unposted receipt with the routing decision it would get.
 * POST apply: posts ONLY receipts whose period is open (POST_EVENT_DATE), on their
 *             original date. Closed-period and approval cases are returned as
 *             "manual" and are never posted automatically.
 *
 * Invoices that have deposit applications are always "manual". Their VAT split
 * depends on the order of every application, which cannot be reproduced here.
 */

type Plan = {
  paymentId: string;
  kind: "INVOICE_RECEIPT" | "CUSTOMER_RECEIPT";
  invoiceId: string | null;
  amount: string;
  paidAt: Date;
  decision: string;
  reasonCode: string | null;
  approvalAction: string | null;
  reason: string;
  applicable: boolean;
};

async function buildPlan(businessId: string): Promise<Plan[]> {
  const receipts = await prisma.paymentAllocation.findMany({
    where: { businessId, reversedAt: null },
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
    select: { id: true, amount: true, paidAt: true, invoiceId: true },
  });
  const keyOf = (r: { id: string; invoiceId: string | null }) =>
    r.invoiceId ? invoiceReceiptKey(r.id) : postingKeys.customerReceipt(r.id);
  const posted = await prisma.journalEntry.findMany({
    where: { businessId, idempotencyKey: { in: receipts.map(keyOf) } },
    select: { idempotencyKey: true },
  });
  const postedKeys = new Set(posted.map((p) => p.idempotencyKey));
  const unposted = receipts.filter((r) => !postedKeys.has(keyOf(r)));

  const invoiceIds = Array.from(new Set(unposted.map((r) => r.invoiceId).filter((x): x is string => !!x)));
  const invoicesWithDeposits = new Set(
    (
      await prisma.depositApplication.findMany({
        where: { businessId, invoiceId: { in: invoiceIds } },
        select: { invoiceId: true },
        distinct: ["invoiceId"],
      })
    ).map((d) => d.invoiceId)
  );

  const closed = await closedMonthsFor(businessId);
  const policy = await loadClosedPeriodPolicy(businessId);
  const now = new Date();

  return unposted.map((r) => {
    const kind = r.invoiceId ? "INVOICE_RECEIPT" : "CUSTOMER_RECEIPT";
    if (r.invoiceId && invoicesWithDeposits.has(r.invoiceId)) {
      return {
        paymentId: r.id, kind, invoiceId: r.invoiceId, amount: r.amount.toString(), paidAt: r.paidAt,
        decision: "MANUAL", reasonCode: null, approvalAction: null, applicable: false,
        reason: "invoice has deposit applications; VAT ordering must be reviewed by hand",
      };
    }
    const sameDay = nairobiDay(r.paidAt) === nairobiDay(now);
    const route = routeLedgerEvent({
      kind: sameDay ? "ONLINE" : "BACKDATED_INVOICE",
      eventDate: r.paidAt,
      now,
      amountKes: r.amount.toString(),
      isPeriodClosed: (m: string) => closed.has(m),
      policy,
    });
    const applicable = route.decision === "POST_EVENT_DATE";
    return {
      paymentId: r.id,
      kind,
      invoiceId: r.invoiceId,
      amount: r.amount.toString(),
      paidAt: r.paidAt,
      decision: applicable ? "POST_EVENT_DATE" : "MANUAL",
      reasonCode: route.reasonCode ?? null,
      approvalAction: route.approvalAction ?? null,
      reason: applicable ? "period is open; post on the original date" : `${route.decision}: ${route.reason}`,
      applicable,
    };
  });
}

async function requireRole(request: NextRequest, permission: Permission) {
  const { user, businessId } = await requireBusiness(null, request);
  const membership = await prisma.businessMembership.findUnique({
    where: { userId_businessId: { userId: user.id, businessId } },
    select: { role: true },
  });
  if (!membership || !hasPermission(membership.role, permission)) return null;
  return { user, businessId };
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireRole(request, Permission.JOURNAL_READ);
    if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const plan = await buildPlan(ctx.businessId);
    return NextResponse.json({
      total: plan.length,
      applicable: plan.filter((p) => p.applicable).length,
      manual: plan.filter((p) => !p.applicable).length,
      plan,
    });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(request, Permission.JOURNAL_CREATE);
    if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const { businessId } = ctx;

    await ensureCoreAccounts(businessId);
    const plan = await buildPlan(businessId);
    const applicable = plan.filter((p) => p.applicable);
    const results: Array<{ paymentId: string; status: "POSTED" | "FAILED"; error?: string }> = [];

    for (const item of applicable) {
      try {
        await prisma.$transaction(async (tx) => {
          const accounts = await tx.account.findMany({
            where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] }, isActive: true },
            select: { code: true },
          });
          const availableCodes = new Set(accounts.map((a) => a.code));

          if (item.kind === "CUSTOMER_RECEIPT") {
            const receipt = await tx.paymentAllocation.findUnique({ where: { id: item.paymentId } });
            if (!receipt || receipt.businessId !== businessId) throw new Error("Receipt not found");
            const lines = buildUnappliedReceiptLines({
              amount: receipt.amount.toString(),
              paymentMethod: receipt.paymentMethod,
              availableCodes,
            });
            await postEntry({
              businessId,
              description: "Customer receipt (backfilled)",
              sourceType: "customer_receipt",
              sourceId: receipt.id,
              idempotencyKey: postingKeys.customerReceipt(receipt.id),
              postings: lines.map((l) => ({ account: l.account, amount: l.amount, side: l.side as "debit" | "credit", description: l.description })),
              date: receipt.paidAt,
              tx,
            });
            return;
          }

          const receipt = await tx.paymentAllocation.findUnique({ where: { id: item.paymentId } });
          if (!receipt || receipt.businessId !== businessId || !receipt.invoiceId) throw new Error("Receipt not found");
          const invoice = await tx.invoice.findUnique({ where: { id: receipt.invoiceId } });
          if (!invoice || invoice.businessId !== businessId) throw new Error("Invoice not found");

          // Cumulative VAT needs the amount received before this receipt, in
          // the same order the receipts were recorded. Reversed receipts are excluded.
          const earlier = await tx.paymentAllocation.aggregate({
            where: {
              businessId,
              invoiceId: invoice.id,
              reversedAt: null,
              OR: [
                { paidAt: { lt: receipt.paidAt } },
                { paidAt: receipt.paidAt, id: { lt: receipt.id } },
              ],
            },
            _sum: { amount: true },
          });
          const split = splitInvoiceReceipt({
            total: invoice.total.toString(),
            tax: invoice.tax.toString(),
            priorPaid: new Prisma.Decimal(earlier._sum.amount ?? 0).toString(),
            receipt: receipt.amount.toString(),
          });
          const lines = buildInvoiceReceiptLines({ split, paymentMethod: receipt.paymentMethod, availableCodes });
          await postEntry({
            businessId,
            description: `Invoice ${invoice.invoiceNumber} receipt (backfilled)`,
            sourceType: "invoice_payment",
            sourceId: receipt.id,
            idempotencyKey: invoiceReceiptKey(receipt.id),
            postings: lines.map((l) => ({ account: l.account, amount: l.amount, side: l.side as "debit" | "credit", description: l.description })),
            date: receipt.paidAt,
            tx,
          });
        });
        results.push({ paymentId: item.paymentId, status: "POSTED" });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results.push({ paymentId: item.paymentId, status: "FAILED", error: message });
      }
    }

    return NextResponse.json({
      attempted: applicable.length,
      posted: results.filter((r) => r.status === "POSTED").length,
      failed: results.filter((r) => r.status === "FAILED").length,
      manual: plan.filter((p) => !p.applicable),
      results,
    });
  } catch (err) {
    if (err instanceof AccountingPostingError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return toAuthError(err);
  }
}
