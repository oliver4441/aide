import { NextRequest } from "next/server";
import { PaymentMethod, Prisma, StockMovementType } from "@prisma/client";
import { prisma } from "./prisma";
import {
  assertPermission,
  ForbiddenError,
  resolveRbacContext,
  UnauthorizedError,
  type RbacContext,
} from "./rbacGuard";
import { Permission } from "./rbac";
import { recordAudit } from "./audit";
import { postEntry, postSale, seedChartOfAccounts } from "./accounting/post";
import { CORE_ACCOUNT_CODES, postingKeys } from "./accounting/postingCore.mjs";
import {
  splitInvoiceReceipt,
  buildInvoiceReceiptLines,
  buildUnappliedReceiptLines,
  invoiceReceiptKey,
} from "./accounting/invoicePostingCore.mjs";
import { recordSaleMovements } from "./inventoryLedger";
import { resolveConflict } from "./conflicts";
import { isAssignableShift } from "./shiftGuard";
import { versionedError, versionedJson } from "./platformApi";
import {
  API_VERSION,
  evaluateOperation,
  hasVersionConflict,
  isBranchWithinScope,
  normalizeOperations,
  OPERATION_PERMISSIONS,
  operationDigest,
  verifyOperationDigest,
} from "./platformSyncCore.mjs";

type Tx = Prisma.TransactionClient;

type SyncEnvelope = {
  operationId: string;
  entity: string;
  entityId: string;
  action: string;
  payload: Record<string, unknown>;
  clientTimestamp?: string | null;
  expectedVersion?: string | number | null;
  digest?: string | null;
};

type ApplyOutcome = {
  result: Record<string, unknown>;
  conflict?: {
    entityType: string;
    entityId: string;
    clientData: Record<string, unknown>;
    serverData: Record<string, unknown>;
    reason: string;
  };
};

type OperationResult = {
  operationId: string;
  entity: string;
  entityId: string;
  action: string;
  status: "SYNCHRONIZED" | "CONFLICT" | "FAILED" | "REJECTED";
  duplicate?: boolean;
  result?: Record<string, unknown>;
  conflict?: ApplyOutcome["conflict"];
  error?: string;
};

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
}

function finite(value: unknown, fallback: number, label: string): number {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`Invalid ${label}`);
  return n;
}

function integer(value: unknown, fallback: number, label: string): number {
  const n = finite(value, fallback, label);
  if (!Number.isInteger(n)) throw new Error(`Invalid ${label}`);
  return n;
}

function decimal(value: number): string {
  return new Prisma.Decimal(value).toFixed(4);
}

function text(value: unknown, max = 500): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
}

function mapPaymentMethod(raw: unknown): PaymentMethod {
  const value = String(raw ?? "CASH").toUpperCase() === "MPESA" ? "MOBILE_MONEY" : String(raw ?? "CASH").toUpperCase();
  if (!Object.values(PaymentMethod).includes(value as PaymentMethod)) {
    throw new Error(`Invalid paymentMethod: ${value}`);
  }
  return value as PaymentMethod;
}

const EXPENSE_ACCOUNTS: Record<string, string> = {
  RENT: "5200",
  UTILITIES: "5300",
  WAGES: "5100",
  SALARIES: "5100",
  TRANSPORT: "5400",
  RESTOCKING: "5001",
  COGS: "5001",
  "COST OF GOODS": "5001",
  DEPRECIATION: "5500",
  OTHER: "5900",
};

/** Resolve the expense account from the Android/web category. */
export function expenseAccountCode(category: string): string {
  return EXPENSE_ACCOUNTS[String(category ?? "").toUpperCase()] ?? "5900";
}

/**
 * POST /api/v1/sync — authoritative, idempotent multi-platform operation queue.
 *
 * Every operation carries a client-generated UUID `operationId`. The
 * `SyncOperation` ledger row (unique on businessId + operationId) is written
 * in the SAME database transaction as the business mutation and its general
 * ledger posting, so a retry after a lost response is a safe no-op and
 * accounting entries are created exactly once.
 */
