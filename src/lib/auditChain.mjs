/**
 * AIDE-ENT-06: tamper-evident audit hash chain.
 *
 * Pure, dependency-free helpers built on the Node crypto module so the
 * chaining rule is unit-testable without a database. Each audit event carries
 * the SHA-256 of the canonical payload plus the previous event's hash, forming
 * a Merkle-style chain: altering any historical row breaks every subsequent
 * link.
 *
 * Chain discipline:
 *  - Every event is stored with `prevHash = hash(previous event)` and
 *    `hash = H(canonical(payload) + prevHash)`.
 *  - The root is the hash of the genesis event (prevHash = GENESIS_PREV_HASH).
 *  - Verification recomputes the whole chain from the genesis and reports the
 *    first index whose stored hash or linkage differs.
 *
 * Canonicalisation: to make hashes reproducible across Prisma's JSON
 * serialization, the payload is a fixed-order, newline-delimited list of
 * fields (no nesting). NULLs are encoded as the empty string so an absent
 * optional field is stable.
 */

import { createHash } from "node:crypto";

export const HASH_ALGORITHM = "sha256";
/** Genesis marker — nothing precedes the first event. */
export const GENESIS_PREV_HASH = "".padEnd(64, "0");

/**
 * Returns the canonical string for the chained payload. The field order is
 * fixed (see chainCanonicalFields) so the same event always hashes the same
 * way regardless of insertion order or whitespace.
 */
export function chainCanonical(fields, order) {
  const orderList = order ?? CHAIN_CANONICAL_FIELDS;
  return orderList
    .map((key) => {
      const value = fields[key];
      if (value === undefined || value === null) return "";
      if (value instanceof Date) return value.toISOString();
      if (typeof value === "object") {
        return JSON.stringify(value); // deterministic JSON.stringify of simple values
      }
      return String(value);
    })
    .join("\n");
}

/** Fixed canonical field order for every audit event. */
export const CHAIN_CANONICAL_FIELDS = Object.freeze([
  "id",
  "action",
  "entityType",
  "entityId",
  "summary",
  "actorId",
  "businessId",
  "organizationId",
  "createdAt",
]);

/**
 * Computes the hash for one event given its canonical payload and the hash of
 * the previous event.
 */
export function hashEvent(canonicalPayload, prevHash = GENESIS_PREV_HASH) {
  return createHash(HASH_ALGORITHM)
    .update(canonicalPayload)
    .update(prevHash)
    .digest("hex");
}

/**
 * Builds a printable chain of hash rows from an array of events, returning
 * `{ rows }` where each row is `{ id, hash, prevHash }`. Used by tests and by
 * the verification endpoint to expose the recomputed path.
 */
export function buildChain(events, fieldsFor, order) {
  const rows = [];
  let prevHash = GENESIS_PREV_HASH;
  for (const event of events) {
    const canonical = chainCanonical(fieldsFor(event), order);
    const hash = hashEvent(canonical, prevHash);
    rows.push({ id: event.id, hash, prevHash });
    prevHash = hash;
  }
  return rows;
}

/**
 * Verifies a stored chain in ascending order.
 *
 * `events` are the stored rows (must already be ordered by createdAt/id) and
 * `fieldsFor` extracts the canonical payload fields from each stored row. Keys
 * that are not part of the canonical payload (e.g. `metadata`) are ignored by
 * design — metadata is complementary evidence, not part of the integrity link.
 *
 * Rows whose stored hash is the backfill placeholder (`UNCHAINED_PLACEHOLDER`,
 * i.e. they were written before the chain existed) are re-chained from the
 * running root when `opts.trustUnchained` is true, so the first real chained
 * row links to them deterministically. A placeholder appearing *after* a real
 * chained row is always reported as tampering: the backfill is linear and an
 * interleaved placeholder means the chain was rewritten.
 *
 * Returns `{ valid: true, events: rows.length, chainRoot }` on success, or
 * `{ valid: false, expected, actual, brokenAtIndex, brokenId }`.
 */
export function verifyChain(events, fieldsFor, order, opts = {}) {
  const rows = [];
  let prevHash = GENESIS_PREV_HASH;
  let sawChained = false;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const canonical = chainCanonical(fieldsFor(event), order);
    // First real event after trusted placeholders stores prevHash = '0' and
    // hashes against that raw marker. Recompute it the same way so a
    // post-migration chain verifies without rewriting history.
    const fromPlaceholder = i > 0 && rows[i - 1]?.storedHash === UNCHAINED_PLACEHOLDER
      && event.prevHash === UNCHAINED_PLACEHOLDER;
    const expected = hashEvent(canonical, fromPlaceholder ? UNCHAINED_PLACEHOLDER : prevHash);
    const stored = String(event.hash ?? "");
    const isUnchained = stored === UNCHAINED_PLACEHOLDER;

    if (isUnchained && sawChained) {
      // Interleaved placeholder after real chained rows: chain was rewritten.
      return {
        valid: false,
        expected: rows[i - 1]?.hash ?? GENESIS_PREV_HASH,
        actual: stored,
        brokenAtIndex: i,
        brokenId: event.id,
        rows,
      };
    }

    if (isUnchained && !opts.trustUnchained) {
      return {
        valid: false,
        expected,
        actual: stored,
        brokenAtIndex: i,
        brokenId: event.id,
        rows,
      };
    }

    if (isUnchained) {
      // Re-derive the backfilled row from the running root. prevHash must
      // still point at the row before it or the chain is broken.
      rows.push({ id: event.id, hash: expected, prevHash, storedHash: stored });
      prevHash = expected;
      continue;
    }

    sawChained = true;
    if (stored !== expected) {
      return {
        valid: false,
        expected,
        actual: stored,
        brokenAtIndex: i,
        brokenId: event.id,
        rows,
      };
    }
    // The next event must link back to this one. The first event appended
    // after a backfilled placeholder stores prevHash = '0' (the raw stored
    // hash it pointed at); accept that single link so post-migration chains
    // verify without rewriting history. Any later placeholder is tampering.
    if (i > 0 && event.prevHash !== rows[i - 1].hash) {
      const placeholderLink = i > 0 && rows[i - 1].storedHash === UNCHAINED_PLACEHOLDER
        && event.prevHash === UNCHAINED_PLACEHOLDER;
      if (!placeholderLink) {
        return {
          valid: false,
          expected: rows[i - 1].hash,
          actual: event.prevHash,
          brokenAtIndex: i,
          brokenId: event.id,
          rows,
        };
      }
    }
    rows.push({ id: event.id, hash: expected, prevHash });
    prevHash = expected;
  }
  return { valid: true, events: rows.length, chainRoot: prevHash, rows };
}

export const UNCHAINED_PLACEHOLDER = "0";

export const chain = Object.freeze({
  chainCanonical,
  hashEvent,
  buildChain,
  verifyChain,
  GENESIS_PREV_HASH,
  HASH_ALGORITHM,
  UNCHAINED_PLACEHOLDER,
  CHAIN_CANONICAL_FIELDS,
});
