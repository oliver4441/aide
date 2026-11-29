# Admin Console — Platform Console Epic (issues #144 / #145 / #150)

## What this commit delivers

A first admin console for the platform: identity, permissions, and
read-only-ish operational pages backed by real admin API routes. Scope
follows the platform-admin epic: the console surfaces organizations,
subscriptions, plans, and billing events/invoices, and the admin
library layer (`platformAdmin`, `platformAuth`, `platformBilling`,
`platformPlans`) that the routes and pages consume.

## Auth model

**Dual auth** — admins authenticate against the `Admin` table (allowlisted
emails from `ADMIN_EMAILS`); everyone else uses `User`. The session's
`role === "admin"` flag only says "this account signed in through the Admin
table". It is NOT the authorization decision: every request re-reads the
Admin row so a role change, demotion or deletion takes effect immediately
instead of waiting for the 30-day JWT to expire.

**Every admin route calls `requirePlatformAdmin(permission?)`** from
`src/lib/platformAuth.ts`:
1. Reads the NextAuth session.
2. Rejects with `401 { error: "..." }` if there is no session or the session
   role is not `"admin"`.
3. Re-reads the Admin row by session `id`; rejects with `401` if the row is
   gone (fail-closed).
4. If a `permission` was passed, checks `hasPermission(admin.role,
   permission)` and rejects with `403 { error: denialMessage(...) }` if the
   role lacks it.
5. Returns `{ admin: { id, email, name, role }, permissions: string[] }`.

**Error responses** (from `platformErrorResponse`):
- `401 { error: string }` — not signed in as a platform admin, or the Admin
  row no longer exists.
- `403 { error: string }` — signed in, but the role lacks the required
  permission (message is a safe denial that never reveals whether a record
  exists).
- `500 { error: "The console could not complete this request. Try again." }` —
  all other failures (prisma errors, etc.). The underlying error is logged to
  the server console, never sent to the client.

**Audit trail** — every read and write action calls `recordPlatformAudit`,
which creates a `PlatformAuditEvent` row. Audit writes are best-effort: a
failure there is logged and swallowed so it never breaks the operation it
describes. Raw provider payloads never reach the browser.

## Role → permission matrix

Source of truth: `src/lib/platformAdmin.mjs` (`PERMISSIONS`, `ROLE_PERMISSIONS`,
`permissionMatrix()`). The UI uses this to hide controls; the server re-enforces
every action.

**Roles** (`PLATFORM_ROLES`): `SUPER_ADMIN`, `ADMIN`, `SUPPORT`.

**Permissions** (`PERMISSIONS`):

| Permission | Label | SUPER_ADMIN | ADMIN | SUPPORT |
|---|---|---|---|---|
| `view.overview` | view the platform overview | ✓ | ✓ | ✓ |
| `view.organizations` | view organizations | ✓ | ✓ | ✓ |
| `view.subscriptions` | view subscriptions | ✓ | ✓ | ✓ |
| `view.plans` | view plans and entitlements | ✓ | ✓ | ✓ |
| `view.billing` | view billing and invoices | ✓ | ✓ | ✓ |
| `view.events` | view webhook events | ✓ | ✓ | ✓ |
| `view.reviews` | view reviews | ✓ | ✓ | ✓ |
| `manage.subscriptions` | manage subscriptions | ✓ | ✓ | — |
| `manage.plans` (publish) | publish plan versions | ✓ | — | — |
| `manage.events` (replay) | replay or reconcile webhook events | ✓ | — | — |
| `notes.create` | record support notes | ✓ | ✓ | ✓ |
| `data.export` | export platform data | ✓ | ✓ | — |

Rules of thumb:
- **SUPER_ADMIN** — everything. Publishes plans, replays webhook events.
- **ADMIN** — read-only across the board + manage subscriptions + record notes
  + export data. Cannot publish plans or replay events.
- **SUPPORT** — read-only + record notes only. Investigation, no writes beyond
  notes.

## Route table

All routes are `force-dynamic`. Base path: `/api/admin`. Auth: every route
requires a platform-admin session (step 1–3 above); routes that mutate or
access sensitive data add a permission check (step 4).