export async function handlePlatformSync(request: NextRequest, rawBody: unknown) {
  try {
    const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<string, unknown>;
    const parsed = normalizeOperations(body);
    if (!parsed.ok) return versionedError(String(parsed.error ?? "Invalid sync payload"), 400);

    const ctx = await resolveRbacContext((body.businessId as string | undefined) ?? null, request);
    const branchId = body.branchId as string | undefined;
    if (!isBranchWithinScope(branchId, ctx.businessIds)) {
      return versionedError("Branch is outside your access scope", 403);
    }

    const operations = parsed.operations as SyncEnvelope[];
    const results: OperationResult[] = [];
    const bodyDeviceId = text(body.deviceId, 100);
    const bodyPlatform = text(body.platform, 40);

    for (const op of operations) {
      const key = `${op.entity}:${op.action}`;
      const requiredPermission = (OPERATION_PERMISSIONS as Record<string, string>)[key] as Permission | undefined;
      const envelopeForDigest = {
        operationId: op.operationId,
        businessId: ctx.businessId,
        entity: op.entity,
        entityId: op.entityId,
        action: op.action,
        payload: op.payload,
      };
      if (!verifyOperationDigest(envelopeForDigest, op.digest ?? null)) {
        results.push({
          operationId: op.operationId,
          entity: op.entity,
          entityId: op.entityId,
          action: op.action,
          status: "REJECTED",
          error: "Operation digest mismatch",
        });
        await auditRejection(ctx, op, "digest-mismatch");
        continue;
      }

      let permissionOk = false;
      try {
        if (requiredPermission) assertPermission(ctx, requiredPermission);
        permissionOk = true;
      } catch {
        permissionOk = false;
      }
      if (!permissionOk) {
        results.push({
          operationId: op.operationId,
          entity: op.entity,
          entityId: op.entityId,
          action: op.action,
          status: "REJECTED",
          error: `Missing permission ${requiredPermission ?? key}`,
        });
        await auditRejection(ctx, op, "permission-denied");
        continue;
      }

      try {
        const existing = await prisma.syncOperation.findUnique({
          where: { businessId_operationId: { businessId: ctx.businessId, operationId: op.operationId } },
          select: { status: true, result: true, digest: true, error: true },
        });
        const decision = evaluateOperation(existing, envelopeForDigest, ctx.businessId);

        if (decision.decision === "DUPLICATE") {
          results.push({
            operationId: op.operationId,
            entity: op.entity,
            entityId: op.entityId,
            action: op.action,
            status: "SYNCHRONIZED",
            duplicate: true,
            result: (decision.result as Record<string, unknown>) ?? {},
          });
          continue;
        }
        if (decision.decision === "REJECTED" || decision.decision === "CONFLICT") {
          results.push({
            operationId: op.operationId,
            entity: op.entity,
            entityId: op.entityId,
            action: op.action,
            status: decision.decision === "CONFLICT" ? "CONFLICT" : "REJECTED",
            result: (decision.result as Record<string, unknown>) ?? undefined,
            error: decision.decision === "REJECTED" ? String(decision.reason) : undefined,
          });
          continue;
        }

        // Seed COA outside the transaction when needed (seedChartOfAccounts
        // uses its own prisma client). Safe to call repeatedly.
        if (op.entity === "sale" || op.entity === "expense") {
          const count = await prisma.account.count({ where: { businessId: ctx.businessId } });
          if (count === 0) await seedChartOfAccounts(ctx.businessId);
        }

        const outcome = await prisma.$transaction(async (tx) => {
          const applied = await applyEntity(tx, ctx, op);
          const ledgerStatus = applied.conflict ? "CONFLICT" : "APPLIED";
          const ledgerResult = applied.conflict
            ? { reason: applied.conflict.reason, entityType: applied.conflict.entityType, entityId: applied.conflict.entityId }
            : applied.result;

          if (applied.conflict) {
            await tx.syncConflict.create({
              data: {
                businessId: ctx.businessId,
                entityType: applied.conflict.entityType,
                entityId: applied.conflict.entityId,
                clientData: applied.conflict.clientData as never,
                serverData: applied.conflict.serverData as never,
                resolution: "manual-review",
                status: "PENDING_OWNER",
              },
            });
          }

          await tx.syncOperation.create({
            data: {
              businessId: ctx.businessId,
              operationId: op.operationId,
              userId: ctx.user.id,
              deviceId: bodyDeviceId,
              platform: bodyPlatform,
              entity: op.entity,
              entityId: op.entityId,
              action: op.action,
              digest: operationDigest(envelopeForDigest),
              payload: op.payload as never,
              status: ledgerStatus,
              result: ledgerResult as never,
            },
          });
          return applied;
        }, { timeout: 25_000, maxWait: 10_000 });

        if (outcome.conflict) {
          results.push({
            operationId: op.operationId,
            entity: op.entity,
            entityId: op.entityId,
            action: op.action,
            status: "CONFLICT",
            conflict: outcome.conflict,
            error: "Conflicting edit requires explicit resolution",
          });
          void recordAudit({
            action: "sync.operation.conflict",
            entityType: op.entity,
            entityId: op.entityId,
            summary: `Sync conflict on ${op.entity} ${op.entityId}`,
            metadata: { operationId: op.operationId, reason: outcome.conflict.reason },
            actorId: ctx.user.id,
            businessId: ctx.businessId,
          });
        } else {
          results.push({
            operationId: op.operationId,
            entity: op.entity,
            entityId: op.entityId,
            action: op.action,
            status: "SYNCHRONIZED",
            result: outcome.result,
          });
          void recordAudit({
            action: "sync.operation.applied",
            entityType: op.entity,
            entityId: op.entityId,
            summary: `Applied ${op.action} on ${op.entity}`,
            metadata: { operationId: op.operationId, deviceId: bodyDeviceId, platform: bodyPlatform },
            actorId: ctx.user.id,
            businessId: ctx.businessId,
          });
        }
      } catch (err) {
        // Concurrent duplicate submission won the unique constraint race.
        if (isUniqueViolation(err)) {
          const winner = await prisma.syncOperation.findUnique({
            where: { businessId_operationId: { businessId: ctx.businessId, operationId: op.operationId } },
            select: { status: true, result: true, error: true },
          });
          if (winner) {
            results.push({
              operationId: op.operationId,
              entity: op.entity,
              entityId: op.entityId,
              action: op.action,
              status: winner.status === "APPLIED" ? "SYNCHRONIZED" : winner.status === "CONFLICT" ? "CONFLICT" : "FAILED",
              duplicate: winner.status === "APPLIED",
              result: (winner.result as Record<string, unknown>) ?? undefined,
              error: winner.status === "APPLIED" ? undefined : winner.error ?? undefined,
            });
            continue;
          }
        }
        const message = err instanceof Error ? err.message.slice(0, 240) : "Operation failed";
        try {
          await prisma.syncOperation.upsert({
            where: { businessId_operationId: { businessId: ctx.businessId, operationId: op.operationId } },
            create: {
              businessId: ctx.businessId,
              operationId: op.operationId,
              userId: ctx.user.id,
              deviceId: bodyDeviceId,
              platform: bodyPlatform,
              entity: op.entity,
              entityId: op.entityId,
              action: op.action,
              digest: operationDigest(envelopeForDigest),
              payload: op.payload as never,
              status: "FAILED",
              error: message,
            },
            update: { status: "FAILED", error: message, attempts: { increment: 1 } },
          });
        } catch {
          // Ledger write failure must not mask the original error.
        }
        results.push({
          operationId: op.operationId,
          entity: op.entity,
          entityId: op.entityId,
          action: op.action,
          status: "FAILED",
          error: message,
        });
        void recordAudit({
          action: "sync.operation.failed",
          entityType: op.entity,
          entityId: op.entityId,
          summary: `Sync operation failed on ${op.entity}`,
          metadata: { operationId: op.operationId, error: message },
          actorId: ctx.user.id,
          businessId: ctx.businessId,
        });
      }
    }

    const synced = results.filter((r) => r.status === "SYNCHRONIZED").length;
    const conflicts = results.filter((r) => r.status === "CONFLICT");
    const failed = results.filter((r) => r.status === "FAILED" || r.status === "REJECTED");

    return versionedJson({
      apiVersion: API_VERSION,
      businessId: ctx.businessId,
      results,
      summary: { total: results.length, synced, conflicts: conflicts.length, failed: failed.length },
      lastSync: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) return versionedError(err.message, 401);
    if (err instanceof ForbiddenError) return versionedError(err.message, 403);
    const message = err instanceof Error ? err.message : "Sync failed";
    return versionedError(message, 500);
  }
}

async function auditRejection(ctx: RbacContext, op: SyncEnvelope, reason: string) {
  void recordAudit({
    action: "sync.operation.rejected",
    entityType: op.entity,
    entityId: op.entityId,
    summary: `Rejected sync operation on ${op.entity}`,
    metadata: { operationId: op.operationId, reason },
    actorId: ctx.user.id,
    businessId: ctx.businessId,
  });
}

async function applyEntity(tx: Tx, ctx: RbacContext, op: SyncEnvelope): Promise<ApplyOutcome> {
  const { businessId } = ctx;
  const key = `${op.entity}:${op.action}`;
  const p = op.payload;

  switch (key) {
    case "sale:create":
      return applySale(tx, businessId, ctx.user.id, op);
    case "product:create":
    case "product:update":
    case "product:delete":
      return applyProduct(tx, businessId, op);
    case "category:create":
    case "category:update":
    case "category:delete":
      return applyCategory(tx, businessId, op);
    case "customer:create":
    case "customer:update":
    case "customer:delete":
      return applyCustomer(tx, businessId, op);
    case "supplier:create":
    case "supplier:update":
    case "supplier:delete":
      return applySupplier(tx, businessId, op);
    case "invoice:create":
      return applyInvoice(tx, businessId, op);
    case "payment:create":
      return applyPayment(tx, businessId, op);
    case "expense:create":
      return applyExpense(tx, businessId, op);
    case "stock_movement:create":
      return applyStockMovement(tx, businessId, op);
    case "activity:create":
      return applyActivity(tx, ctx, op);
    default:
      throw new Error(`Unsupported sync operation: ${key}`);
  }
}

async function applySale(tx: Tx, businessId: string, userId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const existing = await tx.sale.findUnique({ where: { id: op.entityId }, select: { id: true, businessId: true } });
  if (existing) {
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    return { result: { id: existing.id, alreadyExists: true, accountingPosted: true } };
  }

  const saleData = (op.payload.sale && typeof op.payload.sale === "object" ? op.payload.sale : op.payload) as Record<string, unknown>;
  const items = Array.isArray(op.payload.items) ? (op.payload.items as Record<string, unknown>[]) : [];
  if (items.length === 0) throw new Error("Sale must have at least one item");
  if (items.length > 500) throw new Error("Too many sale items");

  const total = finite(saleData.total, NaN, "sale total");
  const cost = finite(saleData.cost ?? 0, 0, "sale cost");
  const profit = finite(saleData.profit ?? total - cost, total - cost, "sale profit");
  const paid = finite(saleData.paid ?? total, total, "sale paid");
  const change = finite(saleData.change ?? Math.max(0, paid - total), Math.max(0, paid - total), "sale change");
  const tax = finite(saleData.tax ?? 0, 0, "sale tax");
  const taxRate = finite(saleData.taxRate ?? 0, 0, "sale taxRate");
  if ([total, cost, profit, paid, change, tax, taxRate].some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error("Invalid sale monetary totals");
  }
  const paymentMethod = mapPaymentMethod(saleData.paymentMethod);

  for (const item of items) {
    const qty = integer(item.quantity, NaN, "item quantity");
    const price = finite(item.price, NaN, "item price");
    const itemCost = finite(item.cost ?? 0, 0, "item cost");
    if (!text(item.name, 200) || qty <= 0 || qty > 100000 || price < 0 || itemCost < 0) {
      throw new Error("Invalid sale item");
    }
  }

  // Pre-flight stock check BEFORE any write: an oversell must not create a sale,
  // move stock or post to the ledger. It is returned as a CONFLICT for explicit
  // resolution instead.
  const requiredByProduct = new Map<string, number>();
  for (const item of items) {
    if (!item.productId) continue;
    const pid = String(item.productId);
    requiredByProduct.set(pid, (requiredByProduct.get(pid) ?? 0) + Number(item.quantity));
  }
  for (const [pid, needed] of Array.from(requiredByProduct.entries())) {
    const product = await tx.product.findUnique({ where: { id: pid } });
    if (!product || product.businessId !== businessId) throw new Error("Product does not belong to business");
    if (product.isService) continue;
    if (product.quantity < needed) {
      return {
        result: { status: "manual-review" },
        conflict: {
          entityType: "product",
          entityId: pid,
          clientData: { requested: needed, saleId: op.entityId },
          serverData: { quantity: product.quantity },
          reason: "stock-oversell",
        },
      };
    }
  }

  let shiftId: string | null = null;
  if (typeof saleData.shiftId === "string" && saleData.shiftId) {
    shiftId = (await isAssignableShift(businessId, userId, saleData.shiftId)) ? saleData.shiftId : null;
  }

  const sale = await tx.sale.create({
    data: {
      id: op.entityId,
      total: decimal(total),
      cost: decimal(cost),
      profit: decimal(profit),
      paid: decimal(paid),
      change: decimal(change),
      tax: decimal(tax),
      taxRate: decimal(taxRate),
      paymentMethod,
      notes: text(saleData.notes, 1000),
      cashier: text(saleData.cashier, 120),
      cashierUserId: userId,
      shiftId,
      businessId,
    },
  });

  const movementItems: Array<{ productId: string; quantity: number; cost: number; isService: boolean }> = [];
  const movementsByProduct = new Map<string, Array<{ delta: number; timestamp: string }>>();
  for (const item of items) {
    let validProductId: string | null = null;
    if (item.productId) {
      const product = await tx.product.findUnique({
        where: { id: String(item.productId) },
        select: { id: true, businessId: true, isService: true },
      });
      if (!product || product.businessId !== businessId) throw new Error("Product does not belong to business");
      validProductId = product.id;
      movementItems.push({
        productId: product.id,
        quantity: Number(item.quantity),
        cost: Number(item.cost ?? 0),
        isService: product.isService,
      });
      const list = movementsByProduct.get(product.id) ?? [];
      list.push({ delta: -Number(item.quantity), timestamp: String(saleData.createdAt ?? new Date().toISOString()) });
      movementsByProduct.set(product.id, list);
    }
    await tx.saleItem.create({
      data: {
        id: typeof item.id === "string" && item.id ? item.id : undefined,
        name: String(item.name).trim().slice(0, 200),
        quantity: Number(item.quantity),
        price: decimal(Number(item.price)),
        cost: decimal(Number(item.cost ?? 0)),
        saleId: sale.id,
        productId: validProductId,
      },
    });
  }

  await recordSaleMovements(tx, { businessId, saleId: sale.id, items: movementItems });

  // Stock sufficiency was verified above, before any write.
  for (const [productId, movements] of Array.from(movementsByProduct.entries())) {
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product || product.isService) continue;
    await tx.product.update({
      where: { id: productId },
      data: { quantity: { decrement: movements.reduce((sum, m) => sum + Math.abs(m.delta), 0) } },
    });
  }

  // Exactly-once GL posting: postSale uses postEntry inside the SAME
  // transaction as the SyncOperation APPLIED ledger row.
  const entry = await postSale({
    businessId,
    saleId: sale.id,
    total,
    cost,
    tax,
    paymentMethod,
    date: new Date(),
    tx,
  });
  return {
    result: { id: sale.id, accountingPosted: true, entryNumber: entry.entryNumber },
  };
}

