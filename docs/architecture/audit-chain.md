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

## Deferred work (landed as phase 2)

The remaining acceptance criteria of issue #111 (DB-level append-only
enforcement, retention/legal-hold, break-glass events and evidence packaging)
landed as a follow-up slice:

- **DB-level append-only enforcement**
  `prisma/migrations/20261130030000_aide_ent06_retention_legalhold/migration.sql`
  defines a `BEFORE UPDATE OR DELETE` trigger (`aide_audit_append_only_trigger`)
  on `AuditEvent` that throws unless the connection set
  `SET LOCAL "aide.allow_audit_override" = 'true'` in-transaction. The only
  legitimate delete path — the audited retention purge — does exactly that and
  records a `retention.purge` audit event in the same transaction.
- **Retention policy** — `AuditRetentionPolicy` (one per business, unique
  `businessId`): `minRetentionDays` (default 2555) / `maxRetentionDays`.
  `src/lib/retention.mjs` implements `shouldPurge` (floored whole-day boundary)
  and `partitionRetention`; `POST /api/audit/retention/purge` runs a dry-run or
  real purge under the override GUC, capping recorded ids at 50.
- **Legal holds** — `LegalHold` with hold scopes `all | entityType | entityId |
  dateRange`, union semantics over active holds. `GET/POST
  /api/audit/legal-hold` and `POST /api/audit/legal-hold/[id]/release`.
- **Break-glass** — `BreakGlassGrant` (grantor/grantee, targetRole, reason,
  reasonCode, expiresAt, active). `GET/POST /api/audit/break-glass`, `POST
  /api/audit/break-glass/[id]/use` and `[id]/revoke`. Every grant/use/revoke
  writes a chained audit event. Requires `SETTINGS_UPDATE`; grants are
  business-scoped and the grantee must be a member of that business.
- **Evidence packaging** — `src/lib/evidence.mjs`: deterministic self-contained
  packages (`version: 1`) that sort events ascending, recompute the chain,
  include per-event `prevHash`/`hash`/`verified`, a folded `checksum` and an
  optional HMAC-SHA-256 signature (`AUDIT_EVIDENCE_SECRET` when `?sign=1`).
  `verifyEvidencePackage()` re-verifies independently. `GET /api/audit/evidence`
  returns it as a downloadable JSON file; the audit settings page offers plain
  and signed export.
- Settings → Audit Trail “Retention & Legal Holds” page
  (`/dashboard/settings/audit/policy`) manages the policy, holds and lists
  break-glass grants.

Unit tests: `scripts/tests/retention.test.mjs` (7) and
`scripts/tests/evidence.test.mjs` (5).

## Not included yet

Privileged/break-glass recording coverage review, redaction of secrets in audit
payloads, and retry/concurrency guarantees remain open residual gaps of #111.