| Method | Path | Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/admin/me` | — (any admin) | Console shell identity + permissions + matrix |
| `GET` | `/api/admin/overview` | `view.overview` | Platform overview dashboard figures |
| `GET` | `/api/admin/organizations` | `view.organizations` | Organization directory (search, filter, paginate) |
| `GET` | `/api/admin/organizations/:id` | `view.organizations` | Single organization detail |
| `GET` | `/api/admin/subscriptions` | `view.subscriptions` | Subscription directory (search, filter, paginate) |
| `GET` | `/api/admin/subscriptions/:id` | `view.subscriptions` | Single subscription detail |
| `GET` | `/api/admin/plans` | `view.plans` | Plan catalogue (plans + versions, subscriber counts) |
| `GET` | `/api/admin/plans/:key` | `view.plans` | Single plan detail + version history |
| `PATCH` | `/api/admin/plans/:key` | `manage.plans` | Rename/re-describe a plan family |
| `POST` | `/api/admin/plans/:key/versions` | `manage.plans` | Publish a new immutable plan version |
| `GET` | `/api/admin/billing/invoices` | `view.billing` | Platform invoice directory (search, filter, paginate) |
| `GET` | `/api/admin/billing/events` | `view.events` | Webhook event directory (search, filter, paginate) |
| `GET` | `/api/admin/billing/events/:id` | `view.events` | Webhook event detail + redacted payload + history |
| `POST` | `/api/admin/billing/events/:id` | `manage.events` | Replay a failed/dead-lettered webhook event |
| `POST` | `/api/admin/notes` | `notes.create` | Record a support note against one record |

### Pages → route mapping

| Page | Route it fetches | Auth gate |
|---|---|---|
| `/dashboard/admin` (layout) | `/api/admin/me` (once, via AdminShell) | any admin |
| `/dashboard/admin/overview` | `/api/admin/overview` | `view.overview` |
| `/dashboard/admin/organizations` | `/api/admin/organizations` | `view.organizations` |
| `/dashboard/admin/organizations/[id]` | `/api/admin/organizations/:id` | `view.organizations` |
| `/dashboard/admin/subscriptions` | `/api/admin/subscriptions` | `view.subscriptions` |
| `/dashboard/admin/subscriptions/[id]` | `/api/admin/subscriptions/:id` | `view.subscriptions` |
| `/dashboard/admin/plans` | `/api/admin/plans` | `view.plans` |
| `/dashboard/admin/plans/[key]` | `/api/admin/plans/:key` (+ `PATCH`/`POST` from the page) | `view.plans` / `manage.plans` |
| `/dashboard/admin/billing` | `/api/admin/billing/invoices` | `view.billing` |
| `/dashboard/admin/billing/events` | `/api/admin/billing/events` | `view.events` |
| `/dashboard/admin/billing/events/[id]` | `/api/admin/billing/events/:id` (+ `POST` replay) | `view.events` / `manage.events` |

## API response shapes

### `GET /api/admin/me`

Console shell identity. Fetched once by `AdminShell` and used to drive the nav
rail and surface permissions.

```json
{
  "admin": {
    "id": "string",
    "email": "string",
    "name": "string",
    "role": "SUPER_ADMIN" | "ADMIN" | "SUPPORT"
  },
  "permissions": ["view.overview", "..."],
  "matrix": [
    { "role": "SUPER_ADMIN", "label": "Super admin", "permissions": ["view.overview", "..."] },
    { "role": "ADMIN", "label": "Admin", "permissions": ["view.overview", "..."] },
    { "role": "SUPPORT", "label": "Support", "permissions": ["view.overview", "..."] }
  ]
}
```

### `GET /api/admin/overview`

Platform overview dashboard. Every figure is from platform billing records or
an explicitly labelled operational aggregate. Merchant POS sales are returned
separately as `merchantVolume` and must never be presented as OMIX revenue.

Top-level shape:

```json
{
  "viewer": { "id": "...", "name": "...", "email": "...", "role": "...", "permissions": ["..."] },
  "generatedAt": "2026-11-29T...",
  "range": "7d" | "30d" | "90d",
  "platform": {
    "organizations": 12,
    "activeOrganizations": 9,
    "starterOrganizations": 3,
    "branches": 27,
    "users": 43,
    "products": 156,
    "reviews": 28,
    "avgReviewRating": 4.3
  },
  "subscriptions": {
    "total": 14,
    "byStatus": { "TRIALING": 3, "ACTIVE": 8, "PAST_DUE": 1, "GRACE_PERIOD": 0, "CANCELED": 1, "EXPIRED": 1 },
    "paidActive": 7,
    "trialing": 3,
    "trialsExpiringSoon": 2,
    "upcomingRenewals": 4,
    "pastDue": 1,
    "gracePeriod": 0,
    "canceled": 1,
    "expired": 1
  },
  "revenue": {
    "subscription": [
      { "currency": "KES", "mrr": 45000, "arr": 540000, "count": 8, "interval": "MONTHLY" }
    ],
    "merchantVolume": [
      { "currency": "KES", "amount": 284320, "sales": 142 }
    ],
    "merchantVolumeNote": "Merchant sales volume is money businesses recorded in their own POS..."
  },
  "billing": {
    "failedPayments": 2,
    "openInvoices": 5,
    "overdueInvoices": 1
  },
  "events": { "unresolved": 3 },
  "attention": [
    {
      "id": "payment-123",
      "kind": "failed_payment",
      "severity": "high",
      "title": "Failed payment · KES 10000.00",
      "detail": "Acme Org · invoice INV-0001",
      "href": "/dashboard/admin/billing?q=INV-0001"
    }
  ],
  "recentOrganizations": [ { "id": "...", "name": "...", "status": "ACTIVE", "createdAt": "...", "branches": 2, "plan": "Professional", "subscriptionStatus": "ACTIVE" } ],
  "activity": [ { "id": "...", "action": "admin.organization.view", "entityType": "Organization", "entityId": "...", "actorEmail": "...", "actorRole": "SUPER_ADMIN", "reason": null, "createdAt": "..." } ],
  "definitions": {
    "MRR": "Monthly recurring revenue from OMIX subscription billing...",
    "ARR": "MRR × 12 for the same subscriptions, in the same currency.",
    "ACTIVE_ORGANIZATION": "An organization with status Active that has at least one branch.",
    "PAID_SUBSCRIPTION": "An active subscription with a non-zero amount...",
    "STARTER_ORGANIZATION": "An organization with no subscription record...",
    "MERCHANT_SALES_VOLUME": "Total recorded by businesses' own POS sales...",
    "TRIAL_EXPIRING": "A trial ending within the next 7 days."
  },
  "totalPages": 1
}
```

`range` is normalized from `?range=` and may be `7d`, `30d`, or `90d`
(default).

### `GET /api/admin/organizations`

Organization directory (AIDE-ADMIN-04). Server-side search/filter/pagination so
the console never downloads the whole platform. `?q=` matches name, legal name,
slug, tax id and billing email.

Query params: `?q=&status=ACTIVE|ARCHIVED&plan=starter|professional|enterprise&subscription=ACTIVE|TRIALING|...&createdAfter=2026-01-01&page=1&pageSize=25&sort=createdAt|name|branches&dir=asc|desc`

```json
{
  "page": 1,
  "pageSize": 25,
  "total": 12,
  "totalPages": 1,
  "organizations": [
    {
      "id": "string",
      "name": "string",
      "legalName": "string | null",
      "slug": "string",
      "status": "ACTIVE" | "ARCHIVED",
      "baseCurrency": "KES",
      "billingEmail": "string | null",
      "createdAt": "2026-11-29T...",
      "branches": 2,
      "ownerName": "string | null",
      "ownerEmail": "string | null",
      "plan": "Starter" | "Professional" | "Enterprise",
      "planKey": "starter" | "professional" | "enterprise",
      "subscriptionId": "string | null",
      "subscriptionStatus": "TRIALING" | "ACTIVE" | ... | null,
      "amount": 0,
      "currency": "KES",
      "interval": "MONTHLY" | "YEARLY" | null,
      "trialEnd": "2026-12-29T...",
      "currentPeriodEnd": "2026-12-29T...",
      "cancelAtPeriodEnd": false
    }
  ]
}
```

### `GET /api/admin/organizations/:id`

Single organization detail (AIDE-ADMIN-04). Scoped to one org id: branches,
members, subscription, usage vs. limits, invoices, webhook events, notes and
audit trail. Nothing crosses into another organization's records.

```json
{
  "organization": {
    "id": "string",
    "name": "string",
    "legalName": "string | null",
    "slug": "string",
    "taxId": "string | null",
    "baseCurrency": "KES",
    "status": "ACTIVE" | "ARCHIVED",
    "billingEmail": "string | null",
    "createdAt": "2026-11-29T...",
    "updatedAt": "2026-11-29T..."
  },
  "counts": {
    "branches": 2,
    "warehouses": 1,
    "terminals": 3,
    "members": 6
  },
  "businesses": [
    {
      "id": "string",
      "name": "string",
      "type": "SALON" | "SHOP" | ...,
      "currency": "KSh",
      "createdAt": "2026-11-29T...",
      "products": 12,
      "sales": 48
    }
  ],
  "subscription": {
    "id": "string",
    "status": "ACTIVE",
    "provider": "stripe",
    "providerSubscriptionId": "string | null",
    "amount": 15000,
    "currency": "KES",
    "interval": "MONTHLY",
    "trialStart": "...",
    "trialEnd": "...",
    "currentPeriodStart": "...",
    "currentPeriodEnd": "...",
    "cancelAtPeriodEnd": false,
    "canceledAt": "...",
    "endedAt": "...",
    "localOverrideNote": "string | null",
    "createdAt": "...",
    "plan": { "id": "...", "key": "professional", "name": "Professional" },
    "planVersion": {
      "id": "...", "version": 2, "displayName": "Professional",
      "price": 15000, "currency": "KES", "interval": "MONTHLY",
      "trialDays": 0, "entitlements": { "pos": true, "reports": true },
      "limits": { "branches": 5, "members": 20 },
      "effectiveFrom": "...", "status": "PUBLISHED"
    }
  } | null,
  "usage": [
    { "key": "branches", "label": "Branches", "used": 2, "limit": 5, "unlimited": false, "overLimit": false },
    { "key": "members", "label": "Members", "used": 6, "limit": 20, "unlimited": false, "overLimit": false },
    { "key": "warehouses", "label": "Warehouses", "used": 1, "limit": null, "unlimited": true, "overLimit": false },
    { "key": "terminals", "label": "Terminals", "used": 3, "limit": null, "unlimited": true, "overLimit": false }
  ],
  "invoices": [ { "id": "...", "number": "INV-0001", "status": "OPEN", "amount": 15000, "amountPaid": 0, "currency": "KES", "issuedAt": "...", "dueAt": "...", "paidAt": null, "hostedUrl": "...", "payments": [...] } ],
  "events": [ { "id": "...", "providerEventId": "...", "type": "invoice.paid", "status": "SUCCEEDED", "attempts": 1, "receivedAt": "...", "processedAt": "..." } ],
  "notes": [ { "id": "...", "body": "Follow up on renewal.", "authorEmail": "admin@...", "createdAt": "..." } ],
  "audit": [ { "id": "...", "action": "admin.organization.view", "actorEmail": "...", "actorRole": "SUPER_ADMIN", "reason": null, "createdAt": "..." } ]
}
```

404: `{ error: "Organization not found." }`.

### `GET /api/admin/subscriptions`

Subscription directory (AIDE-ADMIN-04). Search by org name/slug or provider
subscription id. Filter by status, plan, interval.

Query params: `?q=&status=ACTIVE|TRIALING|PAST_DUE|GRACE_PERIOD|CANCELED|EXPIRED&plan=starter|professional|enterprise&interval=MONTHLY|YEARLY&page=1&pageSize=25&sort=renewal|created|amount&dir=asc|desc`

```json
{
  "page": 1,
  "pageSize": 25,
  "total": 14,
  "totalPages": 1,
  "summary": { "TRIALING": 3, "ACTIVE": 8, "PAST_DUE": 1, "GRACE_PERIOD": 0, "CANCELED": 1, "EXPIRED": 1 },
  "subscriptions": [
    {
      "id": "string",
      "status": "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD" | "CANCELED" | "EXPIRED",
      "amount": 15000,
      "currency": "KES",
      "interval": "MONTHLY" | "YEARLY",
      "trialStart": "...",
      "trialEnd": "...",
      "currentPeriodStart": "...",
      "currentPeriodEnd": "...",
      "cancelAtPeriodEnd": false,
      "canceledAt": "...",
      "endedAt": "...",
      "provider": "stripe",
      "providerSubscriptionId": "string | null",
      "localOverrideNote": "string | null",
      "createdAt": "...",
      "organization": { "id": "...", "name": "...", "status": "ACTIVE" },
      "plan": { "key": "professional", "name": "Professional" },
      "planVersion": { "version": 2, "displayName": "Professional" }
    }
  ]
}
```

### `GET /api/admin/subscriptions/:id`

Single subscription detail (AIDE-ADMIN-04). Includes `providerState` (what the
payment provider reports) and the local override note (an approved
administrative exception that never replaces provider state).

```json
{
  "subscription": {
    "id": "string",
    "status": "ACTIVE",
    "provider": "stripe",
    "providerSubscriptionId": "string | null",
    "amount": 15000,
    "currency": "KES",
    "interval": "MONTHLY",
    "trialStart": "...",
    "trialEnd": "...",
    "currentPeriodStart": "...",
    "currentPeriodEnd": "...",
    "cancelAtPeriodEnd": false,
    "canceledAt": "...",
    "endedAt": "...",
    "localOverrideNote": "string | null",
    "createdAt": "...",
    "updatedAt": "...",
    "organization": { "id": "...", "name": "...", "status": "ACTIVE", "billingEmail": "...", "baseCurrency": "KES", "branches": 2 },
    "plan": { "id": "...", "key": "professional", "name": "Professional", "description": "..." },
    "planVersion": { "id": "...", "version": 2, "status": "PUBLISHED", "displayName": "Professional", "price": 15000, "currency": "KES", "interval": "MONTHLY", "trialDays": 0, "entitlements": {...}, "limits": {...}, "effectiveFrom": "..." },
    "invoices": [ { "id": "...", "number": "INV-0001", "status": "OPEN", "amount": 15000, "amountPaid": 0, "currency": "KES", "issuedAt": "...", "dueAt": "...", "paidAt": null, "hostedUrl": "...", "payments": [...] } ],
    "events": [ { "id": "...", "providerEventId": "...", "type": "...", "status": "SUCCEEDED", "attempts": 1, "receivedAt": "...", "processedAt": "..." } ],
    "notes": [ { "id": "...", "body": "...", "authorEmail": "...", "createdAt": "..." } ]
  },
  "providerState": {
    "source": "provider",
    "note": "Status, periods and amount mirror the payment provider's subscription record...",
    "provider": "stripe",
    "providerSubscriptionId": "string | null",
    "status": "ACTIVE"
  },
  "audit": [ { "id": "...", "action": "admin.subscription.view", "actorEmail": "...", "actorRole": "SUPER_ADMIN", "reason": null, "createdAt": "..." } ]
}
```

404: `{ error: "Subscription not found." }`.

### `GET /api/admin/plans`

Plan catalogue (AIDE-ADMIN-05). Read-only listing of plans and versions, with
subscriber counts per plan and per version. Returns `canPublish` based on the
caller's role.

```json
{
  "canPublish": true,
  "plans": [
    {
      "id": "string",
      "key": "starter" | "professional" | "enterprise",
      "name": "Starter",
      "description": "string | null",
      "kind": "starter" | "growth" | "enterprise",
      "createdAt": "...",
      "subscriberCount": 5,
      "versions": [
        {
          "id": "string",
          "version": 2,
          "status": "DRAFT" | "PUBLISHED" | "ARCHIVED",
          "displayName": "Starter",
          "description": "string | null",
          "price": 5000,
          "currency": "KES",
          "interval": "MONTHLY" | "YEARLY",
          "trialDays": 7,
          "entitlements": { "pos": true, "reports": false },
          "limits": { "branches": 1, "members": 5 },
          "effectiveFrom": "...",
          "publishedAt": "...",
          "archivedAt": "...",
          "createdBy": "admin@...",
          "changeReason": "string | null"
        }
      ]
    }
  ]
}
```

### `GET /api/admin/plans/:key`

Single plan detail + full version history (AIDE-ADMIN-05). Returns `canPublish`.

```json
{
  "canPublish": true,
  "plan": {
    "id": "string",
    "key": "professional",
    "name": "Professional",
    "description": "string | null",
    "kind": "growth",
    "createdAt": "...",
    "updatedAt": "...",
    "versions": [
      {
        "id": "string",
        "version": 2,
        "status": "PUBLISHED",
        "displayName": "Professional",
        "description": "...",
        "price": 15000,
        "currency": "KES",
        "interval": "MONTHLY",
        "trialDays": 0,
        "entitlements": { "pos": true, "reports": true, "multiBusiness": true },
        "limits": { "branches": 5, "members": 20 },
        "effectiveFrom": "...",
        "publishedAt": "...",
        "archivedAt": null,
        "createdBy": "admin@...",
        "changeReason": "Price adjustment",
        "subscriberCount": 8
      }
    ]
  }
}
```

404: `{ error: "Plan not found." }`.

### `PATCH /api/admin/plans/:key`

Rename or re-describe a plan family (AIDE-ADMIN-05). Commercial values live on
versions, never here. Requires `manage.plans`.

Request body: `{ "name": "Professional", "description": "...", "changeReason": "..." }`

```json
{ "plan": { "id": "...", "key": "professional", "name": "Professional", "description": "..." } }
```

Validation:
- `name`: 2–80 characters (when present).
- `description`: ≤500 characters (when present; empty string → `null`).
- At least one field must be present.

### `POST /api/admin/plans/:key/versions`

Publish a new immutable plan version (AIDE-ADMIN-05). Existing subscribers keep
the version they were sold; the new row applies to future subscriptions only.
Requires `manage.plans`.

Request body:
```json
{
  "displayName": "Professional",
  "description": "For growing businesses.",
  "price": 15000,
  "currency": "KES",
  "interval": "MONTHLY",
  "trialDays": 0,
  "entitlements": { "pos": true, "reports": true, "multiBusiness": true },
  "limits": { "branches": 5, "members": 20 },
  "effectiveFrom": "2026-12-01",
  "changeReason": "Price adjustment"
}
```

Validation (`validatePlanVersionInput`):
- `displayName`: 1–80 characters.
- `price`: ≥0, finite.
- `currency`: 3 uppercase letters.
- `interval`: `MONTHLY` | `YEARLY`.
- `trialDays`: 0–365 integer.
- `effectiveFrom`: ISO date ≤ today.

Response `201`:
```json
{
  "version": {
    "id": "string",
    "version": 3,
    "status": "PUBLISHED",
    "displayName": "Professional",
    "price": 15000,
    "currency": "KES",
    "interval": "MONTHLY",
    "trialDays": 0,
    "entitlements": { "pos": true, ... },
    "limits": { "branches": 5, ... },
    "effectiveFrom": "...",
    "publishedAt": "...",
    "createdBy": "admin@...",
    "changeReason": "Price adjustment"
  },
  "warnings": [],
  "appliesTo": "new_subscribers",
  "existingSubscribers": 8,
  "changes": [
    { "field": "price", "before": 12000, "after": 15000, "unit": "KES" }
  ]
}
```

### `GET /api/admin/billing/invoices`

Platform invoice directory (AIDE-ADMIN-06). These are OMIX subscription invoices
only — merchant invoices live in the business accounting module and must never
appear here. Search by invoice number, provider invoice id, org name/slug.

Query params: `?q=&status=DRAFT|OPEN|PAID|VOID|UNCOLLECTIBLE&currency=KES&from=2026-01-01&to=2026-11-29&min=1000&max=50000&page=1&pageSize=25&sort=issuedAt|amount&dir=asc|desc`

```json
{
  "page": 1,
  "pageSize": 25,
  "total": 10,
  "totalPages": 1,
  "summary": { "DRAFT": 1, "OPEN": 5, "PAID": 4, "VOID": 0, "UNCOLLECTIBLE": 0 },
  "outstandingByCurrency": [
    { "currency": "KES", "outstanding": 45000 }
  ],
  "invoices": [
    {
      "id": "string",
      "number": "INV-0001",
      "providerInvoiceId": "string | null",
      "status": "DRAFT" | "OPEN" | "PAID" | "VOID" | "UNCOLLECTIBLE",
      "amount": 15000,
      "amountPaid": 0,
      "currency": "KES",
      "issuedAt": "...",
      "dueAt": "...",
      "paidAt": "...",
      "hostedUrl": "string | null",
      "organization": { "id": "...", "name": "..." },
      "subscription": { "id": "...", "status": "ACTIVE", "plan": { "name": "Professional" } },
      "payments": [
        {
          "id": "string",
          "status": "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED",
          "amount": 15000,
          "currency": "KES",
          "failureCode": "string | null",
          "attemptedAt": "..."
        }
      ]
    }
  ]
}
```

### `GET /api/admin/billing/events`

Webhook event directory (AIDE-ADMIN-06). Payloads are not returned in the list;
the detail route returns a redacted projection only. Raw provider payloads never
reach the browser.

Query params: `?q=&status=PENDING|PROCESSING|SUCCEEDED|FAILED|DEAD_LETTER&type=invoice.paid&from=2026-01-01&to=2026-11-29&page=1&pageSize=25&dir=asc|desc`

```json
{
  "page": 1,
  "pageSize": 25,
  "total": 42,
  "totalPages": 2,
  "summary": { "PENDING": 3, "PROCESSING": 1, "SUCCEEDED": 35, "FAILED": 2, "DEAD_LETTER": 1 },
  "types": [
    { "type": "invoice.paid", "count": 18 },
    { "type": "customer.created", "count": 12 }
  ],
  "events": [
    {
      "id": "string",
      "providerEventId": "string",
      "type": "invoice.paid",
      "status": "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED" | "DEAD_LETTER",
      "attempts": 1,
      "receivedAt": "...",
      "processedAt": "...",
      "lastError": "string | null",
      "correlationId": "string | null",
      "organization": { "id": "...", "name": "..." },
      "subscriptionId": "string | null",
      "invoice": { "id": "...", "number": "INV-0001" }
    }
  ]
}
```

### `GET /api/admin/billing/events/:id`

Webhook event detail with a redacted payload and processing history (AIDE-ADMIN-06).
Returns `canReplay` based on the caller's role.

```json
{
  "canReplay": true,
  "event": {
    "id": "string",
    "providerEventId": "string",
    "type": "invoice.paid",
    "status": "FAILED",
    "attempts": 3,
    "receivedAt": "...",
    "processedAt": "...",
    "lastError": "rate limit",
    "correlationId": "...",
    "payloadSummary": { "kind": "invoice.paid", "invoiceNumber": "INV-0001", "amount": 15000 },
    "organization": { "id": "...", "name": "..." },
    "subscription": { "id": "...", "status": "ACTIVE", "plan": { "name": "Professional" } },
    "invoice": { "id": "...", "number": "INV-0001", "status": "OPEN" }
  },
  "history": [
    { "id": "...", "action": "admin.webhook.replay", "actorEmail": "...", "actorRole": "SUPER_ADMIN", "reason": "Provider confirmed the payment; retried after cooldown.", "createdAt": "..." }
  ]
}
```

404: `{ error: "Event not found." }`.

### `POST /api/admin/billing/events/:id`

Safe replay (AIDE-ADMIN-06). Only super admins may replay, only failed or
dead-lettered events can be replayed, a reason of ≥10 characters is mandatory,
and the state transition is guarded by a conditional update so two operators
cannot process the same event twice. There is a 30s per-instance replay cooldown.

Request body: `{ "reason": "Provider confirmed the payment; retried after cooldown." }`

```json
{ "ok": true, "status": "PENDING", "message": "Event queued for reprocessing. The provider processor owns the retry." }
```

Error cases:
- `400` — reason too short.
- `404` — event not found.
- `409` — event is not `FAILED` or `DEAD_LETTER` (message includes current status).
- `429` — replayed within the last 30s.
- `409` — another operator is already processing it (conditional update matched 0 rows).

### `POST /api/admin/notes`

Record a support note against exactly one organization, subscription or invoice
(AIDE-ADMIN-04/06). Available to every platform role (including read-only
support), and always audited.

Request body: `{ "organizationId": "...", "body": "Follow up on renewal next week." }`
(one of `organizationId`, `subscriptionId`, `invoiceId` required; only one).

Validation:
- Exactly one target id.
- `body`: 3–2000 characters.

Response `201`:
```json
{ "note": { "id": "string", "body": "Follow up on renewal next week.", "authorEmail": "admin@...", "createdAt": "..." } }
```

Error cases:
- `400` — wrong number of targets, or body out of range.
- `404` — target record not found.

## Pages

### Shell + primitives
- `src/app/dashboard/admin/layout.tsx` — mounts `AdminShell`.
- `src/components/admin/AdminShell.tsx` — admin chrome: `/api/admin/me`
  identity, role-gated collapsible nav rail, sign-out.
- `src/components/admin/AdminSearch.tsx` — admin search widget.
- `src/components/admin/AdminUi.tsx` — shared primitives:
  `money`, `shortDate`, `shortDateTime`, `daysFromNow`, `StatusBadge`,
  `PageHeader`, `MetricCard`, `Panel`, `EmptyState`, `ErrorState`,
  `LoadingBlock`, `FilterBar`, `Field`, `inputClass`, `Table` (columns /
  data / pagination overloads), `Pagination`, `ConfirmDialog`, `Toast`,
  `DetailList`, `Timeline`, `UsageBar`.

### Admin pages
- `src/app/dashboard/admin/billing/page.tsx` — billing overview (invoices
  list + outstanding-by-currency summary).
- `src/app/dashboard/admin/billing/events/page.tsx` — webhook event list with
  status/type filters.
- `src/app/dashboard/admin/billing/events/[id]/page.tsx` — event detail,
  redacted payload, history, replay control.
- `src/app/dashboard/admin/organizations/page.tsx` — organization directory.
- `src/app/dashboard/admin/organizations/[id]/page.tsx` — organization detail
  (branches, usage vs. limits, subscription, invoices, events, notes, audit).
- `src/app/dashboard/admin/plans/page.tsx` — plan catalogue.
- `src/app/dashboard/admin/plans/[key]/page.tsx` — plan detail + version
  history + publish form (super admin only).
- `src/app/dashboard/admin/subscriptions/page.tsx` — subscription directory.
- `src/app/dashboard/admin/subscriptions/[id]/page.tsx` — subscription detail
  (provider state vs. local override, invoices, events, notes, audit).

### Platform library layer
- `src/lib/platformAdmin.mjs` — roles, permissions, matrix, denial messages.
- `src/lib/platformAuth.ts` — `requirePlatformAdmin`, `platformErrorResponse`,
  `recordPlatformAudit`, search/sort/iso helpers.
- `src/lib/platformBilling.mjs` — pagination, status groupings, MRR/ARR,
  range normalization, redaction, version diffing, validation.
- `src/lib/platformPlans.mjs` — `planKind`, `validatePlanVersionInput`,
  `diffPlanVersions`.

## Schema additions

Prisma schema extends `origin/master` with:

**6 Platform enums:**
`PlatformBillingInterval` (MONTHLY, YEARLY),
`PlatformPlanVersionStatus` (DRAFT, PUBLISHED, ARCHIVED),
`PlatformSubscriptionStatus` (TRIALING, ACTIVE, PAST_DUE, GRACE_PERIOD, CANCELED, EXPIRED),
`PlatformInvoiceStatus` (DRAFT, OPEN, PAID, VOID, UNCOLLECTIBLE),
`PlatformPaymentStatus` (PENDING, SUCCEEDED, FAILED, REFUNDED),
`PlatformWebhookEventStatus` (PENDING, PROCESSING, SUCCEEDED, FAILED, DEAD_LETTER).

**8 Platform models:**
`PlatformPlan`, `PlatformPlanVersion`, `PlatformSubscription`,
`PlatformInvoice`, `PlatformPayment`, `PlatformWebhookEvent`,
`PlatformAuditEvent`, `PlatformSupportNote`.

**Organization billing relations:** `billingEmail`, `platformSubscription`,
`platformInvoices`, `platformEvents`, `platformNotes`.

**User onboarding fields:** `onboardingStatus @default("NOT_ELIGIBLE")`,
`onboardingPreferences Json?`, `onboardingUpdatedAt DateTime?`.

The inventory ledger models (`StockMovement`, `StockTransfer`,
`StockTransferLine`) from PR #171 are preserved unchanged from
`origin/master`.

## Migration + seed + tests

- `prisma/migrations/20261127120000_aide_admin_platform_billing/`
- `scripts/seed-platform-billing.mjs`
- `scripts/tests/platform-admin.test.mjs` — 6 pass
- `scripts/tests/platform-billing.test.mjs` — 16 pass
- `scripts/tests/platform-plans.test.mjs` — 11 pass
- `scripts/tests/onboarding-state.test.mjs` — 3 pass

36 tests total, 0 failures. `npx prisma validate` + `npx prisma generate`
succeed against the appended schema.

## Notably NOT in this commit (out of scope or unrecoverable)

- **`src/lib/paystack.ts`** — blob `7d2c98b7faa1eaf0eab1448e26818e9177d55406`
  is corrupt/missing from the object store and the on-disk copy is a
  0-byte stub. No recovered admin code imports it. Excluded; will need a
  real Paystack adapter restore from a healthy tree blob before any
  Paystack-scoped work.
- **`src/lib/entitlements.ts`** — does not exist on disk and is never
  imported. "Entitlements" in this commit refers to the per-plan feature
  switches object field on `PlanVersion`, not a file.
- **`src/app/api/admin/readiness/route.ts`** — absent from the
  `origin/master` tree; treated as out of scope for this commit.
- **`src/app/api/onboarding/`, `src/lib/onboardingState.mjs`,
  `docs/authentication-onboarding.md`** — held back; not part of the
  admin-console platform scope.
- **`prisma/migrations/20261128000000_aide_ent04_totp_mfa/`** — TOTP/MFA
  migration, upstream addition, excluded.
- **`src/lib/mfa.ts`, `src/lib/totp.mjs`, `src/lib/mobileAuth.ts`** —
  excluded (stale-base donations / upstream additions without a clean
  recovery path for this commit).
- **`tailwind.config.ts`, `components.json`** — excluded.
- **`src/components/tour/`** — excluded.
- **`tmp/*.prisma`, `tmp/*.json`** — scratch artifacts, never committed.
- **`.recover/`, `.claude/`** — untracked backups, never committed.

## Recovery notes

This commit was rebuilt from `origin/master` after the working branch
suffered corrupt git objects (missing blobs, zero-byte stubs). Recoverable
files were pulled from `.recover/from2d0` and surviving commit trees.
Two lib blobs — Paystack (`7d2c98b7...`) and entitlements — are either
unrecoverable or out of scope and were deliberately dropped rather than
shipping stubs.

The commit is a fast-forward on top of `origin/master` (4f54eac, Merge PR
#171 ui-aide10-inventory-ledger): `4f54eac..fa7d3e5`.
