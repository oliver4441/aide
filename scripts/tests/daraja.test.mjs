import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDarajaPhone,
  buildDarajaPassword,
  darajaTimestamp,
  toWholeShillings,
  buildStkPushPayload,
  buildStkQueryPayload,
  isAccepted,
  extractCheckout,
  parseStkResult,
  parseDarajaCompactDate,
  mapResultCode,
  isSettled,
  redactStkBody,
  maskMsisdn,
  checkoutExpiresAt,
  buildEventId,
  buildInvoiceNumber,
  STK_MAX_AMOUNT,
} from '../../src/lib/darajaCore.mjs';

// --- phone normalisation ---------------------------------------------------

test('normalizeDarajaPhone accepts every common Kenyan input form', () => {
  const inputs = [
    '0712345678',
    '+254712345678',
    '254712345678',
    '254 712 345 678',
    '0712-345-678',
    '712345678', // 9-digit local
    '0112345678', // Safaricom 01 range
  ];
  for (const input of inputs) {
    const result = normalizeDarajaPhone(input);
    assert.equal(result.ok, true, `expected ${input} to be ok`);
    assert.match(result.msisdn, /^254[71]\d{8}$/);
  }
});

test('normalizeDarajaPhone converts local and 0X forms to 254', () => {
  assert.equal(normalizeDarajaPhone('0722111222').msisdn, '254722111222');
  assert.equal(normalizeDarajaPhone('0111222333').msisdn, '254111222333');
});

test('normalizeDarajaPhone rejects non-Safaricom and malformed numbers', () => {
  assert.equal(normalizeDarajaPhone('').ok, false);
  assert.equal(normalizeDarajaPhone('12345').ok, false);
  assert.equal(normalizeDarajaPhone('254900000000').ok, false); // 2549 not 2547/2541
  assert.equal(normalizeDarajaPhone('071234').ok, false);
  assert.equal(normalizeDarajaPhone(null).ok, false);
  assert.match(normalizeDarajaPhone('254900000000').error, /Safaricom/);
});

// --- timestamp + password --------------------------------------------------

test('darajaTimestamp formats as YYYYMMDDHHmmss in Africa/Nairobi (UTC+3)', () => {
  // 2026-01-05T00:30:00Z is 03:30 in Nairobi.
  const ts = darajaTimestamp(new Date(Date.UTC(2026, 0, 5, 0, 30, 0)));
  assert.equal(ts, '20260105033000');
  assert.match(ts, /^\d{14}$/);
});

test('buildDarajaPassword base64-encodes shortcode+passkey+timestamp', () => {
  const password = buildDarajaPassword('174379', 'SECRET', '20260105033000');
  assert.equal(Buffer.from(password, 'base64').toString('utf8'), '174379SECRET20260105033000');
});

// --- amount ----------------------------------------------------------------

test('toWholeShillings rounds and bounds the charge', () => {
  assert.equal(toWholeShillings('1500'), 1500);
  assert.equal(toWholeShillings(1499.6), 1500);
  assert.equal(toWholeShillings(250000), 250000);
  assert.throws(() => toWholeShillings(0), /at least/);
  assert.throws(() => toWholeShillings(STK_MAX_AMOUNT + 1), /at most/);
  assert.throws(() => toWholeShillings('abc'), /number/);
});

// --- request payloads ------------------------------------------------------

test('buildStkPushPayload emits Daraja PascalCase fields with matched timestamp', () => {
  const payload = buildStkPushPayload({
    shortcode: '174379',
    passkey: 'PK',
    callbackUrl: 'https://aide.example.com/api/billing/confirmations',
    phoneNumber: '254712345678',
    amount: 1500,
    accountReference: 'AIDE-0001',
    transactionDesc: 'Professional plan',
    at: new Date(Date.UTC(2026, 0, 5, 0, 30, 0)),
  });
  assert.equal(payload.BusinessShortCode, 174379);
  assert.equal(payload.Amount, 1500);
  assert.equal(payload.Timestamp, '20260105033000');
  assert.equal(payload.PartyA, '254712345678');
  assert.equal(payload.PhoneNumber, '254712345678');
  assert.equal(payload.TransactionType, 'CustomerPayBillOnline');
  assert.equal(payload.AccountReference, 'AIDE-0001');
  assert.equal(payload.TransactionDesc.length, 13); // clamped to 13
  assert.equal(payload.Password, Buffer.from('174379PK20260105033000', 'utf8').toString('base64'));
});

test('buildStkQueryPayload targets the CheckoutRequestID', () => {
  const payload = buildStkQueryPayload({
    shortcode: '174379',
    passkey: 'PK',
    checkoutRequestId: 'ws_CO_123',
    at: new Date(Date.UTC(2026, 0, 5, 3, 30, 0)),
  });
  assert.equal(payload.CheckoutRequestID, 'ws_CO_123');
  assert.equal(payload.Timestamp, '20260105063000'); // +3 again from a UTC noon? (03:30Z -> 06:30 EAT)
});

// --- synchronous response --------------------------------------------------

test('isAccepted only true for ResponseCode "0" (string or number)', () => {
  assert.equal(isAccepted({ ResponseCode: '0' }), true);
  assert.equal(isAccepted({ ResponseCode: 0 }), true);
  assert.equal(isAccepted({ ResponseCode: '1' }), false);
  assert.equal(isAccepted({}), false);
});

test('extractCheckout reads the checkout identifiers', () => {
  const data = {
    MerchantRequestID: '29115-34620561-1',
    CheckoutRequestID: 'ws_CO_191220191020363925',
    ResponseCode: '0',
    ResponseDescription: 'Success',
    CustomerMessage: 'Request accepted',
  };
  const out = extractCheckout(data);
  assert.equal(out.checkoutRequestId, 'ws_CO_191220191020363925');
  assert.equal(out.merchantRequestId, '29115-34620561-1');
});