async function applyProduct(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const existing = await tx.product.findUnique({ where: { id: op.entityId } });
  if (op.action === "delete") {
    if (!existing) return { result: { id: op.entityId, deleted: true, idempotent: true } };
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    await tx.product.update({ where: { id: op.entityId }, data: { isActive: false } });
    return { result: { id: op.entityId, deleted: true } };
  }

  if (op.action === "update" && existing) {
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    if (hasVersionConflict(op.expectedVersion, existing.updatedAt)) {
      return {
        result: { status: "manual-review" },
        conflict: {
          entityType: "product",
          entityId: op.entityId,
          clientData: p,
          serverData: existing as unknown as Record<string, unknown>,
          reason: "concurrent-edit",
        },
      };
    }
    const clientData = { ...p, updatedAt: op.clientTimestamp ?? new Date().toISOString(), deviceId: text(op.payload.deviceId, 100) ?? "" };
    const resolution = resolveConflict({
      entityType: "product",
      entityId: op.entityId,
      clientData,
      serverData: { ...existing, deviceId: "" },
    });
    if (resolution.resolution === "server-wins") {
      return { result: { id: op.entityId, resolution: "server-wins" } };
    }
    const buyingPrice = finite(p.buyingPrice, Number(existing.buyingPrice), "buyingPrice");
    const sellingPrice = finite(p.sellingPrice, Number(existing.sellingPrice), "sellingPrice");
    const quantity = integer(p.quantity, existing.quantity, "quantity");
    const lowStock = integer(p.lowStock, existing.lowStock, "lowStock");
    if (buyingPrice < 0 || sellingPrice < 0 || lowStock < 0) throw new Error("Invalid product numbers");
    await assertCategory(tx, p.categoryId, businessId, existing.categoryId);
    await tx.product.update({
      where: { id: op.entityId },
      data: {
        name: text(p.name, 200) ?? existing.name,
        sku: p.sku !== undefined ? (text(p.sku, 80) || null) : existing.sku,
        buyingPrice: decimal(buyingPrice),
        sellingPrice: decimal(sellingPrice),
        quantity,
        lowStock,
        isService: typeof p.isService === "boolean" ? p.isService : existing.isService,
        isActive: typeof p.isActive === "boolean" ? p.isActive : existing.isActive,
        categoryId: p.categoryId !== undefined ? ((text(p.categoryId, 160) as string | null) ?? null) : existing.categoryId,
        imageUrl: p.imageUrl !== undefined ? (text(p.imageUrl, 200000) || null) : existing.imageUrl,
      },
    });
    return { result: { id: op.entityId, updated: true } };
  }

  const name = text(p.name, 200);
  if (!name) throw new Error("Product name is required");
  const buyingPrice = finite(p.buyingPrice ?? 0, 0, "buyingPrice");
  const sellingPrice = finite(p.sellingPrice ?? 0, 0, "sellingPrice");
  const quantity = integer(p.quantity ?? 0, 0, "quantity");
  const lowStock = integer(p.lowStock ?? 5, 5, "lowStock");
  if (buyingPrice < 0 || sellingPrice < 0 || quantity < 0 || lowStock < 0) throw new Error("Invalid product values");
  await assertCategory(tx, p.categoryId, businessId, null);
  await tx.product.create({
    data: {
      id: op.entityId,
      name,
      sku: text(p.sku, 80),
      buyingPrice: decimal(buyingPrice),
      sellingPrice: decimal(sellingPrice),
      quantity,
      lowStock,
      isService: Boolean(p.isService),
      isActive: typeof p.isActive === "boolean" ? p.isActive : true,
      categoryId: text(p.categoryId, 160),
      imageUrl: text(p.imageUrl, 200000),
      businessId,
    },
  });
  return { result: { id: op.entityId, created: true } };
}

