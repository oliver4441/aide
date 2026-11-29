# AIDE-UX-08: Sync health and recovery (first increment)

## What landed

- `src/lib/syncHealth.mjs` — pure, testable contract for the sync operation
  lifecycle (`pending`, `in_flight`, `retry`, `quarantined`, `synced`,
  `conflict`), eight error categories, sanitized error messages, queue
  summaries, retry safety and deterministic diagnostic references.
- `src/lib/sync.ts` — the sync engine now keeps a classified `lastError`
  (category, redacted message, support reference, timestamp) and a
  `lastSuccessAt`, exposes both through `getStatus()`, and writes a redacted
  `error` onto each rejected outbox row. Permanent failures (auth, validation,
  conflict, schema mismatch) are quarantined instead of being retried forever;
  retryable ones (network, server, expired session) move to `retry` with bounded
  attempts.
- `src/hooks/useSyncHealth.ts` — subscribes to sync-engine changes and reads
  Dexie, so the view is accurate after reconnects and restarts. Provides
  `retryEligible()` (only safe candidates) and `buildDiagnostic()` (redacted
  JSON with a support reference).
- `/dashboard/settings/sync-health` — dedicated page with connectivity, queue
  depth, failure categories, last successful sync, affected operations and a
  diagnostic export. Linked from Settings.
- `scripts/tests/sync-health.test.mjs` — 6 tests covering classification,
  retryability, redaction, queue summaries, safe retries and stable references.

## Idempotency decision

Every outbox mutation carries a client-generated `recordId`. The server sync
handlers look up that id first and return it unchanged if present, so replaying
a sale, payment or stock movement cannot create a duplicate. The UI still asks
for explicit acknowledgement before retrying sensitive tables — duplicate
prevention is a server property, not a promise the UI makes on its own.

## Redaction

Diagnostic messages strip bearer tokens, API keys, emails, passwords and
base64 data URLs before storage or export, and are capped at 400 characters.
Support references are FNV-1a hashes of the *already redacted* text, so an
email address cannot be recovered from the reference.

## Deliberately deferred

- **Server-side health API**: no server-side sync telemetry table exists yet.
  This increment is explicitly device-local; platform and third-party health
  belong on separate surfaces.
- **Device inventory / enrollment**: requires a device registry and last-seen
  writes; out of scope here.
- **Conflict resolution UI**: conflicts remain resolved in Settings → Sync
  conflicts. This page only surfaces their count and never overwrites data.
- **Retention/backoff jitter/alerting**: engine backoff is unchanged; the
  classification layer is the seam for those follow-ups.
