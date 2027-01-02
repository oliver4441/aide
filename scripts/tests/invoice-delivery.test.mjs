import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DeliveryChannel,
  DeliveryStatus,
  addDecimals,
  canonicalDecimal,
  decimalsEqual,
  buildDeliveryIdempotencyKey,
  formatAmount,
  isValidRecipient,
  renderInvoiceMessage,
  resolveRecipient,
  shouldSendReminder,
  sumLines,
  validateDelivery,
} from "../../src/lib/delivery/deliveryCore.mjs";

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
    lines: [
      { description: "Widget", quantity: "2", unitPrice: "500.00", amount: "1000.00" },
    ],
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
// Money helpers (exact decimal, no floats)
// ---------------------------------------------------------------------------

test("canonicalDecimal normalises plain decimals and rejects junk", () => {
  assert.equal(canonicalDecimal("1200.00"), "1200.00");
  assert.equal(canonicalDecimal("  +1,250.5 "), "NaN");
  assert.equal(canonicalDecimal("abc"), "NaN");
  assert.equal(canonicalDecimal(0), "0");
});

test("decimalsEqual compares exact value regardless of trailing zeros", () => {
  assert.equal(decimalsEqual("1200.00", "1200"), true);
  assert.equal(decimalsEqual("1200.00", "1200.01"), false);
  assert.equal(decimalsEqual("0.1", "0.10"), true);
  assert.equal(decimalsEqual("1000.00", "1000.005"), false);
});

test("addDecimals adds exactly without float drift", () => {
  assert.equal(addDecimals("1000.00", "200.00"), "1200.0000");
  assert.equal(addDecimals("0.1", "0.2"), "0.3000");
  assert.equal(decimalsEqual(addDecimals("0.1", "0.2"), "0.3"), true);
});

test("formatAmount groups thousands and handles currency symbols", () => {
  assert.equal(formatAmount("1250.5", "KSh"), "KSh 1,250.5");
  assert.equal(formatAmount("1200", "KES"), "KES 1,200");
  assert.equal(formatAmount("-1250.5", "KSh"), "-KSh 1,250.5");
});

test("sumLines totals line amounts exactly", () => {
  const lines = [
    { description: "a", quantity: "1", unitPrice: "100.00", amount: "100.00" },
    { description: "b", quantity: "2", unitPrice: "50.25", amount: "100.50" },
  ];
  assert.equal(decimalsEqual(sumLines(lines), "200.50"), true);
});

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

test("buildDeliveryIdempotencyKey is stable and channel/recipient aware", () => {
  const a = buildDeliveryIdempotencyKey({
    invoiceId: "inv_1",
    channel: DeliveryChannel.EMAIL,
    recipient: "Orders@Acme.example",
  });
  const b = buildDeliveryIdempotencyKey({
    invoiceId: "inv_1",
    channel: DeliveryChannel.EMAIL,
    recipient: "orders@acme.example",
  });
  const c = buildDeliveryIdempotencyKey({
    invoiceId: "inv_1",
    channel: DeliveryChannel.SMS,
    recipient: "+254700000000",
  });
  assert.equal(a, b, "case-insensitive recipient must produce the same key");
  assert.notEqual(a, c, "different channel must produce a different key");
});

test("buildDeliveryIdempotencyKey honours a client attempt token", () => {
  const withToken = buildDeliveryIdempotencyKey({
    invoiceId: "inv_1",
    channel: DeliveryChannel.EMAIL,
    recipient: "orders@acme.example",
    attemptToken: "attempt-7",
  });
  const without = buildDeliveryIdempotencyKey({
    invoiceId: "inv_1",
    channel: DeliveryChannel.EMAIL,
    recipient: "orders@acme.example",
  });
  assert.notEqual(withToken, without);
});

// ---------------------------------------------------------------------------
// Recipient validation & consent
// ---------------------------------------------------------------------------

