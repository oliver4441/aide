# AIDE-ENT-06 — tamper-evident audit trail

Partial implementation of issue #111, building on the existing `AuditEvent` table and
`recordAudit()` helper.

## What landed

- `src/lib/auditChain.mjs` — pure SHA-256 hash chain helpers: canonical payload,
  `hashEvent`, `buildChain`, `verifyChain`. Each event stores
  `hash = H(canonical payload || prevHash)` and its predecessor's hash. The
  field order (`CHAIN_CANONICAL_FIELDS`) is a permanent contract — changing it
  invalidates every stored hash.
- `prisma/migrations/20261129000000_aide_ent06_audit_chain/migration.sql` —
  adds `hash` / `prevHash` (NOT NULL) to `AuditEvent`. Pre-chain rows are
  backfilled with placeholder `0`; verification re-chains leading placeholders
  from genesis while treating any placeholder *after* a real chained row as
  tampering.
- `src/lib/audit.ts` — `recordAudit()` now computes the chain under a per-tenant
  Postgres advisory lock inside a transaction (`pg_advisory_xact_lock` on a
  hashed tenant key). This serializes concurrent audit writes so two rows can
  never share a predecessor. The timestamp is captured *after* acquiring the
  lock and the predecessor is the **last** row in verification order
  (`createdAt desc, id desc`), so a concurrent close or insert cannot break
  the link. Audit errors remain swallowed so they never break the business
  operation they describe.
- `GET /api/audit` — tenant-scoped search (`q`, `action`, `entityType`,
  `actorId`, `dateFrom`, `dateTo`, pagination) and `?export=csv` via the existing
  formula-injection-safe `buildFinancialCsv` helper.
- `GET /api/audit/verify` — recomputes the chain for the caller's business,
  returning `{ valid, events, chainRoot }` or the first broken index/id.
- `/dashboard/settings/audit` — audit history UI with search, CSV export and a
  "Verify chain" action; linked from Settings → Audit Trail.
- `scripts/tests/audit-chain.test.mjs` — 7 tests: determinism, full-chain
  verification, middle-row tampering, historical-row tampering, rewritten
  `prevHash`, backfill placeholder rules, genesis marker.

## Authorization

Both endpoints use `resolveRbacContext()` + `assertPermission(REPORT_READ ||
SETTINGS_READ)`. The tenant predicate comes from `requireBusiness()`'s
membership-scoped `businessId`; callers cannot widen it with query params.

## Not included yet

Hash chaining covers the application-level audit trail. DB-level append-only
enforcement (revoke UPDATE/DELETE on the table from the app role), retention /
legal-hold policies, privileged-access (break-glass) events and evidence
packaging for external auditors remain future slices of #111.