async function assertCategory(tx: Tx, categoryId: unknown, businessId: string, fallback: string | null) {
  if (categoryId === undefined || categoryId === null || categoryId === "") return fallback;
  const cat = await tx.category.findFirst({ where: { id: String(categoryId), businessId }, select: { id: true } });
  if (!cat) throw new Error("Category not found in this business");
  return cat.id;
}

async function applyCategory(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const existing = await tx.category.findUnique({ where: { id: op.entityId } });
  if (op.action === "delete") {
    if (!existing) return { result: { id: op.entityId, deleted: true, idempotent: true } };
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    await tx.category.delete({ where: { id: op.entityId } });
    return { result: { id: op.entityId, deleted: true } };
  }
  const name = text(p.name, 120);
  if (!name) throw new Error("Category name is required");
  const sortOrder = integer(p.sortOrder ?? 0, 0, "sortOrder");
  if (existing) {
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    if (hasVersionConflict(op.expectedVersion, existing.createdAt)) {
      return {
        result: { status: "manual-review" },
        conflict: {
          entityType: "category",
          entityId: op.entityId,
          clientData: p,
          serverData: existing as unknown as Record<string, unknown>,
          reason: "concurrent-edit",
        },
      };
    }
    await tx.category.update({ where: { id: op.entityId }, data: { name, sortOrder } });
    return { result: { id: op.entityId, updated: true } };
  }
  await tx.category.create({ data: { id: op.entityId, name, sortOrder, businessId } });
  return { result: { id: op.entityId, created: true } };
}