// --- callback / query parsing ---------------------------------------------

test('parseStkResult reads a successful callback with metadata', () => {
  const body = {
    Body: {
      stkCallback: {
        MerchantRequestID: 'm-1',
        CheckoutRequestID: 'ws_CO_success',
        ResultCode: 0,
        ResultDesc: 'The service request is processed successfully.',
        CallbackMetadata: {
          Item: [
            { Name: 'Amount', Value: 1500 },
            { Name: 'MpesaReceiptNumber', Value: 'LGR7OWQX0R' },
            { Name: 'TransactionDate', Value: 20260105103000 },
            { Name: 'PhoneNumber', Value: 254712345678 },
          ],
        },
      },
    },
  };
  const parsed = parseStkResult(body);
  assert.equal(parsed.checkoutRequestId, 'ws_CO_success');
  assert.equal(parsed.resultCode, '0');
  assert.equal(parsed.receiptNumber, 'LGR7OWQX0R');
  assert.equal(parsed.amount, 1500);
  assert.equal(parsed.phone, '254712345678');
});

test('parseStkResult tolerates a failure callback with no metadata (never throws)', () => {
  const body = {
    Body: {
      stkCallback: {
        CheckoutRequestID: 'ws_CO_cancel',
        ResultCode: 1032,
        ResultDesc: 'Request cancelled by user',
      },
    },
  };
  const parsed = parseStkResult(body);
  assert.equal(parsed.resultCode, '1032');
  assert.equal(parsed.receiptNumber, null);
  assert.equal(parsed.amount, null);
});

test('parseStkResult reads a stkCheckoutQuery response', () => {
  const body = {
    Body: {
      stkCheckoutQuery: {
        CheckoutRequestID: 'ws_CO_q',
        ResultCode: 0,
        ResultDesc: 'Success',
      },
    },
  };
  const parsed = parseStkResult(body);
  assert.equal(parsed.checkoutRequestId, 'ws_CO_q');
  assert.equal(parsed.resultCode, '0');
});

test('parseDarajaCompactDate interprets Kenya time as UTC-3h', () => {
  const date = parseDarajaCompactDate(20260105103000);
  assert.ok(date instanceof Date);
  assert.equal(date.toISOString(), '2026-01-05T07:30:00.000Z');
  assert.equal(parseDarajaCompactDate('nope'), null);
});

// --- result-code mapping ---------------------------------------------------

test('mapResultCode classifies the common outcomes', () => {
  assert.equal(mapResultCode(0).state, 'PAID');
  assert.equal(mapResultCode('0').state, 'PAID');
  assert.equal(mapResultCode(1032).state, 'CANCELED');
  assert.equal(mapResultCode(1037).state, 'EXPIRED');
  assert.equal(mapResultCode(1).state, 'FAILED');
  assert.equal(mapResultCode(2001).state, 'FAILED');
  assert.equal(mapResultCode(null).state, 'PENDING');
  assert.equal(mapResultCode('Pending').state, 'PENDING');
});

test('mapResultCode returns a customer-facing message', () => {
  assert.match(mapResultCode(1032).message, /cancel/i);
  assert.match(mapResultCode(2001).message, /PIN/i);
});

test('isSettled is true only for terminal states', () => {
  assert.equal(isSettled('PAID'), true);
  assert.equal(isSettled('FAILED'), true);
  assert.equal(isSettled('EXPIRED'), true);
  assert.equal(isSettled('PENDING'), false);
});

// --- redaction + masking ---------------------------------------------------

test('redactStkBody masks the phone and drops raw secrets', () => {
  const summary = redactStkBody({
    checkoutRequestId: 'ws_1',
    merchantRequestId: 'm_1',
    resultCode: '0',
    resultDesc: 'Success',
    receiptNumber: 'ABC123',
    amount: 1500,
    phone: '254712345678',
  });
  assert.equal(summary.phone, '••••5678');
  assert.equal(summary.receiptNumber, 'ABC123');
  assert.equal('rawPassword' in summary, false);
});

test('maskMsisdn keeps only the last four digits', () => {
  assert.equal(maskMsisdn('254712345678'), '••••5678');
  assert.equal(maskMsisdn('12'), '••••');
});

// --- expiry + idempotency + invoice numbers -------------------------------

test('checkoutExpiresAt adds the prompt TTL in seconds', () => {
  const base = new Date('2026-01-05T00:00:00.000Z');
  assert.equal(checkoutExpiresAt(base).toISOString(), '2026-01-05T00:01:50.000Z'); // 110s
  assert.equal(checkoutExpiresAt(base, 30).toISOString(), '2026-01-05T00:00:30.000Z');
});

test('buildEventId is stable per checkout + outcome, distinct per outcome', () => {
  assert.equal(buildEventId('ws_1', '0'), 'daraja:stk:ws_1:0');
  assert.equal(buildEventId('ws_1', '0'), buildEventId('ws_1', 0));
  assert.notEqual(buildEventId('ws_1', '0'), buildEventId('ws_1', '1032'));
  assert.equal(buildEventId('ws_1', null), 'daraja:stk:ws_1:pending');
});

test('buildInvoiceNumber is deterministic and padded', () => {
  assert.equal(buildInvoiceNumber(new Date('2026-12-29T00:00:00Z'), 7), 'AIDE-20261229-0007');
  assert.equal(buildInvoiceNumber('2026-01-05T00:00:00Z', 1234), 'AIDE-20260105-1234');
});
