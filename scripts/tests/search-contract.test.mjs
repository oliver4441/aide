import test from "node:test";
import assert from "node:assert/strict";
import {
  GLOBAL_SEARCH_VERSION, ID_PREFIXES, ENTITY_META, STATIC_PAGES, SEARCH_ENTITIES,
  tokenize, isExactIdentifier, parseExactIdentifier, rankResult, capRows, normalizeRef,
} from "../../src/lib/searchContract.mjs";

test("search contract exposes a stable version and entity registry", () => {
  assert.equal(GLOBAL_SEARCH_VERSION, 1);
  assert.deepEqual([...SEARCH_ENTITIES].sort(), [
    "customer", "employee", "invoice", "product", "purchaseOrder", "sale", "shift", "supplier",
  ].sort());
  for (const entity of SEARCH_ENTITIES) {
    assert.ok(ENTITY_META[entity], `missing metadata for ${entity}`);
    assert.equal(typeof ENTITY_META[entity].route, "function");
    assert.ok(ENTITY_META[entity].label.length > 0);
  }
  assert.ok(STATIC_PAGES.some((p) => p.href === "/dashboard"));
  assert.ok(STATIC_PAGES.every((p) => p.href.startsWith("/dashboard") || p.href === "/help"));
});

test("normalization handles case, whitespace, punctuation and SKU formats", () => {
  assert.deepEqual(tokenize("  ACME-Store  #42 "), ["acme", "store", "42"]);
  assert.deepEqual(tokenize("SKU_123/AB"), ["sku", "123", "ab"]);
  assert.deepEqual(tokenize(""), []);
  assert.equal(isExactIdentifier("CUST-001"), true);
  assert.equal(isExactIdentifier("cust_001"), true);
  assert.equal(isExactIdentifier("acme store"), false);
});

test("exact identifiers map to known entity types and reject unknown prefixes", () => {
  assert.deepEqual(parseExactIdentifier("CUST-001"), { entity: "customer", key: "cust-001" });
  assert.deepEqual(parseExactIdentifier("sku-4821"), { entity: "product", key: "sku-4821" });
  assert.equal(parseExactIdentifier("WAT-999"), null);
  assert.equal(parseExactIdentifier("hello world"), null);
  assert.equal(Object.keys(ID_PREFIXES).length >= 8, true);
});

test("multi-segment exact identifiers keep separators and leading zeros", () => {
  assert.deepEqual(parseExactIdentifier("INV-2026-0001"), { entity: "invoice", key: "inv-2026-0001" });
  assert.deepEqual(parseExactIdentifier("SKU_4821"), { entity: "product", key: "sku-4821" });
  assert.deepEqual(parseExactIdentifier("SH-2026-0001"), { entity: "shift", key: "sh-2026-0001" });
  assert.deepEqual(parseExactIdentifier("PO-001"), { entity: "purchaseOrder", key: "po-001" });
  assert.equal(parseExactIdentifier("script"), null); // prefix-like english word, no digits
});

test("normalized references match stored codes across separators", () => {
  assert.equal(normalizeRef("INV-2026-0001"), normalizeRef("inv_2026_0001"));
  assert.equal(normalizeRef("CUST-001"), "cust001");
  assert.equal(normalizeRef("SKU:ABC-1"), "skuabc1");
});

test("ranking puts exact identifiers above partial name matches", () => {
  const exact = rankResult({ query: "cust-001", exact: true, hasPrefix: true, startsWith: true, nameMatch: true });
  const partial = rankResult({ query: "cust-001", startsWith: false, nameMatch: true });
  const inactive = rankResult({ query: "cust-001", nameMatch: true, weight: -200 });
  assert.ok(exact > partial);
  assert.ok(partial > inactive);
});

test("result caps are deterministic and defensive", () => {
  assert.deepEqual(capRows(null), []);
  const rows = Array.from({ length: 25 }, (_, i) => i);
  assert.deepEqual(capRows(rows, 5), [0, 1, 2, 3, 4]);
  assert.equal(capRows(rows).length, 20);
});