async function applyCustomer(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const existing = await tx.customer.findUnique({ where: { id: op.entityId } });
  if (op.action === "delete") {
    if (!existing) return { result: { id: op.entityId, deleted: true, idempotent: true } };
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    await tx.customer.update({ where: { id: op.entityId }, data: { isActive: false } });
    return { result: { id: op.entityId, deleted: true } };
  }
  const name = text(p.name, 200);
  if (!name) throw new Error("Customer name is required");
  if (existing) {
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    if (hasVersionConflict(op.expectedVersion, existing.updatedAt)) {
      return {
        result: { status: "manual-review" },
        conflict: {
          entityType: "customer",
          entityId: op.entityId,
          clientData: p,
          serverData: existing as unknown as Record<string, unknown>,
          reason: "concurrent-edit",
        },
      };
    }
    await tx.customer.update({
      where: { id: op.entityId },
      data: {
        name,
        phone: p.phone !== undefined ? text(p.phone, 60) : existing.phone,
        email: p.email !== undefined ? text(p.email, 200) : existing.email,
        address: p.address !== undefined ? text(p.address, 300) : existing.address,
        notes: p.notes !== undefined ? text(p.notes, 1000) : existing.notes,
        isActive: typeof p.isActive === "boolean" ? p.isActive : existing.isActive,
      },
    });
    return { result: { id: op.entityId, updated: true } };
  }
  const customerCode = text(p.customerCode, 60) ?? `CUST-${op.entityId.slice(0, 8).toUpperCase()}`;
  await tx.customer.create({
    data: {
      id: op.entityId,
      customerCode,
      name,
      phone: text(p.phone, 60),
      email: text(p.email, 200),
      address: text(p.address, 300),
      city: text(p.city, 120),
      notes: text(p.notes, 1000),
      creditLimit: decimal(finite(p.creditLimit ?? 0, 0, "creditLimit")),
      businessId,
    },
  });
  return { result: { id: op.entityId, created: true, customerCode } };
}

