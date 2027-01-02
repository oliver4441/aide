import { test } from "node:test";
import assert from "node:assert/strict";
import { routeLedgerEvent, nairobiMonth, DEFAULT_CLOSED_PERIOD_POLICY } from "../../src/lib/accounting/closedPeriodPolicy.mjs";

// Locked months: everything up to and including 2026-12. January 2027 is open.
const isPeriodClosed = (m) => m <= "2026-12";
const now = new Date("2027-01-02T09:00:00Z"); // 12:00 Nairobi, Jan 2027

test("period key uses the Nairobi calendar, not UTC", () => {
  // 2026-12-31T22:30Z is 2027-01-01 01:30 in Nairobi.
  assert.equal(nairobiMonth(new Date("2026-12-31T22:30:00Z")), "2027-01");
});

test("open event period posts to the event date", () => {
  const r = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2027-01-01T08:00:00Z"), now, amountKes: 900000, isPeriodClosed });
  assert.equal(r.decision, "POST_EVENT_DATE");
  assert.equal(r.reasonCode, null);
});

test("online sale in a closed period is rejected, never silently moved", () => {
  const r = routeLedgerEvent({ kind: "ONLINE", eventDate: new Date("2026-11-20T08:00:00Z"), now, amountKes: 100, isPeriodClosed });
  assert.equal(r.decision, "REJECT");
});

test("small recent offline sale auto-posts to current period with its own reason code", () => {
  const r = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 12000, isPeriodClosed });
  assert.equal(r.decision, "POST_TO_CURRENT_PERIOD");
  assert.equal(r.reasonCode, "OFFLINE_SALE_CLOSED_PERIOD");
  assert.equal(r.approvalAction, null);
});

test("offline sale above threshold needs the offline approval action", () => {
  const r = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 50001, isPeriodClosed });
  assert.equal(r.decision, "REQUIRE_APPROVAL");
  assert.equal(r.approvalAction, "OFFLINE_SALE_CLOSED_PERIOD");
});

test("offline sale older than the auto-post window needs approval even when small", () => {
  const r = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-01T08:00:00Z"), now, amountKes: 500, isPeriodClosed });
  assert.equal(r.decision, "REQUIRE_APPROVAL");
});

test("back-dated invoice into a closed period always needs its own approval action by default", () => {
  const r = routeLedgerEvent({ kind: "BACKDATED_INVOICE", eventDate: new Date("2026-12-28T08:00:00Z"), now, amountKes: 1, isPeriodClosed });
  assert.equal(r.decision, "REQUIRE_APPROVAL");
  assert.equal(r.approvalAction, "BACKDATED_INVOICE_CLOSED_PERIOD");
  assert.equal(r.reasonCode, "BACKDATED_INVOICE_CLOSED_PERIOD");
});

test("the two approval thresholds are independent", () => {
  // Raising the offline threshold must not change back-dated invoice handling.
  const policy = { offlineSale: { approvalThresholdKes: 10_000_000 } };
  const offline = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 600000, isPeriodClosed, policy });
  const backdated = routeLedgerEvent({ kind: "BACKDATED_INVOICE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 600000, isPeriodClosed, policy });
  assert.equal(offline.decision, "POST_TO_CURRENT_PERIOD");
  assert.equal(backdated.decision, "REQUIRE_APPROVAL");
});

test("back-dated invoice beyond the max age is rejected rather than approved", () => {
  const r = routeLedgerEvent({ kind: "BACKDATED_INVOICE", eventDate: new Date("2026-06-01T08:00:00Z"), now, amountKes: 1, isPeriodClosed });
  assert.equal(r.decision, "REJECT");
});

test("if the current period is also closed, nothing auto-posts", () => {
  const closedNow = (m) => m <= "2027-01";
  const r = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 100, isPeriodClosed: closedNow });
  assert.equal(r.decision, "REJECT");
});

test("a closed current period rejects before approval, even for an above-threshold back-dated item", () => {
  // Without this ordering an approval could release a posting into a locked period.
  const closedNow = (m) => m <= "2027-01";
  const r = routeLedgerEvent({ kind: "BACKDATED_INVOICE", eventDate: new Date("2026-12-28T08:00:00Z"), now, amountKes: 900000, isPeriodClosed: closedNow });
  assert.equal(r.decision, "REJECT");
  const o = routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 900000, isPeriodClosed: closedNow });
  assert.equal(o.decision, "REJECT");
});

test("invalid input is refused", () => {
  assert.throws(() => routeLedgerEvent({ kind: "OFFLINE_SALE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: -1, isPeriodClosed }));
  assert.throws(() => routeLedgerEvent({ kind: "NOPE", eventDate: new Date("2026-12-30T08:00:00Z"), now, amountKes: 1, isPeriodClosed }));
});

test("defaults are the documented values", () => {
  assert.equal(DEFAULT_CLOSED_PERIOD_POLICY.offlineSale.approvalThresholdKes, 50000);
  assert.equal(DEFAULT_CLOSED_PERIOD_POLICY.offlineSale.maxAutoPostAgeDays, 7);
  assert.equal(DEFAULT_CLOSED_PERIOD_POLICY.backdatedInvoice.approvalThresholdKes, 0);
  assert.equal(DEFAULT_CLOSED_PERIOD_POLICY.backdatedInvoice.maxAgeDays, 31);
});
