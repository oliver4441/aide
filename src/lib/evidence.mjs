/**
 * AIDE-ENT-06 (phase 2): external evidence packaging.
 *
 * Builds a deterministic, self-contained and verifiable "evidence package"
 * from a tenant's audit chain. The package embeds every event's canonical
 * payload, the recomputed chain and the verification result so an external
 * auditor can re-verify integrity without database access.
 *
 * All logic here is pure and dependency-free (CommonJS-safe) so it is
 * unit-testable without Prisma or a database.
 */

import { createHash, createHmac } from "node:crypto";
import {
  chainCanonical,
  CHAIN_CANONICAL_FIELDS,
  GENESIS_PREV_HASH,
  hashEvent,
  HASH_ALGORITHM,
} from "./auditChain.mjs";

/** A "signed" package carries an HMAC over the deterministic bundle. */
export const SIGN_ALGORITHM = "hmac-sha256";

/**
 * Converts one Prisma audit row into the minimal fields the chain needs, so
 * the evidence bundle and the verification path agree on the canonical order.
 */
export function chainFieldsFor(event) {
  return {
    id: event.id,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId ?? null,
    summary: event.summary ?? null,
    actorId: event.actorId ?? null,
    businessId: event.businessId ?? null,
    organizationId: event.organizationId ?? null,
    createdAt: event.createdAt,
  };
}

/**
 * Deterministic JSON string for a bundle. Key order is fixed by an explicit
 * ownKeys list (not object insertion order) so two identical packages hash
 * identically regardless of how the object was assembled.
 */
export function deterministicJson(value, keys = Object.keys(value)) {
  const out = {};
  for (const key of keys) {
    out[key] = value[key];
  }
  return JSON.stringify(out);
}

/**
 * Builds an evidence package.
 *
 * options:
 *   - scope:  "business" | "organization" (default "business")
 *   - scopeId: the tenant id
 *   - events: ascending-ordered audit rows (id, action, entityType, entityId,
 *     summary, actorId, businessId, organizationId, createdAt)
 *   - createdBy: { id, email } optional signer label
 *   - signWith: optional secret; when given the package gets an HMAC
 *
 * Returns `{ package }` where package is a plain object (JSON-serialisable):
 *   {
 *     version: 1,
 *     scope: { scope, scopeId },
 *     generatedAt: ISODateString,
 *     createdBy: { ... } | null,
 *     totals: { events },
 *     chain: { start: genesis, end: last hash },
 *     verification: { valid, brokenAtIndex, chainRoot, total },
 *     events: [ { id, action, entityType, entityId, summary, actorId,
 *                 businessId, organizationId, createdAt, prevHash, hash } ],
 *     checksum: sha256 of the events-fold (independent of assembly order),
 *     signature: { algorithm, value } | null
 *   }
 */
export function buildEvidencePackage(options = {}) {
  const scope = options.scope ?? "business";
  const scopeId = options.scopeId ?? null;
  const events = (options.events ?? []).slice().sort((a, b) => {
    const t = (a.createdAt?.getTime?.() ?? 0) - (b.createdAt?.getTime?.() ?? 0);
    return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
  });

  // Recompute the chain so the package always carries the *verified* link even
  // if a row was altered after the fact.
  let prevHash = GENESIS_PREV_HASH;
  let brokenAtIndex = -1;
  const rows = events.map((e, index) => {
    const canonical = chainCanonical(chainFieldsFor(e), CHAIN_CANONICAL_FIELDS);
    const expectedHash = hashEvent(canonical, prevHash);
    const storedHash = e.hash ?? null;
    const linkOk = storedHash === expectedHash && storedHash !== null;
    if (!linkOk && brokenAtIndex === -1) brokenAtIndex = index;
    prevHash = storedHash ?? expectedHash;
    return {
      id: e.id,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      summary: e.summary ?? null,
      actorId: e.actorId ?? null,
      businessId: e.businessId ?? null,
      organizationId: e.organizationId ?? null,
      createdAt: e.createdAt instanceof Date ? e.createdAt.toISOString() : String(e.createdAt ?? ""),
      prevHash,
      hash: storedHash,
      verified: linkOk,
    };
  });

  const chainRoot = prevHash;
  const hashingAccumulator = createHash(HASH_ALGORITHM);
  for (const row of rows) {
    hashingAccumulator.update(row.verified ? row.hash : `unverified:${row.id}`);
  }
  const eventsFold = hashingAccumulator.digest("hex");

  const pkg = {
    version: 1,
    scope: { scope, scopeId },
    generatedAt: new Date().toISOString(),
    createdBy: options.createdBy ?? null,
    totals: { events: rows.length },
    chain: {
      start: GENESIS_PREV_HASH,
      end: chainRoot,
    },
    verification: {
      total: rows.length,
      valid: brokenAtIndex === -1,
      brokenAtIndex,
      chainRoot,
    },
    events: rows,
    checksum: eventsFold,
    signature: null,
  };

  if (options.signWith) {
    const digest = deterministicJson(pkg, [
      "version",
      "scope",
      "generatedAt",
      "createdBy",
      "totals",
      "chain",
      "verification",
      "events",
      "checksum",
    ]);
    pkg.signature = {
      algorithm: SIGN_ALGORITHM,
      value: createHmac(HASH_ALGORITHM, options.signWith).update(digest).digest("hex"),
    };
  }

  return { package: pkg, rows };
}

/**
 * Verifies an evidence package that was built by buildEvidencePackage.
 * Independent of the builder: recomputes each link from the embedded events
 * and (when a secret is provided) checks the HMAC.
 *
 * Returns { ok, valid, signatureValid, brokenAtIndex, chainRoot, errors }.
 */
export function verifyEvidencePackage(pkg, secret) {
  const errors = [];
  if (!pkg || pkg.version !== 1) {
    return { ok: false, valid: false, errors: ["unsupported package version"] };
  }

  let prevHash = GENESIS_PREV_HASH;
  let brokenAtIndex = -1;
  const rows = pkg.events ?? [];
  rows.forEach((row, index) => {
    const canonical = chainCanonical(
      {
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId ?? null,
        summary: row.summary ?? null,
        actorId: row.actorId ?? null,
        businessId: row.businessId ?? null,
        organizationId: row.organizationId ?? null,
        createdAt: row.createdAt ?? null,
      },
      CHAIN_CANONICAL_FIELDS
    );
    const expected = hashEvent(canonical, prevHash);
    const match = expected === row.hash;
    if (!match && brokenAtIndex === -1) brokenAtIndex = index;
    prevHash = row.hash ?? expected;
  });

  let signatureValid = false;
  if (pkg.signature) {
    if (secret) {
      const digest = deterministicJson(pkg, [
        "version",
        "scope",
        "generatedAt",
        "createdBy",
        "totals",
        "chain",
        "verification",
        "events",
        "checksum",
      ]);
      signatureValid =
        createHmac(HASH_ALGORITHM, secret).update(digest).digest("hex") === pkg.signature.value;
    } else {
      errors.push("signature present but no secret provided to verify");
    }
  }

  const valid = brokenAtIndex === -1;
  return {
    ok: true,
    valid,
    signatureValid,
    brokenAtIndex,
    chainRoot: prevHash,
    errors,
  };
}