async function applySupplier(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const existing = await tx.supplier.findUnique({ where: { id: op.entityId } });
  if (op.action === "delete") {
    if (!existing) return { result: { id: op.entityId, deleted: true, idempotent: true } };
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    await tx.supplier.update({ where: { id: op.entityId }, data: { isActive: false } });
    return { result: { id: op.entityId, deleted: true } };
  }
  const name = text(p.name, 200);
  if (!name) throw new Error("Supplier name is required");
  if (existing) {
    if (existing.businessId !== businessId) throw new Error("Forbidden");
    if (hasVersionConflict(op.expectedVersion, existing.updatedAt)) {
      return {
        result: { status: "manual-review" },
        conflict: {
          entityType: "supplier",
          entityId: op.entityId,
          clientData: p,
          serverData: existing as unknown as Record<string, unknown>,
          reason: "concurrent-edit",
        },
      };
    }
    await tx.supplier.update({
      where: { id: op.entityId },
      data: {
        name,
        contactName: p.contactName !== undefined ? text(p.contactName, 200) : existing.contactName,
        phone: p.phone !== undefined ? text(p.phone, 60) : existing.phone,
        email: p.email !== undefined ? text(p.email, 200) : existing.email,
        notes: p.notes !== undefined ? text(p.notes, 1000) : existing.notes,
        isActive: typeof p.isActive === "boolean" ? p.isActive : existing.isActive,
      },
    });
    return { result: { id: op.entityId, updated: true } };
  }
  const supplierCode = text(p.supplierCode, 60) ?? `SUP-${op.entityId.slice(0, 8).toUpperCase()}`;
  await tx.supplier.create({
    data: {
      id: op.entityId,
      supplierCode,
      name,
      contactName: text(p.contactName, 200),
      phone: text(p.phone, 60),
      email: text(p.email, 200),
      address: text(p.address, 300),
      city: text(p.city, 120),
      taxId: text(p.taxId, 80),
      notes: text(p.notes, 1000),
      paymentTerms: integer(p.paymentTerms ?? 30, 30, "paymentTerms"),
      businessId,
    },
  });
  return { result: { id: op.entityId, created: true, supplierCode } };
}

