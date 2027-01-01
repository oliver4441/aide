# AIDE-UX-06: Customer-facing system status and service health

## What landed

A public, authentication-free **system status page** (`/status`) plus an
authenticated **admin Status console** that publishes incidents, updates and
maintenance, and an in-app **Service Status** link in Settings so users can
distinguish a platform incident from a local device/network problem.

### Public status page (`/status`)
- Reachable without signing in.
- Shows the platform's **overall state** plus a per-service list (Web app & API,
  Authentication, Database, Background jobs, File storage & images,
  Notifications, Integrations & webhooks, Synchronization).
- Each service shows `Operational / Degraded / Partial outage / Major outage /
  Maintenance / Unknown` with a **last-checked timestamp** and a "stale" flag
  when monitoring data has gone stale.
- **Unknown/stale is never rendered as Operational** — a service with no recent
  heartbeat shows "Unknown".
- Incident history with detail pages (`/status/[id]`) that include impact,
  affected components, start/resolution times and a chronological, timestamped
  update history.
- Scheduled maintenance windows with expected impact and timezone-aware times.
- Refreshes every 60s; explicit loading, retry and "status unavailable" states.

### Admin Status console (`/dashboard/admin/status`)
- **Publish incidents** (title, severity, status, summary, first update,
  affected components, draft/published) via a controlled workflow: only
  platform admins with the new `MANAGE_STATUS` permission (SUPER_ADMIN/ADMIN)
  can create or transition incidents. All transitions are written to the
  append-only `PlatformAuditEvent` table.
- **Transition** incidents (Investigating → Identified → Monitoring → Resolved)
  with a required update message; resolution timestamps are recorded server-side.
- **Publish/unpublish** incidents; **start and schedule maintenance windows**.
- A page listing submitted incidents with their latest update.

### In-app service view
- Settings → **Service Status** links to `/status`, the authenticated view
  opens the same safe endpoint, so users can tell a platform incident from a
  local/offline issue without leaking private data.

## Architecture

### Data model (Prisma + migration `20261130020000_aide_ux06_status_page`)
- `ServiceStatus` — one row per canonical component (`key`, `label`, `state`,
  `note`, `lastCheckedAt`). Seeded with the 8 services.
- `PlatformIncident` — `title`, `severity`, `status`, `components` (JSON), user-
  owned `summary`, `published`, `createdAt/updatedAt/resolvedAt`.
- `IncidentUpdate` — chronological, auditable status updates (authorId,
  authorEmail, message, status at the time).
- `MaintenanceWindow` — scheduled maintenance (`scheduledStart/End`,
  `status`, `components`).
- `StatusHeartbeat` — independent heartbeat row written by the probe schedule,
  so the page knows when monitoring itself has gone stale.

### Health contract (`src/lib/statusCore.mjs`)
- Canonical service registry + state ladder (`STATE_RANK`), incident severity
  and status constants.
- `computeOverallState` — overall state from the most severe active component
  + active incidents (critical → major outage, major → partial outage, minor →
  degraded); resolved incidents don't drag state down. Reverse-maps rank →
  state (the `SERVICE_STATES` object order is not severity order).
- `isStale(component, now, maxAge)` — unknown/stale detection.
- Public projection helpers (`publicComponent`, `publicIncidentSummary`,
  `publicMaintenance`) that **never leak** tenant data, stack traces, internal
  hostnames or topology.
- Typed for TS via `statusCore.d.mts`.

### Probe & persistence (`src/lib/statusHealth.ts`)
- `runHealthChecks()` — synthetic probes (currently database `SELECT 1`),
  each returning `{ ok, note }` and never throwing.
- `applyHealthResults()` — writes probe results to `ServiceStatus` +
  `StatusHeartbeat`. A failed synthetic check marks the component `DEGRADED`
  (not an automatic platform outage; validation happens before a responder
  escalates to a real incident — issue requirement).

### Public API
- `GET /api/status` — **no auth**, returns `{ version, updatedAt, overall,
  components[], incidents[], maintenance[] }` with **strictly public fields**.
- `GET /api/status/[id]` — public incident detail (published only).
- `GET /api/health` — **no auth**, machine probe for external uptime
  monitors (not humans; the status page above is for them). Production URL:
  `https://aide.omixsystems.store/api/health`. Default ("ready") mode runs
  `SELECT 1` via Prisma with a 3s timeout and returns `200 {status:"ok"}`
  or `503 {status:"error", checks:{database:{status:"down",error:
  "timeout"|"unreachable"}}}`; `?live=1` skips the database round-trip
  (liveness only, always `200` while the process answers). `HEAD` mirrors
  `GET` with no body. Responses are `Cache-Control: no-store`, never
  cached, and never leak hostnames, connection strings or raw errors
  (see `src/lib/healthCore.mjs`). Point the monitor at this URL rather
  than `/api/status`: `/api/health` fails (503) the moment the database —
  and therefore authenticated traffic — is unreachable, while
  `/api/status` reports the last *published* monitoring state.

### Admin publishing API (all `requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS)`)
- `GET/POST /api/admin/status/incidents`
- `GET/PATCH /api/admin/status/incidents/[id]`
- `GET/POST /api/admin/status/maintenance`, `PATCH .../[id]`
- `POST /api/internal/status/check` — runs + persists the synthetic probes
  (admin-only; the public "last checked" is never spoofable by an anonymous
  caller). In production the same probe is driven by an external scheduler.

Every write is audited to `PlatformAuditEvent`; failures are swallowed (audit
must never roll back the incident-publishing transaction).

## Reliability & data integrity

- Health is driven by **actual synthetic checks** (`StatusHeartbeat` + probe
  results), never hard-coded green.
- Stale/absent monitoring = `UNKNOWN`, never `OPERATIONAL`.
- Controlled incident publishing workflow with permission checks, audit trail
  and server-side resolution timestamps.
- Public page is **independent of the app**: `/status` is a plain public route
  (`force-dynamic`, fetches `/api/status`), no auth required, so it remains
  reachable during an app outage (subject to the deploy platform being up).

## Authorization & redaction

- Admin console gated by `MANAGE_STATUS` (added to the platform RBAC matrix);
  SUPPORT stays read-only.
- Public payloads include **no** tenant data, secrets, hostnames, topology,
  stack traces, customer IDs or other security-sensitive diagnostics.
- In-app view links to the same clean public endpoint.

## Deferred (documented in the issue)

- **Subscription** to status updates through a verified channel (email/webhook)
  with abuse protection — the issue asks for it; it's a natural next increment
  building on the notification centre (#158).
- **Deeper integration** with monitoring foundations (#113) and security
  incident procedures (#134): webhook-driven probes, more synthetic checks
  (auth DB round-trip, storage head, background-job heartbeat), severity
  thresholds validated with engineering.
- Comprehensive automated tests for outage / partial outage / stale /
  maintenance / status-page-independent scenarios (unit contract tests exist;
  live probe tests need the deployed monitoring pipeline).
