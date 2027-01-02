import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DeliveryChannel,
  shouldSendReminder,
} from "../../src/lib/delivery/deliveryCore.mjs";
import {
  buildReminderIdempotencyKey,
  isReminderEligible,
  renderReminderMessage,
  withinCap,
} from "../../src/lib/delivery/remindersCore.mjs";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeInvoice(overrides = {}) {
  return {
    id: "inv_1",
    businessId: "biz_1",
    customerId: "cust_1",
    invoiceNumber: "INV-2027-0001",
    issueDate: "2027-01-01T00:00:00.000Z",
    dueDate: "2027-01-31T00:00:00.000Z",
    status: "ISSUED",
    subtotal: "1000.00",
    tax: "200.00",
    total: "1200.00",
    amountPaid: "0",
    balanceDue: "1200.00",
    currency: "KSh",
    etimsReference: null,
    notes: null,
    lines: [],
    ...overrides,
  };
}

function makeCustomer(overrides = {}) {
  return {
    id: "cust_1",
    businessId: "biz_1",
    name: "Acme Traders",
    email: "orders@acme.example",
    phone: "+254700000000",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Eligibility
// ---------------------------------------------------------------------------

test("isReminderEligible allows issued, partially-paid and overdue with a balance", () => {
  assert.equal(isReminderEligible({ status: "ISSUED", balanceDue: "1200" }), true);
  assert.equal(isReminderEligible({ status: "PARTIALLY_PAID", balanceDue: "500" }), true);
  assert.equal(isReminderEligible({ status: "OVERDUE", balanceDue: "1200" }), true);
});

test("isReminderEligible stops reminders for paid, cancelled and written-off", () => {
  assert.equal(isReminderEligible({ status: "PAID", balanceDue: "0" }), false);
  assert.equal(isReminderEligible({ status: "CANCELLED", balanceDue: "1200" }), false);
  assert.equal(isReminderEligible({ status: "WRITTEN_OFF", balanceDue: "1200" }), false);
});

test("isReminderEligible stops reminders when the balance is zero or negative", () => {
  assert.equal(isReminderEligible({ status: "ISSUED", balanceDue: "0" }), false);
  assert.equal(isReminderEligible({ status: "ISSUED", balanceDue: "-1" }), false);
});

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

test("buildReminderIdempotencyKey is stable per invoice, schedule and channel", () => {
  const a = buildReminderIdempotencyKey({
    invoiceId: "inv_1",
    offsetDays: -3,
    channel: DeliveryChannel.EMAIL,
  });
  const b = buildReminderIdempotencyKey({
    invoiceId: "inv_1",
    offsetDays: -3,
    channel: DeliveryChannel.EMAIL,
  });
  const c = buildReminderIdempotencyKey({
    invoiceId: "inv_1",
    offsetDays: 1,
    channel: DeliveryChannel.EMAIL,
  });
  assert.equal(a, b, "same inputs must produce the same key");
  assert.notEqual(a, c, "different offset must produce a different key");
});

// ---------------------------------------------------------------------------
// Caps
// ---------------------------------------------------------------------------

test("withinCap allows sends when no cap or under the cap", () => {
  assert.deepEqual(withinCap({ sentCount: 0, cap: 0 }), { allow: true });
  assert.deepEqual(withinCap({ sentCount: 5, cap: 0 }), { allow: true });
  assert.deepEqual(withinCap({ sentCount: 2, cap: 5 }), { allow: true });
});

test("withinCap blocks sends once the cap is reached", () => {
  assert.deepEqual(withinCap({ sentCount: 5, cap: 5 }), { allow: false, reason: "cap_reached" });
  assert.deepEqual(withinCap({ sentCount: 6, cap: 5 }), { allow: false, reason: "cap_reached" });
});

// ---------------------------------------------------------------------------
// Reminder rendering
// ---------------------------------------------------------------------------

test("renderReminderMessage includes balance, due date and pay action", () => {
  const invoice = makeInvoice();
  const customer = makeCustomer();
  const msg = renderReminderMessage(invoice, customer, { channel: DeliveryChannel.EMAIL });

  assert.match(msg.subject, /Reminder: Invoice INV-2027-0001/);
  assert.match(msg.body, /Invoice INV-2027-0001/);
  assert.match(msg.body, /Due date: 2027-01-31/);
  assert.match(msg.body, /Balance due: KSh 1,200/);
  assert.match(msg.body, /Total: KSh 1,200/);
});

test("renderReminderMessage marks overdue invoices", () => {
  // dueDate in the past
  const invoice = makeInvoice({ dueDate: "2026-01-01T00:00:00.000Z" });
  const customer = makeCustomer();
  const msg = renderReminderMessage(invoice, customer, { channel: DeliveryChannel.EMAIL });
  assert.match(msg.body, /Overdue/);
});

test("renderReminderMessage carries the eTIMS reference through", () => {
  const invoice = makeInvoice({ etimsReference: "ETIM-2027-0001-0001" });
  const customer = makeCustomer();
  const msg = renderReminderMessage(invoice, customer, { channel: DeliveryChannel.EMAIL });
  assert.match(msg.body, /eTIMS reference: ETIM-2027-0001-0001/);
});

test("renderReminderMessage renders an SMS subject with the balance due", () => {
  const invoice = makeInvoice();
  const customer = makeCustomer();
  const msg = renderReminderMessage(invoice, customer, { channel: DeliveryChannel.SMS });
  assert.match(msg.subject, /1,200/);
});

// ---------------------------------------------------------------------------
// Combined: schedule decision with eligibility (reminders stop when paid)
// ---------------------------------------------------------------------------

test("a reminder does not fire for a paid invoice even on the target day", () => {
  // due 2027-01-31, offset -3 => target 2027-01-28
  const paid = makeInvoice({ status: "PAID", balanceDue: "0" });
  // Eligibility gate stops it before the schedule decision.
  assert.equal(isReminderEligible({ status: paid.status, balanceDue: paid.balanceDue }), false);
  // And the schedule decision itself also stops on paidOrCancelled.
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: paid.dueDate,
    now: "2027-01-28T09:00:00.000Z",
    optOut: false,
    paidOrCancelled: true,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "no_longer_due");
});

test("a reminder fires for an eligible invoice on the target day", () => {
  const invoice = makeInvoice({ status: "OVERDUE", balanceDue: "1200" });
  assert.equal(isReminderEligible({ status: invoice.status, balanceDue: invoice.balanceDue }), true);
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: invoice.dueDate,
    now: "2027-01-28T09:00:00.000Z",
    optOut: false,
    paidOrCancelled: false,
  });
  assert.equal(r.send, true);
});
