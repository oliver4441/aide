import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

/**
 * Static guards for the posting-atomicity invariants. These protect the
 * behaviour at the source level because the database paths need a live
 * Postgres to execute.
 */

test("POS sales post to the ledger inside the sale transaction", () => {
  const src = read("src/app/api/sales/route.ts");
  const txStart = src.indexOf("prisma.$transaction(async (tx) => {");
  const postIdx = src.indexOf("postSale({", txStart);
  const txEnd = src.indexOf("return created;", txStart);
  assert.ok(txStart > 0 && postIdx > txStart, "postSale must be called inside the transaction");
  assert.ok(postIdx < txEnd, "postSale must run before the transaction returns");
  assert.match(src.slice(postIdx, txEnd), /tx,/, "postSale must receive the transaction client");
  assert.doesNotMatch(src, /Failed to post sale/, "posting failures must not be logged and swallowed");
});

test("offline-synced sales post inside the sync transaction and do not swallow errors", () => {
  const src = read("src/app/api/sync/route.ts");
  const txStart = src.indexOf("await prisma.$transaction(async (tx) => {", src.indexOf("async function handleSaleMutation"));
  const postIdx = src.indexOf("postSale({", txStart);
  const txEnd = src.indexOf("return sale;", txStart);
  assert.ok(txStart > 0 && postIdx > txStart && postIdx < txEnd, "postSale must run inside the sale transaction");
  assert.match(src.slice(postIdx, txEnd), /tx,/);
  assert.doesNotMatch(src, /Failed to post synced sale/);
});

test("ledger posting is serialised per business and idempotent by key", () => {
  const src = read("src/lib/accounting/post.ts");
  assert.match(src, /pg_advisory_xact_lock\(hashtext\(\$\{businessId\}\)\)/);
  assert.match(src, /idempotencyKey/);
  assert.match(src, /class AccountingPostingError/);
});

test("depreciation writes the journal entry and schedule row in one transaction", () => {
  const src = read("src/lib/accounting/depreciation.ts");
  const txIdx = src.indexOf("prisma.$transaction(async (tx) => {");
  assert.ok(txIdx > 0);
  assert.ok(src.indexOf("postEntry({", txIdx) > txIdx && src.indexOf("tx.depreciationEntry.create", txIdx) > txIdx);
  assert.match(src, /postingKeys\.depreciation/);
});

test("invoice payments lock the row, cap at balance due and avoid float math", () => {
  const src = read("src/app/api/invoices/[id]/route.ts");
  assert.match(src, /FOR UPDATE/);
  assert.match(src, /Payment exceeds the balance due/);
  const payBlock = src.slice(src.indexOf("Lock the invoice row"));
  assert.doesNotMatch(payBlock.slice(0, payBlock.indexOf("return { invoice")), /Number\(freshInvoice/);
});

test("journal idempotency key is a unique, nullable column with an additive migration", () => {
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /idempotencyKey\s+String\?\s+@unique/);
  const dirs = readdirSync(join(ROOT, "prisma/migrations")).filter((d) => d.includes("accounting_posting_idempotency"));
  assert.equal(dirs.length, 1, "exactly one idempotency migration");
  const sql = read(`prisma/migrations/${dirs[0]}/migration.sql`);
  assert.match(sql, /ADD COLUMN "idempotencyKey" TEXT;/);
  assert.doesNotMatch(sql, /DROP (TABLE|COLUMN)(?! "idempotencyKey")/i, "migration must be non-destructive");
  assert.ok(existsSync(join(ROOT, "prisma/migrations/migration_lock.toml")));
});