async function applyInvoice(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const customerId = text(p.customerId, 160);
  if (!customerId) throw new Error("customerId is required");
  const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true, businessId: true } });
  if (!customer || customer.businessId !== businessId) throw new Error("Customer does not belong to business");

  const lines = Array.isArray(p.lines) ? (p.lines as Record<string, unknown>[]) : [];
  if (lines.length === 0) throw new Error("Invoice must have at least one line");
  let subtotal = 0;
  for (const line of lines) {
    const qty = finite(line.quantity ?? 1, 1, "line quantity");
    const unitPrice = finite(line.unitPrice, NaN, "line unitPrice");
    if (qty <= 0 || unitPrice < 0) throw new Error("Invalid invoice line");
    subtotal += qty * unitPrice;
  }
  const tax = finite(p.tax ?? 0, 0, "invoice tax");
  const total = finite(p.total ?? subtotal + tax, subtotal + tax, "invoice total");
  if (tax < 0 || total < 0) throw new Error("Invalid invoice totals");

  const year = new Date().getFullYear();
  const latest = await tx.invoice.findFirst({
    where: { businessId, invoiceNumber: { startsWith: `INV-${year}-` } },
    orderBy: { invoiceNumber: "desc" },
    select: { invoiceNumber: true },
  });
  const seq = latest ? Number(latest.invoiceNumber.split("-").pop()) + 1 : 1;
  const invoiceNumber = text(p.invoiceNumber, 60) ?? `INV-${year}-${String(seq).padStart(4, "0")}`;

  const invoice = await tx.invoice.create({
    data: {
      id: op.entityId,
      invoiceNumber,
      issueDate: new Date(),
      dueDate: p.dueDate ? new Date(String(p.dueDate)) : new Date(Date.now() + 30 * 86400_000),
      status: "ISSUED",
      subtotal: decimal(subtotal),
      tax: decimal(tax),
      total: decimal(total),
      balanceDue: decimal(total),
      notes: text(p.notes, 1000),
      businessId,
      customerId,
      lines: {
        create: lines.map((l) => {
          const amount = finite(l.quantity ?? 1, 1, "line quantity") * finite(l.unitPrice, NaN, "line unitPrice");
          return {
            description: text(l.description, 300) ?? "Item",
            quantity: decimal(finite(l.quantity ?? 1, 1, "line quantity")),
            unitPrice: decimal(finite(l.unitPrice, NaN, "line unitPrice")),
            amount: decimal(amount),
          };
        }),
      },
    },
  });
  await tx.customer.update({ where: { id: customerId }, data: { balance: { increment: decimal(total) } } });
  return { result: { id: invoice.id, invoiceNumber: invoice.invoiceNumber, total: decimal(total) } };
}

