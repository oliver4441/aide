# AIDE-UX-04: Notification centre (first increment)

## What landed

- **Versioned event contract** (`src/lib/notificationContract.mjs`): typed event catalogue, category/severity normalization, deterministic tenant-scoped dedupe keys, internal-only action URLs and preference resolution. It is plain JS so API routes, client code and Node tests share one taxonomy.
- **Durable server store**: `Notification` gains `eventType`, `version`, `severity`, `dedupeKey`, `actionUrl`, `dismissedAt`; `NotificationPreference` gains `minSeverity`. Migration `20261130010000_aide_ux04_notification_contract` is additive.
- **Tenant-safe APIs**:
  - `GET /api/notifications` — filters (`scope=unread`, `category`, `since`, `limit`) plus an authoritative `unreadCount`.
  - `POST /api/notifications` — accepts a typed event, enforces preferences, deduplicates via a unique `(userId, businessId, dedupeKey)` index and returns `{ duplicate: true }` on replay.
  - `GET/PATCH /api/notifications/[id]` — read/unread/dismiss, always filtered by `userId + businessId`.
  - `GET/PATCH /api/notifications/preferences` — per-workspace category enablement and severity threshold.
  - `GET /api/notifications/unread-count` — lightweight polling endpoint.
  - `POST /api/notifications/sync` — pushes read/unread/dismiss intents, pulls new rows, returns a consistent count.
- **Client**: `useNotifications` merges Dexie and server rows, dedupes by id and dedupeKey, polls the unread count every 30 s and on focus, and preserves pending intents while offline. Bell and full-page inbox gained filters, severity, keyboard activation, safe deep links, offline/error states and preference controls.
- **First producer**: session revocation emits `security.sessions-revoked` to every membership workspace via a fire-and-forget helper that swallows delivery failures.

## Invariants

1. Every query and mutation is scoped by `requireBusiness()` plus `userId`, so a forged id from another tenant matches zero rows.
2. A notification can never double-add: id and dedupe key are both checked client-side, and the DB unique index is the final arbiter.
3. `CRITICAL` notices in `security` and `billing` are always delivered — preferences cannot silence policy notices.
4. Deep links are restricted to `/dashboard/...` paths; external URLs and protocol-relative URLs are rejected.
5. Delivery failures are logged and swallowed; they never roll back the domain transaction.

## Deferred

Email/push provider adapters, retry with bounded backoff and delivery observability, organization/workspace-level recipients beyond the current business scope, richer team/low-stock/integration/billing producers, and real-time WebSocket/SSE delivery (polling is the correct fallback today).
