// AIDE-UX-05: global search contract and entity registry.
// Pure JS shared by the API route, the client overlay and Node tests.

export const GLOBAL_SEARCH_VERSION = 1;

// Prefix -> entity type mapping for exact-identifier lookup. The strings come
// from the existing display codes in the schema, never from user input.
export const ID_PREFIXES = Object.freeze({
  sku: "product",
  cust: "customer",
  sup: "supplier",
  emp: "employee",
  inv: "invoice",
  po: "purchaseOrder",
  sale: "sale",
  shift: "shift",
  sh: "shift", // CashierShift.shiftNo uses the "SH-…" format
});

export const ENTITY_META = Object.freeze({
  product: {
    label: "Products",
    singular: "Product",
    route: (row) => (row.businessId ? `/dashboard/inventory?q=${encodeURIComponent(row.name ?? "")}` : null),
  },
  customer: {
    label: "Customers",
    singular: "Customer",
    route: (row) => (row.businessId ? `/dashboard/customers?q=${encodeURIComponent(row.name ?? "")}` : null),
  },
  supplier: {
    label: "Suppliers",
    singular: "Supplier",
    route: (row) => (row.businessId ? `/dashboard/suppliers?q=${encodeURIComponent(row.name ?? "")}` : null),
  },
  sale: {
    label: "Sales / Receipts",
    singular: "Sale",
    route: (row) => (row.businessId ? `/dashboard/sales?q=${encodeURIComponent(row.reference ?? row.id ?? "")}` : null),
  },
  invoice: {
    label: "Invoices",
    singular: "Invoice",
    route: (row) => (row.businessId ? `/dashboard/invoices?q=${encodeURIComponent(row.reference ?? "")}` : null),
  },
  purchaseOrder: {
    label: "Purchase Orders",
    singular: "Purchase order",
    route: (row) => (row.businessId ? `/dashboard/suppliers?q=${encodeURIComponent(row.reference ?? "")}` : null),
  },
  employee: {
    label: "Employees",
    singular: "Employee",
    route: (row) => (row.businessId ? `/dashboard/settings/team` : null),
  },
  shift: {
    label: "Shifts",
    singular: "Shift",
    route: (row) => (row.businessId ? `/dashboard/shifts` : null),
  },
});

export const STATIC_PAGES = Object.freeze([
  { title: "Dashboard", subtitle: "Overview and key metrics", href: "/dashboard" },
  { title: "New Sale", subtitle: "Point of sale", href: "/dashboard/pos" },
  { title: "Sales History", subtitle: "All transactions", href: "/dashboard/sales" },
  { title: "Refunds", subtitle: "Returned and reversed sales", href: "/dashboard/refunds" },
  { title: "Shifts", subtitle: "Cashier shifts and reconciliation", href: "/dashboard/shifts" },
  { title: "Inventory", subtitle: "Products and stock", href: "/dashboard/inventory" },
  { title: "Customers", subtitle: "Customer directory", href: "/dashboard/customers" },
  { title: "Invoices", subtitle: "Receivables", href: "/dashboard/invoices" },
  { title: "Suppliers", subtitle: "Supplier directory", href: "/dashboard/suppliers" },
  { title: "Reports", subtitle: "Analytics and exports", href: "/dashboard/reports" },
  { title: "Financials", subtitle: "Accounting and statements", href: "/dashboard/financials" },
  { title: "Notifications", subtitle: "Alerts and inbox", href: "/dashboard/notifications" },
  { title: "Sync Health", subtitle: "Offline queue and recovery", href: "/dashboard/settings/sync-health" },
  { title: "Team", subtitle: "Employees, roles and access", href: "/dashboard/settings/team" },
  { title: "Data Import", subtitle: "Bulk import products and sales", href: "/dashboard/import" },
  { title: "Settings", subtitle: "Business profile and preferences", href: "/dashboard/settings" },
  { title: "Calculator", subtitle: "Quick business calculator", href: "/dashboard/calculator" },
  { title: "Help Centre", subtitle: "FAQ and support", href: "/help" },
]);

export const SEARCH_ENTITIES = Object.freeze([
  "product", "customer", "supplier", "sale", "invoice", "purchaseOrder", "employee", "shift",
]);

/** Minimal, deterministic tokenizer: lowercase, split on non-alphanumeric. */
export function tokenize(input) {
  return String(input ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Detect a likely exact identifier: a prefix followed by a number. */
export function isExactIdentifier(input, prefixLength = 2) {
  const token = tokenize(input).join("");
  if (token.length < 3) return false;
  return /^([a-z]{2,5})[-_0-9]{1,}$/.test(token);
}

/** Normalize a reference for comparison by stripping every non-alphanumeric. */
export function normalizeRef(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Extract the prefix + number parts of an exact identifier while preserving the
 * numeric segment (including separators and any leading zeros). Returns the
 * entity key from ID_PREFIXES when the prefix is recognized, or null.
 *
 * The returned `key` keeps the suffix structure (e.g. `inv-2026-0001`) so callers
 * can compare with `normalizeRef()` and still match stored references that use
 * different separators (`INV_2026_0001`) or padded numbers (`CUST-001` vs
 * `cust-1`).
 */
export function parseExactIdentifier(input) {
  const raw = String(input ?? "").trim();
  if (raw.length < 3) return null;
  const match = /^([a-z]{2,5})[-_ .]?\s*([0-9][0-9_\- ]{0,16})$/.exec(raw.toLowerCase());
  if (!match) return null;
  const [prefix, suffix] = [match[1], match[2].replace(/[ _-]+/g, "-")];
  const entity = ID_PREFIXES[prefix];
  if (!entity) return null;
  return { entity, key: `${prefix}-${suffix}` };
}

/**
 * Ranking: exact identifier matches always beat name/metadata contains-matches.
 * Returns a numeric score; higher is better.
 */
export function rankResult({ query, exact = false, hasPrefix = false, nameMatch = false, startsWith = false, weight = 0 }) {
  let score = 0;
  if (exact) score += 1000;
  if (hasPrefix) score += 500;
  if (startsWith) score += 300;
  if (nameMatch) score += 100;
  score += weight;
  return score;
}

/** Cap the number of records returned per entity type. */
export function capRows(rows, max = 20) {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, max);
}

export const globalSearch = Object.freeze({
  GLOBAL_SEARCH_VERSION,
  ID_PREFIXES,
  ENTITY_META,
  STATIC_PAGES,
  SEARCH_ENTITIES,
  tokenize,
  normalizeRef,
  isExactIdentifier,
  parseExactIdentifier,
  rankResult,
  capRows,
});