async function applyPayment(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const customerId = text(p.customerId, 160);
  if (!customerId) throw new Error("customerId is required");
  const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true, businessId: true } });
  if (!customer || customer.businessId !== businessId) throw new Error("Customer does not belong to business");
  const amount = finite(p.amount, NaN, "payment amount");
  if (amount <= 0) throw new Error("Payment amount must be positive");
  const paymentMethod = mapPaymentMethod(p.paymentMethod);
  const invoiceId = text(p.invoiceId, 160);
  if (invoiceId) {
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { businessId: true, customerId: true } });
    if (!invoice || invoice.businessId !== businessId || invoice.customerId !== customerId) {
      throw new Error("Invoice does not belong to customer in this business");
    }
  }

  // Load the invoice before any write: status guard, and the balance the
  // receipt is split against. The same cash-basis rules as POST /api/invoices/[id]/pay.
  const invoice = invoiceId
    ? await tx.invoice.findUnique({
        where: { id: invoiceId },
        select: { id: true, businessId: true, invoiceNumber: true, total: true, tax: true, amountPaid: true, status: true },
      })
    : null;
  if (invoice && (invoice.status === "PAID" || invoice.status === "CANCELLED" || invoice.status === "WRITTEN_OFF")) {
    throw new Error("Cannot pay this invoice");
  }

  const accounts = await tx.account.findMany({
    where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] }, isActive: true },
    select: { code: true },
  });
  const availableCodes = new Set(accounts.map((a) => a.code));

  const allocation = await tx.paymentAllocation.create({
    data: {
      id: op.entityId,
      amount: decimal(amount),
      paymentMethod,
      reference: text(p.reference, 120),
      notes: text(p.notes, 1000),
      paidAt: p.paidAt ? new Date(String(p.paidAt)) : new Date(),
      businessId,
      customerId,
      invoiceId,
    },
  });

  // Every receipt posts in this transaction. A posting failure (unbalanced, missing
  // account, overpayment) rolls back the allocation, the balances, and the operation.
  try {
    const lines = invoice
      ? buildInvoiceReceiptLines({
          split: splitInvoiceReceipt({
            total: invoice.total.toString(),
            tax: invoice.tax.toString(),
            priorPaid: invoice.amountPaid.toString(),
            receipt: decimal(amount),
          }),
          paymentMethod,
          availableCodes,
        })
      : buildUnappliedReceiptLines({ amount: decimal(amount), paymentMethod, availableCodes });
    await postEntry({
      businessId,
      description: invoice ? `Invoice ${invoice.invoiceNumber} receipt` : "Customer receipt",
      sourceType: invoice ? "invoice_payment" : "customer_receipt",
      sourceId: allocation.id,
      idempotencyKey: invoice ? invoiceReceiptKey(allocation.id) : postingKeys.customerReceipt(allocation.id),
      postings: lines.map((l) => ({
        account: l.account,
        amount: l.amount,
        side: l.side as "debit" | "credit",
        description: l.description,
      })),
      date: allocation.paidAt,
      tx,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Receipt could not be posted: ${message}`);
  }

  await tx.customer.update({ where: { id: customerId }, data: { balance: { decrement: decimal(amount) } } });
  if (invoice) {
    const newPaid = new Prisma.Decimal(invoice.amountPaid).add(decimal(amount));
    const total = new Prisma.Decimal(invoice.total);
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid: newPaid,
        balanceDue: Prisma.Decimal.max(total.sub(newPaid), 0),
        status: newPaid.gte(total) ? "PAID" : "PARTIALLY_PAID",
      },
    });
  }
  return { result: { id: allocation.id, amount: decimal(amount), posted: true } };
}

/** Expenses are posted to the chart of accounts — never a parallel ledger. */
async function applyExpense(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const amount = finite(p.amount, NaN, "expense amount");
  if (amount <= 0) throw new Error("Expense amount must be positive");
  const category = text(p.category, 80) ?? "OTHER";
  const description = text(p.description, 300) ?? `Expense: ${category}`;
  const paymentMethod = mapPaymentMethod(p.paymentMethod);
  const creditCode = paymentMethod === "MOBILE_MONEY" ? "1010" : "1000";
  const debitCode = expenseAccountCode(category);
  const entry = await postEntry({
    businessId,
    description,
    sourceType: "expense",
    sourceId: op.entityId,
    date: new Date(),
    tx,
    postings: [
      { account: debitCode, amount: decimal(amount), side: "debit", description: category },
      { account: creditCode, amount: decimal(amount), side: "credit", description: paymentMethod },
    ],
  });
  return { result: { id: op.entityId, accountingPosted: true, entryNumber: entry.entryNumber } };
}

async function applyStockMovement(tx: Tx, businessId: string, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const productId = text(p.productId, 160);
  if (!productId) throw new Error("productId is required");
  const product = await tx.product.findUnique({ where: { id: productId }, select: { id: true, businessId: true, quantity: true, isService: true } });
  if (!product || product.businessId !== businessId) throw new Error("Product does not belong to business");
  if (product.isService) throw new Error("Service items do not track stock");
  const delta = integer(p.quantityDelta, NaN, "quantityDelta");
  if (delta === 0) throw new Error("quantityDelta must not be zero");
  const typeRaw = String(p.type ?? "ADJUSTMENT").toUpperCase();
  if (!Object.values(StockMovementType).includes(typeRaw as StockMovementType)) {
    throw new Error(`Invalid stock movement type: ${typeRaw}`);
  }
  const nextQty = product.quantity + delta;
  if (nextQty < 0) {
    return {
      result: { status: "manual-review" },
      conflict: {
        entityType: "product",
        entityId: productId,
        clientData: { quantity: nextQty, quantityDelta: delta },
        serverData: { quantity: product.quantity },
        reason: "stock-oversell",
      },
    };
  }
  const movement = await tx.stockMovement.create({
    data: {
      businessId,
      type: typeRaw as StockMovementType,
      quantityDelta: delta,
      unitCost: decimal(finite(p.unitCost ?? 0, 0, "unitCost")),
      reference: text(p.reference, 120) ?? `sync:${op.operationId}`,
      notes: text(p.notes, 1000),
      productId,
    },
  });
  await tx.product.update({ where: { id: productId }, data: { quantity: nextQty } });
  return { result: { id: movement.id, quantity: nextQty } };
}

async function applyActivity(tx: Tx, ctx: RbacContext, op: SyncEnvelope): Promise<ApplyOutcome> {
  const p = op.payload;
  const customerId = text(p.customerId, 160);
  if (customerId) {
    const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { businessId: true } });
    if (!customer || customer.businessId !== ctx.businessId) throw new Error("Customer does not belong to business");
  }
  const subject = text(p.subject, 300);
  if (!subject) throw new Error("Activity subject is required");
  const type = text(p.type, 40) ?? "NOTE";
  const activity = await tx.crmActivity.create({
    data: {
      id: op.entityId,
      businessId: ctx.businessId,
      customerId,
      type,
      subject,
      notes: text(p.notes, 2000),
      occurredAt: p.occurredAt ? new Date(String(p.occurredAt)) : new Date(),
      createdBy: ctx.user.id,
      syncOperationId: op.operationId,
    },
  });
  return { result: { id: activity.id, type, subject } };
}