test("isValidRecipient validates email and phone per channel", () => {
  assert.equal(isValidRecipient(DeliveryChannel.EMAIL, "orders@acme.example"), true);
  assert.equal(isValidRecipient(DeliveryChannel.EMAIL, "not-an-email"), false);
  assert.equal(isValidRecipient(DeliveryChannel.SMS, "+254700000000"), true);
  assert.equal(isValidRecipient(DeliveryChannel.SMS, "123"), false);
  assert.equal(isValidRecipient(DeliveryChannel.SMS, "0700000000"), true);
});

test("resolveRecipient respects opt-out and missing contact", () => {
  const customer = makeCustomer();
  assert.equal(
    resolveRecipient(DeliveryChannel.EMAIL, customer, false),
    "orders@acme.example"
  );
  assert.equal(resolveRecipient(DeliveryChannel.EMAIL, customer, true), null);

  const noPhone = makeCustomer({ phone: null });
  assert.equal(resolveRecipient(DeliveryChannel.SMS, noPhone, false), null);
});

// ---------------------------------------------------------------------------
// Message rendering
// ---------------------------------------------------------------------------

test("renderInvoiceMessage includes the full invoice detail for email", () => {
  const invoice = makeInvoice();
  const customer = makeCustomer();
  const msg = renderInvoiceMessage(invoice, customer, { channel: DeliveryChannel.EMAIL });

  assert.match(msg.subject, /INV-2027-0001/);
  assert.match(msg.body, /Invoice INV-2027-0001/);
  assert.match(msg.body, /Issue date: 2027-01-01/);
  assert.match(msg.body, /Due date: 2027-01-31/);
  assert.match(msg.body, /Widget/);
  assert.match(msg.body, /Subtotal: KSh 1,000/);
  assert.match(msg.body, /Tax: KSh 200/);
  assert.match(msg.body, /Total: KSh 1,200/);
  assert.match(msg.body, /Balance due: KSh 1,200/);
  assert.doesNotMatch(msg.body, /eTIMS reference/, "no eTIMS line when absent");
});

test("renderInvoiceMessage carries the eTIMS reference through unchanged", () => {
  const invoice = makeInvoice({ etimsReference: "ETIM-2027-0001-0001" });
  const customer = makeCustomer();
  const msg = renderInvoiceMessage(invoice, customer, { channel: DeliveryChannel.EMAIL });
  assert.match(msg.body, /eTIMS reference: ETIM-2027-0001-0001/);
});

test("renderInvoiceMessage renders SMS subject with the balance due", () => {
  const invoice = makeInvoice();
  const customer = makeCustomer();
  const msg = renderInvoiceMessage(invoice, customer, { channel: DeliveryChannel.SMS });
  assert.match(msg.subject, /INV-2027-0001/);
  assert.match(msg.subject, /1,200/);
});

test("renderInvoiceMessage includes the pay link when provided", () => {
  const invoice = makeInvoice();
  const customer = makeCustomer();
  const msg = renderInvoiceMessage(invoice, customer, {
    channel: DeliveryChannel.EMAIL,
    payUrl: "https://pay.example/inv/1",
  });
  assert.match(msg.body, /Pay now: https:\/\/pay\.example\/inv\/1/);
});

// ---------------------------------------------------------------------------
// Validation & consistency
// ---------------------------------------------------------------------------

