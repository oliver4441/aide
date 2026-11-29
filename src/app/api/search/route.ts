import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { toAuthError } from "@/lib/apiAuth";
import { resolveRbacContext, hasContextPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import {
  GLOBAL_SEARCH_VERSION,
  ENTITY_META,
  SEARCH_ENTITIES,
  capRows,
  normalizeRef,
  parseExactIdentifier,
  rankResult,
  tokenize,
} from "@/lib/searchContract.mjs";

export const dynamic = "force-dynamic";

const MAX_QUERY_LENGTH = 80;
const ENTITY_LIMIT = 8;
const TOTAL_LIMIT = 40;

// Permission required for each entity type, mapped off the existing RBAC
// foundation (#62). Every result is gated server-side.
const ENTITY_PERMISSION: Record<string, Permission | null> = {
  product: Permission.PRODUCT_READ,
  customer: Permission.CUSTOMER_READ,
  supplier: Permission.SUPPLIER_READ,
  sale: Permission.SALE_READ,
  invoice: Permission.SUPPLIER_INVOICE_READ,
  purchaseOrder: Permission.PURCHASE_ORDER_READ,
  employee: Permission.EMPLOYEE_MANAGE,
  shift: Permission.SHIFT_MANAGE,
};

/** Typed accessor so `entity` from the registry always maps to a real model. */
const MODELS: Record<string, any> = {
  product: prisma.product,
  customer: prisma.customer,
  supplier: prisma.supplier,
  sale: prisma.sale,
  invoice: prisma.invoice,
  purchaseOrder: prisma.purchaseOrder,
  employee: prisma.employee,
  shift: prisma.cashierShift,
};

type Row = Record<string, any>;

/**
 * System-wide global search. Strictly tenant-scoped to the caller's business.
 * Record-level permissions (role template over coarse BusinessRole) are
 * enforced server-side per entity — client filtering is never an
 * authorization boundary.
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const q = (searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH);
    const ctx = await resolveRbacContext(searchParams.get("businessId"), request);
    const { businessId } = ctx;

    if (!q) {
      return NextResponse.json({
        version: GLOBAL_SEARCH_VERSION,
        query: "",
        businessId,
        result: {},
        total: 0,
        empty: SEARCH_ENTITIES,
      });
    }

    const exact = parseExactIdentifier(q);
    const allowedEntities = SEARCH_ENTITIES.filter((entity) => {
      const perm = ENTITY_PERMISSION[entity];
      if (!perm) return ctx.user.role === "admin";
      return hasContextPermission(ctx, perm);
    });
    const entities = exact ? [exact.entity].filter((e) => allowedEntities.includes(e)) : allowedEntities;

    const result: Record<string, Row[]> = {};
    const empty: string[] = [];
    const ci = { mode: "insensitive" as const };

    for (const entity of entities) {
      const where: any = { businessId };
      switch (entity) {
        case "product":
          where.OR = [{ name: { contains: q, ...ci } }, { sku: { contains: q, ...ci } }];
          break;
        case "customer":
          where.OR = [{ name: { contains: q, ...ci } }, { customerCode: { contains: q, ...ci } }];
          break;
        case "supplier":
          where.OR = [{ name: { contains: q, ...ci } }, { supplierCode: { contains: q, ...ci } }];
          break;
        case "sale":
          where.OR = [{ notes: { contains: q, ...ci } }, { cashier: { contains: q, ...ci } }];
          break;
        case "invoice":
          where.OR = [{ invoiceNumber: { contains: q, ...ci } }];
          break;
        case "purchaseOrder":
          where.poNumber = { contains: q, ...ci };
          break;
        case "employee":
          where.employeeId = { contains: q, ...ci };
          break;
        case "shift":
          where.OR = [{ shiftNo: { contains: q, ...ci } }, { notes: { contains: q, ...ci } }];
          break;
      }

      const rows = (await MODELS[entity].findMany({
        where,
        take: ENTITY_LIMIT * 2,
        orderBy: { createdAt: "desc" },
      })) as Row[];

      const ranked: Row[] = [];
      for (const row of rows) {
        const ref =
          row.sku ?? row.customerCode ?? row.supplierCode ?? row.employeeId
          ?? row.invoiceNumber ?? row.poNumber ?? row.shiftNo ?? row.reference ?? null;
        const displayName = row.name ?? ref ?? String(row.id);
        const haystack = [
          String(row.name ?? ""), String(row.sku ?? ""), String(row.customerCode ?? ""),
          String(row.supplierCode ?? ""), String(row.employeeId ?? ""),
          String(row.invoiceNumber ?? ""), String(row.poNumber ?? ""), String(row.shiftNo ?? ""),
          String(row.reference ?? ""), String(row.notes ?? ""), String(row.cashier ?? ""),
        ].join(" ").toLowerCase();

        const idMatch = Boolean(exact && exact.entity === entity && ref && normalizeRef(ref) === normalizeRef(exact.key));
        const tokens = tokenize(q);
        const matched = tokens.every((t) => haystack.includes(t));
        if (!idMatch && !matched) continue;

        const displayLower = String(displayName).toLowerCase();
        const qLower = q.toLowerCase();
        const nameStarts = displayLower.startsWith(qLower);
        const nameContains = displayLower.includes(qLower);

        ranked.push({
          id: row.id,
          businessId: row.businessId,
          type: entity,
          name: displayName,
          reference: ref,
          status: row.status ?? row.paymentMethod ?? null,
          createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : undefined,
          route: (ENTITY_META as any)[entity].route(row),
          score: rankResult({
            query: q,
            exact: idMatch,
            hasPrefix: false, // exact matches already get +1000; no prefix bonus on top
            startsWith: nameStarts,
            nameMatch: nameContains,
            weight: row.isActive === false ? -200 : 0,
          }),
        });
      }
      ranked.sort((a, b) => b.score - a.score);
      if (ranked.length) result[entity] = capRows(ranked, ENTITY_LIMIT);
      else empty.push(entity);
    }

    const total = Object.values(result).reduce((n, arr) => n + (arr?.length ?? 0), 0);
    return NextResponse.json({
      version: GLOBAL_SEARCH_VERSION,
      query: q,
      businessId,
      result,
      total,
      empty,
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      // Underlying DB failure — never leak query internals or auth mislabel it.
      return NextResponse.json({ error: "Search failed" }, { status: 500 });
    }
    return toAuthError(err);
  }
}
