/**
 * AIDE-13: till denomination counting, computed with exact 4dp decimal math
 * (BigInt, matching src/lib/money.mjs). The physical count of a till is the
 * sum of denomination x quantity; reporting keeps per-denomination lines so a
 * close can be reproduced later.
 */

const SCALE = 4;
const UNITS = 10n ** BigInt(SCALE);

function toUnits(value) {
  if (typeof value === "bigint") return value;
  const n = typeof value === "number" ? value : Number(String(value ?? 0));
  if (!Number.isFinite(n)) return 0n;
  return BigInt(Math.round(n * Number(UNITS)));
}

function fromUnits(units) {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / UNITS;
  const frac = (abs % UNITS).toString().padStart(SCALE, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Sum a denomination breakdown into a single counted-cash value.
 *
 * @param {Array<{denomination: string|number, quantity: number}>} denominations
 *   carries entered on the till-count form. Invalid rows (non-positive
 *   quantity, non-finite denomination) are dropped.
 * @returns {string} counted cash as a 4dp string (e.g. "12545.5000")
 */
export function sumDenominations(denominations) {
  let total = 0n;
  for (const d of denominations ?? []) {
    const qty = Number(d?.quantity);
    if (!Number.isInteger(qty) || qty <= 0) continue;
    const denom = toUnits(d?.denomination);
    if (denom === 0n) continue;
    total += denom * BigInt(qty);
  }
  return fromUnits(total);
}

/**
 * Normalize a till-count payload into clean denomination lines, most recent
 * valid denominations only. Unknown or malformed rows are dropped.
 *
 * @returns {Array<{denomination: string, quantity: number}> | null} the
 *   normalized lines, or null when nothing countable was provided.
 */
export function normalizeDenominations(denominations) {
  if (!Array.isArray(denominations) || denominations.length === 0) return null;
  const out = [];
  for (const d of denominations) {
    const qty = Number(d?.quantity);
    if (!Number.isInteger(qty) || qty <= 0) continue;
    const denom = Number(d?.denomination);
    if (!Number.isFinite(denom) || denom <= 0) continue;
    out.push({ denomination: fromUnits(toUnits(denom)), quantity: qty });
  }
  return out.length ? out : null;
}
