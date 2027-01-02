# eTIMS skeleton (status: NOT COMPLIANT)

## What exists
- `src/lib/etims/index.ts`: types and stubs only. `submitInvoice` never calls KRA. It returns `not_configured` while no tenant config exists, and `not_implemented` after that.
- No database table, no queue, no KRA credentials, no sandbox tests.

## Required before any compliance claim
1. KRA eTIMS onboarding for the tenant's PIN and branch, with sandbox credentials held in a secret store.
2. Confirmed API contract from KRA's current specification (not from memory or third-party docs).
3. Invoice payload mapping: seller/buyer PIN, item tax classes (VAT 16%, zero-rated, exempt), invoice numbering, and credit-note linkage.
4. Retry, idempotency, and reconciliation of KRA-issued control numbers against Aide invoices.
5. Certification or acceptance testing performed by KRA, with evidence recorded in `docs/architecture/`.

## Until then
- Do not show eTIMS status as active in the UI or in marketing copy.
- Tax rates used in invoices come from configuration, not from this module.
