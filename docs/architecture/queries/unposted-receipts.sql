-- Read-only reconciliation: receipts recorded before cash-basis posting went live.
-- Each row is a PaymentAllocation with no journal entry under its idempotency key.
-- DO NOT auto-backfill. Each receipt needs an accounting decision about the period it
-- belongs to (the original paidAt may be in a closed period). Post corrections through
-- the approval flow, with the original date recorded.
--
-- Run against the production database in read-only mode.

SELECT
  pa."businessId",
  CASE WHEN pa."invoiceId" IS NULL THEN 'CUSTOMER_RECEIPT' ELSE 'INVOICE_RECEIPT' END AS kind,
  pa."id"            AS payment_id,
  pa."invoiceId",
  pa."customerId",
  pa."amount",
  pa."paymentMethod",
  pa."reference",
  pa."paidAt",
  CASE WHEN pa."invoiceId" IS NULL
       THEN 'customer_receipt:' || pa."id"
       ELSE 'invoice_payment:'  || pa."id"
  END AS expected_idempotency_key
FROM "PaymentAllocation" pa
WHERE NOT EXISTS (
  SELECT 1
  FROM "JournalEntry" je
  WHERE je."idempotencyKey" = CASE WHEN pa."invoiceId" IS NULL
                                   THEN 'customer_receipt:' || pa."id"
                                   ELSE 'invoice_payment:'  || pa."id"
                              END
)
ORDER BY pa."businessId", pa."paidAt";

-- Summary by business (for sizing the review):
-- SELECT pa."businessId", COUNT(*) AS receipts, SUM(pa."amount") AS total
-- FROM ( <query above> ) pa GROUP BY pa."businessId";