test("validateDelivery rejects an invalid channel", () => {
  const r = validateDelivery({
    request: { channel: "CARRIER_PIGEON", recipient: "x@y.z" },
    invoice: makeInvoice(),
    customer: makeCustomer(),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "invalid_channel");
});

test("validateDelivery rejects a malformed recipient", () => {
  const r = validateDelivery({
    request: { channel: DeliveryChannel.EMAIL, recipient: "nope" },
    invoice: makeInvoice(),
    customer: makeCustomer(),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "invalid_recipient");
});

test("validateDelivery rejects cross-tenant invoice/customer", () => {
  const r = validateDelivery({
    request: { channel: DeliveryChannel.EMAIL, recipient: "orders@acme.example" },
    invoice: makeInvoice({ businessId: "biz_2" }),
    customer: makeCustomer({ businessId: "biz_1" }),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "cross_tenant");
});

test("validateDelivery rejects an amount mismatch (tampered total)", () => {
  const r = validateDelivery({
    request: { channel: DeliveryChannel.EMAIL, recipient: "orders@acme.example" },
    invoice: makeInvoice({ total: "9999.00" }), // does not equal subtotal + tax
    customer: makeCustomer(),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "amount_mismatch");
});

test("validateDelivery rejects line items that do not reconcile to the total", () => {
  const r = validateDelivery({
    request: { channel: DeliveryChannel.EMAIL, recipient: "orders@acme.example" },
    invoice: makeInvoice({ lines: [] }), // sum(lines)=0 + tax=200 != total=1200
    customer: makeCustomer(),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "amount_mismatch");
});

test("validateDelivery accepts a reconciled invoice", () => {
  const r = validateDelivery({
    request: { channel: DeliveryChannel.EMAIL, recipient: "orders@acme.example" },
    invoice: makeInvoice(),
    customer: makeCustomer(),
  });
  assert.deepEqual(r, { ok: true });
});

// ---------------------------------------------------------------------------
// Reminder scheduling (Phase 2 core)
// ---------------------------------------------------------------------------

test("shouldSendReminder sends on the configured day before due date", () => {
  // due 2027-01-31, offset -3 => target 2027-01-28
  const due = "2027-01-31T12:00:00.000Z";
  const now = "2027-01-28T09:00:00.000Z";
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: due,
    now,
    optOut: false,
    paidOrCancelled: false,
  });
  assert.equal(r.send, true);
});

test("shouldSendReminder does not fire on the wrong day", () => {
  const due = "2027-01-31T12:00:00.000Z";
  const now = "2027-01-27T09:00:00.000Z"; // one day early
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: due,
    now,
    optOut: false,
    paidOrCancelled: false,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "not_due_yet");
});

test("shouldSendReminder respects opt-out", () => {
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: "2027-01-31T12:00:00.000Z",
    now: "2027-01-28T09:00:00.000Z",
    optOut: true,
    paidOrCancelled: false,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "opted_out");
});

test("shouldSendReminder stops once the invoice is paid or cancelled", () => {
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: "2027-01-31T12:00:00.000Z",
    now: "2027-01-28T09:00:00.000Z",
    optOut: false,
    paidOrCancelled: true,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "no_longer_due");
});

test("shouldSendReminder pauses during a quiet-hours window", () => {
  const due = "2027-01-31T12:00:00.000Z";
  const now = "2027-01-28T23:00:00.000Z"; // 23:00 UTC, inside 22:00–06:00
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: due,
    now,
    quietStart: "22:00",
    quietEnd: "06:00",
    optOut: false,
    paidOrCancelled: false,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "quiet_hours");
});

test("shouldSendReminder allows sends outside quiet hours", () => {
  const due = "2027-01-31T12:00:00.000Z";
  const now = "2027-01-28T10:00:00.000Z"; // 10:00 UTC, outside 22:00–06:00
  const r = shouldSendReminder({
    offsetDays: -3,
    dueDate: due,
    now,
    quietStart: "22:00",
    quietEnd: "06:00",
    optOut: false,
    paidOrCancelled: false,
  });
  assert.equal(r.send, true);
});

// ---------------------------------------------------------------------------
// Delivery status vocabulary
// ---------------------------------------------------------------------------

test("DeliveryStatus and DeliveryChannel enums match the schema", () => {
  assert.deepEqual(Object.values(DeliveryStatus), [
    "QUEUED",
    "SENT",
    "DELIVERED",
    "FAILED",
    "SUPPRESSED",
  ]);
  assert.deepEqual(Object.values(DeliveryChannel), ["EMAIL", "SMS"]);
});
