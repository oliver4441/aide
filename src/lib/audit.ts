import { prisma } from "./prisma";
import { sanitizeAuditMetadata } from "./auditCore.mjs";
import { chainCanonical, hashEvent, GENESIS_PREV_HASH } from "./auditChain.mjs";

export type AuditInput = {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string | null;
  metadata?: unknown;
  actorId?: string | null;
  businessId?: string | null;
  organizationId?: string | null;
};

/**
 * The exact field set hashed into `AuditEvent.hash`. Metadata (free-form JSON)
 * is intentionally excluded — it is complementary evidence for humans, not part
 * of the integrity link. This order must never change: altering it would break
 * every stored hash. See CHAIN_CANONICAL_FIELDS in auditChain.mjs.
 */
const CANONICAL_ORDER = [
  "id",
  "action",
  "entityType",
  "entityId",
  "summary",
  "actorId",
  "businessId",
  "organizationId",
  "createdAt",
];

/** Deterministic advisory-lock key per tenant so audit writes are serialized. */
function tenantLockKey(businessId?: string | null, organizationId?: string | null): string {
  return `aide:audit:${businessId ?? ""}:${organizationId ?? ""}`;
}

/** SQLite-intolerant, portable, advisory-locked insert of one chained event. */
async function insertChained(input: AuditInput, id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, tenantLockKey(input.businessId ?? null, input.organizationId ?? null));

    // Capture the timestamp *after* taking the lock so createdAt order
    // matches insertion order. Otherwise two concurrent writers could
    // capture out-of-order timestamps and break the verified chain order.
    const createdAt = new Date();
    const canonical = chainCanonical(
      {
        id,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        summary: input.summary ?? null,
        actorId: input.actorId ?? null,
        businessId: input.businessId ?? null,
        organizationId: input.organizationId ?? null,
        createdAt,
      },
      CANONICAL_ORDER
    );

    // Atomic per-tenant append: the read of the trailing row and the insert
    // happen under an advisory xact lock so two concurrent audit writers
    // cannot share a predecessor. `desc` selects the last row in the same
    // order the verification endpoint uses (createdAt asc, id asc).
    const last = await tx.auditEvent.findFirst({
      where: {
        AND: [
          input.businessId ? { businessId: input.businessId } : { businessId: null },
          input.organizationId ? { organizationId: input.organizationId } : { organizationId: null },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { hash: true },
    });
    const prevHash = last?.hash ?? GENESIS_PREV_HASH;
    const hash = hashEvent(canonical, prevHash);

    await tx.auditEvent.create({
      data: {
        id,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        summary: input.summary ?? null,
        metadata: (sanitizeAuditMetadata(input.metadata) ?? undefined) as never,
        actorId: input.actorId ?? null,
        businessId: input.businessId ?? null,
        organizationId: input.organizationId ?? null,
        hash,
        prevHash,
        createdAt,
      },
    });
  });
}

/**
 * AIDE-19 / AIDE-03 / AIDE-ENT-06: append one chained audit event.
 *
 * Audit writes must never break the operation they describe, so failures are
 * logged and swallowed. Callers should invoke this after the primary write has
 * succeeded. There is deliberately no update/delete counterpart: the trail is
 * append-only at the application level, and every row links to its predecessor.
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    const id = `${input.action}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    await insertChained(input, id);
  } catch (err) {
    console.error("audit write failed", err);
  }
}
