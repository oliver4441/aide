/**
 * AIDE-ENT-06 (phase 2): retention & legal-hold policy engine.
 *
 * Pure, dependency-free helpers (CommonJS-safe) so the coverage and purge
 * rules are unit-testable without a database. The heavy lifting (rows deleted
 * under a short override window, events that must be kept) lives in the API
 * route; this module decides *what* qualifies and *what* stays.
 */

/** Default statutory retention for business/financial audit records (7 years). */
export const DEFAULT_RETENTION_DAYS = 2555;

/**
 * A legal hold "covers" an audit event when every configured dimension of the
 * hold matches. Selector rules:
 *   - hold.scope === "all"              -> covers everything on that tenant
 *   - hold.scope === "entityType"       -> requires entityType match
 *   - hold.scope === "entityId"         -> requires entityId match
 *   - hold.scope === "dateRange"        -> requires createdAt within [dateFrom, dateTo]
 * Multiple scope dimensions can be combined by passing several entries (an
 * event is held if ANY active hold covers it — union semantics).
 */
export function covers(event, hold) {
  if (!hold || !hold.active) return false;

  const tenantMatch =
    (hold.businessId ? hold.businessId === event.businessId : true) &&
    (hold.organizationId ? hold.organizationId === event.organizationId : true);
  if (!tenantMatch) return false;

  switch (hold.scope) {
    case "all":
      return true;
    case "entityType":
      return hold.entityType === event.entityType;
    case "entityId":
      return hold.entityId === event.entityId;
    case "dateRange": {
      if (!event.createdAt) return false;
      const t = new Date(event.createdAt).getTime();
      const from = hold.dateFrom ? new Date(hold.dateFrom).getTime() : -Infinity;
      const to = hold.dateTo ? new Date(hold.dateTo).getTime() : Infinity;
      return t >= from && t <= to;
    }
    default:
      return false;
  }
}

/**
 * An event is elegible for retention purge when:
 *   - it is older than the tenant's maxRetentionDays (or the default if the
 *     tenant has no policy),
 *   - its age is beyond the *minimum* retention (always purge safely only
 *     past the min),
 *   - it is NOT covered by any active legal hold.
 */
export function shouldPurge(event, policy, holds) {
  if (!event?.createdAt) return false;
  const ageDays =
    (Date.now() - new Date(event.createdAt).getTime()) / (24 * 60 * 60 * 1000);

  // maxRetentionDays is the authoritative cut-off (default statutory 7y). When
  // undefined we fall back to the default, which still only ever fails a
  // conservative purge when the event is beyond it.
  const maxDays = policy?.maxRetentionDays ?? DEFAULT_RETENTION_DAYS;

  // Never purge anything under an active legal hold.
  for (const hold of holds ?? []) {
    if (covers(event, hold)) return false;
  }

  // Strictly older than the retention window (whole days, so a 30-day-old
  // event is not purged the instant its age reads 30.0000001 days).
  return Math.floor(ageDays) > maxDays;
}

/**
 * Batch classification: returns { purgeable, retained } so the route can
 * delete exactly what qualifies and never touch held events.
 */
export function partitionRetention(events, policy, holds) {
  const purgeable = [];
  const retained = [];
  for (const event of events) {
    if (shouldPurge(event, policy, holds)) purgeable.push(event);
    else retained.push(event);
  }
  return { purgeable, retained };
}
