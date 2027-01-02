import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routeLedgerEvent, APPROVAL_ACTIONS } from "../../src/lib/accounting/closedPeriodPolicy.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

const SYNC = read("src/app/api/sync/route.ts");
const EXEC = read("src/lib/approvalExecutors.ts");
const CONFIG = read("src/lib/accounting/closedPeriodConfig.ts");

// ---- Policy routing (pure) -------------------------------------------------

const NOW = new Date("2027-01-02T09:00:00Z");
// Closed: the sale's event month (Dec 2026) is locked; the current month is open.
const closedDec = (month) => month === "2026-12";
const OLD = new Date("2026-12-15T09:00:00Z");

test("a closed-period offline sale above the approval threshold requires approval", () => {
  const route = routeLedgerEvent({
    kind: "OFFLINE_SALE",
    eventDate: OLD,
    now: NOW,
    amountKes: 10000000,
    isPeriodClosed: closedDec,
  });
  assert.equal(route.decision, "REQUIRE_APPROVAL");
  assert.equal(route.approvalAction, APPROVAL_ACTIONS.OFFLINE_SALE);
});

test("an offline sale in an open period posts on its event date without approval", () => {
  const route = routeLedgerEvent({
    kind: "OFFLINE_SALE",
    eventDate: NOW,
    now: NOW,
    amountKes: 500,
    isPeriodClosed: () => false,
  });
  assert.equal(route.decision, "POST_EVENT_DATE");
  assert.equal(route.approvalAction, null);
});

// ---- The hold in the sync route --------------------------------------------

test("sync imports the typed approval signal and the hold helper", () => {
  assert.match(SYNC, /PeriodApprovalRequired/);
  assert.match(SYNC, /async function holdOfflineSale\(/);
});

test("handleSaleMutation throws PeriodApprovalRequired before any write, and skips it on approved replay", () => {
  const body = SYNC.slice(SYNC.indexOf("async function handleSaleMutation("));
  const gate = body.indexOf("PeriodApprovalRequired(");
  assert.ok(gate > 0, "approval gate is present in handleSaleMutation");
  // Nothing may be written before the gate.
  const before = body.slice(0, gate);
  assert.doesNotMatch(before, /\.create\(|\.update\(|\$transaction|postSale\(/);
  assert.match(body, /route\.decision === "REQUIRE_APPROVAL" && !approvedReplay/);
});

test("a held sale is reported as APPROVAL_PENDING in failed[] and is not dropped", () => {
  assert.match(SYNC, /APPROVAL_PENDING:\$\{prior\.id\}|`APPROVAL_PENDING:\$\{approval\.id\}`/);
  assert.match(SYNC, /failed\.push\(\{ table, recordId, error: marker \}\)/);
  // A held sale must never be written as a success.
  const catchIdx = SYNC.indexOf("if (err instanceof PeriodApprovalRequired)");
  assert.ok(catchIdx > 0);
  const block = SYNC.slice(catchIdx, catchIdx + 700);
  assert.doesNotMatch(block, /synced\.push/);
});

test("a retry of the same sale reuses the existing approval and never creates a second one", () => {
  const fn = SYNC.slice(SYNC.indexOf("async function holdOfflineSale("));
  const lookup = fn.indexOf("prisma.approvalRequest.findFirst");
  const create = fn.indexOf("gateRequest(");
  assert.ok(lookup > 0 && create > lookup, "lookup happens before gateRequest");
  assert.match(fn.slice(0, create), /resourceType: "offline_sale", resourceId: recordId/);
});

test("a rejected hold is terminal (APPROVAL_REJECTED) so the device stops retrying", () => {
  assert.match(SYNC, /APPROVAL_REJECTED:\$\{prior\.id\}/);
});

test("a held sale ties the approval to the device record id", () => {
  const fn = SYNC.slice(SYNC.indexOf("async function holdOfflineSale("));
  assert.match(fn, /resourceId: recordId/);
});

// ---- Approved replay ------------------------------------------------------

test("sync responds 409 when an approved replay fails, so the executor can retry it", () => {
  assert.match(SYNC, /approvedReplay && failed\.length > 0/);
  assert.match(SYNC, /status: 409/);
});

test("approved replay is read from the x-aide-replay header and passed into the sale write", () => {
  assert.match(SYNC, /const approvedReplay = Boolean\(request\.headers\.get\("x-aide-replay"\)\)/);
  assert.match(SYNC, /user\.id,\n\s+approvedReplay\n\s+\);/);
});

test("the replay table routes /api/sync and back-dated receipts (/api/invoices/[id])", () => {
  assert.match(EXEC, /pathname === "\/api\/sync"/);
  assert.match(EXEC, /\^\\\/api\\\/invoices\\\/\[\^\/\]\+\$/);
});

test("the approval gate records the sale's own body, so replay reproduces that one mutation", () => {
  // The replay body is built at the call site, not inside the helper.
  assert.match(SYNC, /\{ deviceId, device, mutations: \[mutation\] \}/);
});

test("PeriodApprovalRequired is a real Error subclass that carries the approval action", () => {
  assert.match(CONFIG, /export class PeriodApprovalRequired extends Error/);
  assert.match(CONFIG, /public readonly approvalAction: string/);
});
