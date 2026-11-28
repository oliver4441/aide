# Admin Console — Platform Console Epic (issues #144 / #145 / #150)

## What this commit delivers

A first admin console for the platform: identity, permissions, and
read-only-ish operational pages backed by real admin API routes. Scope
follows the platform-admin epic: the console surfaces organizations,
subscriptions, plans, and billing events/invoices, and the admin
library layer (`platformAdmin`, `platformAuth`, `platformBilling`,
`platformPlans`) that the routes and pages consume.

## Architecturally important choices

- **Auth model is dual**: admins authenticate against the `Admin` table
  (allowlisted emails from `ADMIN_EMAILS`); everyone else uses `User`.
  `src/lib/platformAuth.ts` mirrors the existing NextAuth credentials
  shape so the admin routes can validate credentials and resolve an
  admin identity without importing the web session machinery.
- **Role → permission matrix** in `platformAdmin.mjs`:
  `SUPER_ADMIN`, `ADMIN`, `SUPPORT`. The matrix is the single source of
  truth for what each role may do; routes call `requireAdminRole` +
  `requirePermission` and never hardcode allowlists again.
- **Tenant isolation stays enforced**: admin routes still go through
  `requireBusiness()` / membership checks where they touch business-scoped
  data. Admin status never bypasses a membership gate.
- **Pages are thin**: each admin page fetches one or two admin API routes
  and renders through the shared `AdminUi` + `AdminShell` primitives.
  `AdminShell` fetches `/api/admin/me` once and drives the nav rail from
  the resolved permissions; pages read `permissions` from the shell context
  where they need to hide actions, not re-fetch identity.
- **Prisma schema** adds the 8 Platform models + 6 Platform enums from the
  platform-billing work, plus `Organization` billing relations
  (`billingEmail`, `platformSubscription`, `platformInvoices`,
  `platformEvents`, `platformNotes`) and `User.onboarding*`
  fields (default `NOT_ELIGIBLE`). The `OfficeSupplyPoll` model often
  appears in diagnostic noise only — it is not part of this schema.

## Files in this commit

### Shell + primitives
- `src/app/dashboard/admin/layout.tsx` — mounts `AdminShell`.
- `src/components/admin/AdminShell.tsx` — admin chrome: `/api/admin/me`
  identity, role-gated collapsible nav rail, sign-out.
- `src/components/admin/AdminSearch.tsx` — restored admin search widget.
- `src/components/admin/AdminUi.tsx` — shared primitives:
  `money`, `shortDate`, `shortDateTime`, `daysFromNow`, `StatusBadge`,
  `PageHeader`, `MetricCard`, `Panel`, `EmptyState`, `ErrorState`,
  `LoadingBlock`, `FilterBar`, `Field`, `inputClass`, `Table` (columns /
  data / pagination overloads), `Pagination`, `ConfirmDialog`, `Toast`,
  `DetailList`, `Timeline`, `UsageBar`.

### Admin API routes (real server responses — pages match these shapes)
- `src/app/api/admin/me/route.ts`
- `src/app/api/admin/organizations/route.ts`
- `src/app/api/admin/organizations/[id]/route.ts`
- `src/app/api/admin/subscriptions/route.ts`
- `src/app/api/admin/subscriptions/[id]/route.ts`
- `src/app/api/admin/billing/invoices/route.ts`
- `src/app/api/admin/billing/events/route.ts`
- `src/app/api/admin/billing/events/[id]/route.ts`
- `src/app/api/admin/plans/route.ts`
- `src/app/api/admin/plans/[key]/route.ts`
- `src/app/api/admin/plans/[key]/versions/route.ts`
- `src/app/api/admin/overview/route.ts`
- `src/app/api/admin/stats/route.ts`
- `src/app/api/admin/notes/route.ts`

### Admin pages
- `src/app/dashboard/admin/billing/page.tsx`
- `src/app/dashboard/admin/billing/events/page.tsx`
- `src/app/dashboard/admin/billing/events/[id]/page.tsx`
- `src/app/dashboard/admin/organizations/page.tsx`
- `src/app/dashboard/admin/organizations/[id]/page.tsx`
- `src/app/dashboard/admin/plans/page.tsx`
- `src/app/dashboard/admin/plans/[key]/page.tsx`
- `src/app/dashboard/admin/subscriptions/page.tsx`
- `src/app/dashboard/admin/subscriptions/[id]/page.tsx`

### Platform library layer
- `src/lib/platformAdmin.mjs`
- `src/lib/platformAuth.ts`
- `src/lib/platformBilling.mjs`
- `src/lib/platformPlans.mjs`

### Schema + migrations + tests + seed
- `prisma/schema.prisma` (Platform models/enums + Organization billing
  relations + User onboarding fields)
- `prisma/migrations/20261127120000_aide_admin_platform_billing/`
- `scripts/seed-platform-billing.mjs`
- `scripts/tests/platform-admin.test.mjs`
- `scripts/tests/platform-billing.test.mjs`
- `scripts/tests/platform-plans.test.mjs`
- `scripts/tests/onboarding-state.test.mjs`

### Docs
- `docs/admin-console.md`

## Notably NOT in this commit (out of scope or unrecoverable)

- **`src/lib/paystack.ts`** — blob `7d2c98b7faa1eaf0eab1448e26818e9177d55406`
  is corrupt/missing from the object store and the on-disk copy is a
  0-byte stub. No recovered admin code imports it. Excluded; will need a
  real Paystack adapter restore from a healthy tree blob before any
  Paystack-scoped work.
- **`src/lib/entitlements.ts`** — does not exist on disk and is never
  imported. "Entitlements" in this commit refers to the per-plan feature
  switches object field on `PlanVersion`, not a file.
- **`src/app/api/admin/readiness/route.ts`** — restored `.recover/from2d0`
  did not contain it; treated as out of scope for this commit.
- **`src/app/api/onboarding/route.ts`, `src/lib/onboardingState.mjs`,
  `docs/authentication-onboarding.md`** — held back; not part of the
  admin-console platform scope.
- **`prisma/migrations/20261128000000_aide_ent04_totp_mfa/`** — TOTP/MFA
  migration, upstream addition, excluded.
- **`src/lib/mfa.ts`, `src/lib/totp.mjs`, `src/lib/mobileAuth.ts`** —
  excluded (stale-base donations / upstream additions without a clean
  recovery path for this commit).
- **`tailwind.config.ts`, `components.json`** — excluded.
- **`docs/authentication-onboarding.md`** — excluded.
- **`src/components/tour/`** — excluded.
- **`tmp/*.prisma`, `tmp/*.json`** — scratch artifacts, never committed.
- **`.recover/`, `.claude/`** — untracked backups, never committed.

## Tests

```
npx tsx scripts/tests/platform-admin.test.mjs     # 6 pass
npx tsx scripts/tests/platform-billing.test.mjs   # 16 pass
npx tsx scripts/tests/platform-plans.test.mjs     # 11 pass
npx tsx scripts/tests/onboarding-state.test.mjs    # 3 pass
```

36 tests total, 0 failures. `prisma generate` succeeds against the
appended schema.

## Recovery notes

This commit was rebuilt from `origin/master` after the working branch
suffered corrupt git objects (missing blobs, zero-byte stubs). Recoverable
files were pulled from `.recover/from2d0` and surviving commit trees.
Two lib blobs — Paystack (`7d2c98b7...`) and entitlements — are either
unrecoverable or out of scope and were deliberately dropped rather than
shipping stubs.
