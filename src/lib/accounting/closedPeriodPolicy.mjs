// Closed-period routing for ledger postings. Pure logic, no Prisma or Next imports.
// Offline sales and back-dated invoices use separate reason codes, separate
// approval action types, and separately configurable thresholds.
// See docs/architecture/accounting-decisions.md for the rationale.

export const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000; // EAT, UTC+3, no DST

export const DEFAULT_CLOSED_PERIOD_POLICY = Object.freeze({
  offlineSale: Object.freeze({
    // Offline sales above this KES amount need approval before posting to a closed period.
    approvalThresholdKes: 50000,
    // Offline sales older than this many days (Nairobi calendar) are never auto-posted.
    maxAutoPostAgeDays: 7,
  }),
  backdatedInvoice: Object.freeze({
    // Any back-dated invoice into a closed period needs approval (0 = always).
    approvalThresholdKes: 0,
    // Invoices dated further back than this are rejected; correct them with an adjustment instead.
    maxAgeDays: 31,
  }),
});

export const REASON_CODES = Object.freeze({
  OFFLINE_SALE: "OFFLINE_SALE_CLOSED_PERIOD",
  BACKDATED_INVOICE: "BACKDATED_INVOICE_CLOSED_PERIOD",
});

export const APPROVAL_ACTIONS = Object.freeze({
  OFFLINE_SALE: "OFFLINE_SALE_CLOSED_PERIOD",
  BACKDATED_INVOICE: "BACKDATED_INVOICE_CLOSED_PERIOD",
});

