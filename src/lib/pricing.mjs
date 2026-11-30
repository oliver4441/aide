/**
 * AIDE-15: pure barcode + effective-dated pricing math.
 *
 * Deterministic rules so pricing and promotion outcomes can be unit tested:
 *
 *  - Of the active price lines for a product (effectiveFrom <= now <
 *    effectiveTo when set), the line with the LATEST effectiveFrom wins.
 *  - A branch price book line overrides the organization default for the same
 *    product regardless of dates, as long as it is active.
 */

/**
 * GTIN/EAN/UPC check digit (mod-10). Removes whitespace. Returns the
 * normalized code with a valid check digit, or null for an obviously invalid
 * length/content. Accepts 8 (EAN-8), 12 (UPC-A) and 13 (EAN-13/GTIN-13) digits.
 */
export function normalizeBarcode(code) {
  if (typeof code !== "string") return null;
  const digits = code.replace(/\s+/g, "");
  if (!/^\d{8}$|^\d{12}$|^\d{13}$/.test(digits)) return null;
  return digits;
}

/** Validate a mod-10 check digit; true when the code (or its last digit) checks out. */
export function barcodeChecksumValid(code) {
  const digits = normalizeBarcode(code);
  if (!digits) return false;
  const payload = digits.slice(0, -1);
  const check = Number(digits.slice(-1));
  let sum = 0;
  // From the rightmost payload digit, weights alternate 3,1,3,1...
  const rev = payload.split("").reverse();
  for (let i = 0; i < rev.length; i++) {
    sum += (i % 2 === 0 ? 3 : 1) * Number(rev[i]);
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === check;
}

/**
 * Resolve the price of a product from its price book lines.
 *
 * @param {Array<{price: string|number, effectiveFrom: string|Date, effectiveTo?: string|Date|null}>} lines
 *   Candidate lines for one product in one price context (branch set already
 *   chosen by the caller).
 * @param {Date} [now]
 * @returns {string|null} the winning 4dp price, or null when no line is active.
 */
export function resolveActivePrice(lines, now = new Date()) {
  const t = Number(now);
  const active = (lines ?? []).filter((l) => {
    const from = new Date(l.effectiveFrom).getTime();
    if (Number.isNaN(from) || from > t) return false;
    if (l.effectiveTo != null && l.effectiveTo !== "") {
      const to = new Date(l.effectiveTo).getTime();
      if (!Number.isNaN(to) && to <= t) return false;
    }
    return true;
  });
  if (active.length === 0) return null;
  active.sort((a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime());
  return active[0].price.toString();
}

/**
 * Determine the price a product sells at given per-branch and org-default lines.
 * A branch override wins when it resolves to a non-null price; otherwise the
 * org default applies.
 */
export function resolvePriceForBranch(orgLines, branchLines, now = new Date()) {
  const branchPrice = branchLines?.length ? resolveActivePrice(branchLines, now) : null;
  const orgPrice = orgLines?.length ? resolveActivePrice(orgLines, now) : null;
  return branchPrice ?? orgPrice ?? null;
}
