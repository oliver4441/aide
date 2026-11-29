import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { toAuthError } from "@/lib/apiAuth";
import { resolveRbacContext, hasContextPermission } from "@/lib/rbacGuard";
import { Permission } from "@/lib/rbac";
import {
  GLOBAL_SEARCH_VERSION,
  ENTITY_META,
  SEARCH_ENTITIES,
  capRows,
  parseExactIdentifier,
  rankResult,
  tokenize,
} from "@/lib/searchContract.mjs";

export const dynamic = "force-dynamic";

const MAX_QUERY_LENGTH = 80;
const ENTITY_LIMIT = 8;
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

function rim<T extends string | number | null>(v: T): T | null {
  if (v === null || v === undefined) return null;
  return v;
}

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
      return NextResponse.json({ version: GLOBAL_SEARCH_VERSION, query: "", businessId, result: {}, total: 0, empty: SEARCH_ENTITIES });
    }

    const exact = parseExactIdentifier(q);
    const allowedEntities = SEARCH_ENTITIES.filter((entity) => {
      const perm = ENTITY_PERMISSION[entity];
      if (!perm) return ctx.user.role === "admin";
      return hasContextPermission(ctx, perm);
    });
    const entities = exact ? [exact.entity].filter((e) => allowedEntities.includes(e)) : allowedEntities;

    const result: Record<string, unknown[]> = {};
    const empty: string[] = [];

    for (const entity of entities) {
      const tokens = tokenize(q);
      const where: any = {
        businessId,
        AND: [],
      };
      switch (entity) {
        case "product":
          where.OR = [{ name: { contains: q } }, { sku: { contains: q } }];
          break;
        case "customer":
          where.OR = [{ name: { contains: q } }, { customerCode: { contains: q } }];
          break;
        case "supplier":
          where.OR = [{ name: { contains: q } }, { supplierCode: { contains: q } }];
          break;
        case "sale":
          where.OR = [{ notes: { contains: q } }, { cashier: { contains: q } }];
          break;
        case "invoice":
          where.OR = [{ invoiceNumber: { contains: q } }];
          break;
        case "purchaseOrder":
          where.OR = [{ poNumber: { contains: q } }];
          break;
        case "employee":
          where.OR = [{ employeeId: { contains: q } }];
          break;
        case "shift":
          where.OR = [{ shiftNo: { contains: q } }, { notes: { contains: q } }];
          break;
      }
      if (where.AND.length === 0) delete where.AND;

      const client = prisma as any;
      const rows = (await client[entity].findMany({
        where,
        take: ENTITY_LIMIT * 2,
        orderBy: { createdAt: "desc" },
      })) as any[];

      const ranked: any[] = [];
      for (const row of rows) {
        const ref =
          row.sku ?? row.customerCode ?? row.supplierCode ?? row.employeeId
          ?? row.invoiceNumber ?? row.poNumber ?? row.reference ?? null;
        const displayName = row.name ?? row.customerCode ?? row.employeeId ?? row.invoiceNumber ?? row.poNumber ?? row.reference ?? String(row.id);
        const haystack = [
          String(row.name ?? ""), String(row.sku ?? ""), String(row.customerCode ?? ""),
          String(row.supplierCode ?? ""), String(row.employeeId ?? ""),
          String(row.invoiceNumber ?? ""), String(row.poNumber ?? ""),
          String(row.reference ?? ""), String(row.notes ?? ""), String(row.cashier ?? ""),
        ].join(" ").toLowerCase();

        const idMatch = Boolean(exact && exact.key === String(ref ?? "").toLowerCase());
        const matched = tokens.every((t) => haystack.includes(t));

        if (!idMatch && !matched) continue;

        const startsLower = String(displayName).toLowerCase();
        ranked.push({
          id: row.id,
          businessId: row.businessId,
          type: entity,
          name: rim(displayName),
          reference: rim(ref),
          status: rim(row.status ?? row.paymentMethod ?? null),
          createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : undefined,
          route: (ENTITY_META as any)[entity].route(row),
          score: rankResult({
            query: q,
            exact: idMatch,
            hasPrefix: Boolean(exact?.entity === entity),
            startsWith: startsLower.startsWith(q.toLowerCase()),
            nameMatch: startsLower.includes(q.toLowerCase()),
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
    return toAuthError(err);
  }
}