/** Nairobi calendar day as YYYY-MM-DD. */
export function nairobiDay(date) {
  return new Date(date.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Nairobi calendar month as YYYY-MM. Periods are keyed on this, not UTC. */
export function nairobiMonth(date) {
  return nairobiDay(date).slice(0, 7);
}

function whole(days) {
  return Math.floor(days);
}

function dayDiff(later, earlier) {
  const a = Date.parse(`${nairobiDay(later)}T00:00:00Z`);
  const b = Date.parse(`${nairobiDay(earlier)}T00:00:00Z`);
  return whole((a - b) / 86400000);
}

/**
 * Decide how a ledger event whose business date falls in a possibly closed period is routed.
 *
 * @param {object} input
 * @param {"ONLINE"|"OFFLINE_SALE"|"BACKDATED_INVOICE"} input.kind
 * @param {Date} input.eventDate   when the business event happened
 * @param {Date} input.now         server receipt time
 * @param {number|string} input.amountKes
 * @param {(month: string) => boolean} input.isPeriodClosed  true when the YYYY-MM period is locked
 * @param {object} [input.policy]  overrides merged over DEFAULT_CLOSED_PERIOD_POLICY
 * @returns {{ decision: string, postDate: Date, reasonCode: string|null, approvalAction: string|null, reason: string }}
 *   decision: POST_EVENT_DATE | POST_TO_CURRENT_PERIOD | REQUIRE_APPROVAL | REJECT
 */
export function routeLedgerEvent({ kind, eventDate, now, amountKes, isPeriodClosed, policy = {} }) {
  const cfg = {
    offlineSale: { ...DEFAULT_CLOSED_PERIOD_POLICY.offlineSale, ...(policy.offlineSale ?? {}) },
    backdatedInvoice: { ...DEFAULT_CLOSED_PERIOD_POLICY.backdatedInvoice, ...(policy.backdatedInvoice ?? {}) },
  };
  const amount = Number(amountKes);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("amountKes must be a non-negative number");
  if (!(eventDate instanceof Date) || Number.isNaN(eventDate.getTime())) throw new Error("invalid eventDate");

  const eventClosed = isPeriodClosed(nairobiMonth(eventDate));
  const base = { postDate: eventDate, reasonCode: null, approvalAction: null };

  if (!eventClosed) {
    return { ...base, decision: "POST_EVENT_DATE", reason: "event period is open" };
  }

  if (kind === "ONLINE") {
    // Online sales are recorded now, so a closed event period means clock or data trouble. Block it.
    return { ...base, decision: "REJECT", reason: "online event falls in a closed period" };
  }

  const currentPostDate = now;
  // A closed current period means nothing can land anywhere. Reject before any
  // approval is requested, so an approval can never release into a locked period.
  const currentOpen = !isPeriodClosed(nairobiMonth(now));
  if (!currentOpen) {
    return { ...base, postDate: currentPostDate, decision: "REJECT", reason: "current period is closed" };
  }

  if (kind === "OFFLINE_SALE") {
    const ageDays = dayDiff(now, eventDate);
    const reasonCode = REASON_CODES.OFFLINE_SALE;
    const approvalAction = APPROVAL_ACTIONS.OFFLINE_SALE;
    if (ageDays > cfg.offlineSale.maxAutoPostAgeDays || amount > cfg.offlineSale.approvalThresholdKes) {
      const why = ageDays > cfg.offlineSale.maxAutoPostAgeDays
        ? `offline sale is ${ageDays} days old (limit ${cfg.offlineSale.maxAutoPostAgeDays})`
        : `amount ${amount} exceeds offline threshold ${cfg.offlineSale.approvalThresholdKes}`;
      return { decision: "REQUIRE_APPROVAL", postDate: currentPostDate, reasonCode, approvalAction, reason: why };
    }
    return { decision: "POST_TO_CURRENT_PERIOD", postDate: currentPostDate, reasonCode, approvalAction: null, reason: "offline sale within auto-post limits" };
  }

  if (kind === "BACKDATED_INVOICE") {
    const ageDays = dayDiff(now, eventDate);
    const reasonCode = REASON_CODES.BACKDATED_INVOICE;
    const approvalAction = APPROVAL_ACTIONS.BACKDATED_INVOICE;
    if (ageDays > cfg.backdatedInvoice.maxAgeDays) {
      return { decision: "REJECT", postDate: currentPostDate, reasonCode, approvalAction: null, reason: `invoice is ${ageDays} days old (limit ${cfg.backdatedInvoice.maxAgeDays}); correct with an adjustment` };
    }
    if (amount > cfg.backdatedInvoice.approvalThresholdKes) {
      return { decision: "REQUIRE_APPROVAL", postDate: currentPostDate, reasonCode, approvalAction, reason: `back-dated invoice requires approval (threshold ${cfg.backdatedInvoice.approvalThresholdKes})` };
    }
    return { decision: "POST_TO_CURRENT_PERIOD", postDate: currentPostDate, reasonCode, approvalAction: null, reason: "back-dated invoice within threshold" };
  }

  throw new Error(`unknown kind: ${kind}`);
}

/**
 * Merge per-business overrides (stored as JSON on Business.closedPeriodPolicy)
 * over the defaults. Only finite, non-negative numbers are accepted. Anything
 * else throws, so a bad config can never silently loosen a rule.
 */
export function mergeClosedPeriodPolicy(overrides) {
  const out = {
    offlineSale: { ...DEFAULT_CLOSED_PERIOD_POLICY.offlineSale },
    backdatedInvoice: { ...DEFAULT_CLOSED_PERIOD_POLICY.backdatedInvoice },
  };
  if (overrides === null || overrides === undefined) return out;
  if (typeof overrides !== "object" || Array.isArray(overrides)) throw new Error("closedPeriodPolicy must be an object");
  const take = (group, field, value) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`${group}.${field} must be a non-negative number`);
    }
    out[group][field] = value;
  };
  for (const group of ["offlineSale", "backdatedInvoice"]) {
    const part = overrides[group];
    if (part === undefined) continue;
    if (typeof part !== "object" || part === null) throw new Error(`${group} must be an object`);
    for (const [field, value] of Object.entries(part)) {
      if (!(field in DEFAULT_CLOSED_PERIOD_POLICY[group])) throw new Error(`Unknown field ${group}.${field}`);
      take(group, field, value);
    }
  }
  return out;
}
