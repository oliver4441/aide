# AIDE — Multi-Platform Expansion Architecture Audit (Stage 1)

*Audited against commit `c7ae4b8` on `master`. Authoritative inventory for the Web, Windows/Linux desktop, and Android expansion.*

---

## 1. What exists today

| Platform | Stack | Source | Distribution | Status |
|---|---|---|---|---|
| Web / PWA | Next.js 14 App Router, TypeScript, Tailwind (Newsprint), Dexie 4 (IndexedDB), Prisma 5 → PostgreSQL, NextAuth 4 + Bearer JWTs | `src/` | Vercel (`aide.omixsystems.store`), PWA service worker | Mature: accounting, POS, AR/AP, inventory, banking, approvals, audit chain, RBAC, MFA, notifications, imports, reports |
| Desktop (Windows / Linux / macOS) | Electron shell wrapping the deployed/sandboxed Aide web app, `@capawesome/capacitor-electron` vendor step, `electron-builder` | `electron/` | `desktop-v*` GitHub Releases (NSIS `.exe`, `.AppImage`, `.deb`, `.dmg`), checksums in `public/apk-checksums.json` | Working packaging pipeline; **no native IPC bridge, OS keychain, printing, file dialogs, system notifications or in-app update verification** |
| Android | Native Kotlin 2.1 / Jetpack Compose BOM 2025.09, Room 2.7.2 (v6, Decimal x10000 integers), WorkManager 2.10.5, `HttpURLConnection` updater | `android/` | Signed APK via `v*` GitHub Releases, certificate SHA-256 pin, in-app updater | Mature **local-only** business app: role-based IA, org/branch context, POS, stock, customers, expenses, reports, local notifications, receipt text share |

### Android framework & architecture (audit answer)
- **Not Capacitor/Cordova/React Native.** `capacitor.config.ts` and `@capacitor/*` deps exist only for the Electron desktop build; the Android APK is a standalone Gradle project in `android/` with `com.omix.aide` namespace, minSdk 24, targetSdk 35, Compose UI, Room persistence, Kotlin coroutines/Flow ViewModels, WorkManager background jobs.
- **Decision: extend, do not refactor/rewrite.** The APK has 162 files, 6 explicit non-destructive Room migrations, decimal-scaled monetary storage, a role-based information architecture mirrored on the server (`src/lib/mobileNavigation.mjs`, `GET /api/mobile/navigation-context`), release signature pinning and verified upgrade tests. Rewriting it in Flutter/React Native/Capacitor would discard working financial math, migrations, and signed-update guarantees with no functional gain. Expansion adds a networked sync/auth/native-capability layer alongside the existing local store.

---

## 2. Authentication & session management

| Concern | Current state | Gap / fix |
|---|---|---|
| Web login | NextAuth credentials + Google OAuth, bcrypt, TOTP MFA, Turnstile, `tokenVersion` revocation | OK |
| Native login | `POST /api/auth/mobile-login` → HS256 bearer (30 days, `issuer: aide`, `audience: aide-mobile`), MFA challenge | **Bug found:** `src/lib/mobileAuth.ts` `authenticateWithMfa()` omits `tokenVersion` on the regular `User` path, so `isSessionCurrent()` rejects every newly minted non-admin bearer token (`sessionVersionMatches(undefined, v) === false`). Fixed in Stage 2. |
| Revocation | `/api/auth/revoke-sessions` bumps `tokenVersion`; checked on every request in `apiAuth.resolveUser()` | OK; Android must handle `401` by clearing its Keystore token and prompting sign-in |
| Tenant/branch isolation | `requireBusiness()` validates `BusinessMembership` + `Employee.isActive`; `resolveRbacContext()` enforces branch/warehouse/terminal scope | New v1 offline operations must re-check scope server-side on every operation (Stage 2) |

---

## 3. Offline functionality & synchronization

- **Web**: Dexie outbox (`syncQueue`) with backoff/quarantine, push to `POST /api/sync`, pull from `GET /api/sync?since=...`, deterministic LWW + stock movement ledger conflict resolver (`src/lib/conflicts.ts`), `SyncConflict` records, `/api/sync/health` device telemetry.
- **Android**: Room is the sole store; no account, no server session, no cloud sync. `WorkspaceSyncMode.LOCAL_DEVICE_ONLY` is hardcoded for local workspaces. Given the user requirement that all platforms share one backend, Android gets an encrypted operation outbox + background sync worker in Stage 5 while preserving local-only operation when the user has not signed in (existing data is never wiped or forced into an account).
- **API compatibility gaps**:
  - `POST /api/sync` accepts only `products`, `categories`, `sales` and has **no client operation identifier**; retries can double-submit a sale if the first request succeeded but the response was lost. GL posting is attempted after sale creation with only a `try/catch`, so an ambiguous crash can duplicate a journal entry.
  - No versioned endpoint; no server-side sync status/cursor endpoint for a client to learn which operations were applied.
  - No server handlers for customers, suppliers, payments/receipts, expenses, stock movements, invoices, CRM activities.
- **Duplicated business logic**: money math is implemented 3 times — `src/lib/money.mjs` (BigInt x10000), `src/lib/cartMath.mjs` (cents), Android `Money`/`DecimalConverters` (Long x10000). `src/lib/money.mjs` and Android's x10000 grid agree; `cartMath.mjs` uses x100 cents for suspended carts only. Financial posting exists only on the server (`src/lib/accounting/post.ts`) — Android must never compute or post GL entries locally; queued expenses/sales are submitted as operations and only become finalized accounting records after server acknowledgement.

---

## 4. Platform-specific bugs and incomplete features

1. **Bearer token revocation false-positive** (above) — blocks all native API access; fixed.
2. **Sync idempotency** — no `operationId` ledger; duplicate submission risk on flaky mobile networks.
3. **Non-atomic GL posting on sync** — sale created, then `postSale()` outside the transaction with swallowed errors.
4. **Offline queue visibility** — local unsynced Android records are visually indistinguishable from posted server records; must be labeled "Pending sync — not posted".
5. **Desktop native integration** — `electron/main.ts` is a 6-line Capacitor bootstrap; no keychain, notifications, file dialogs, printing, or verified updater.
6. **Android native capabilities missing** — biometric lock, Keystore-encrypted token/queue, camera receipt capture, barcode/QR decoding, PDF invoice generation, remote notification polling.
7. **Release manifest** — Android and desktop release info live in separate endpoints with no unified, checksum-verified platform manifest.

---

## 5. Target architecture

```
                       ┌────────────────────────────────────────┐
                       │   Aide authoritative backend (Next.js)  │
                       │  NextAuth + Bearer JWT + tokenVersion   │
                       │  requireBusiness + RBAC/branch scope    │
                       │  POST /api/v1/sync (operation ledger)   │
                       │  GL posting engine (exactly once)       │
                       │  Audit chain + Notification contract    │
                       │  Prisma / PostgreSQL                    │
                       └───────▲──────────▲────────────▲────────┘
                               │          │            │
             HTTPS + Bearer    │          │            │  HTTPS + Bearer
        ┌──────────────────────┘          │            └──────────────────────┐
        │                                 │                                   │
┌───────┴────────────┐       ┌────────────┴───────────┐       ┌────────────────┴──────┐
│ Web / PWA          │       │ Desktop (Electron)     │       │ Android (Kotlin)      │
│ Dexie outbox       │       │ Same web frontend      │       │ Room + encrypted      │
│ operationId + UI   │       │ OS keychain via        │       │ operation outbox      │
│ Newsprint tokens   │       │ safeStorage IPC bridge │       │ WorkManager sync      │
│                    │       │ print/dialog/notify    │       │ Biometric + Keystore  │
└────────────────────┘       └────────────────────────┘       └───────────────────────┘
```

**Non-negotiable invariants**
1. The backend is the only authority for accounting and financial posting. Clients queue *operations*, not ledger entries.
2. Every offline operation carries a client-generated UUID `operationId`; the server ledger guarantees idempotency and exactly-once accounting effects.
3. Unsynced local transactions are displayed as pending drafts, never as finalized accounting records.
4. No plaintext passwords or bearer tokens in local storage; Android uses Android Keystore, desktop uses OS-protected `safeStorage`.
5. Upgrades never wipe Room/IndexedDB/userData; migrations are explicit and additive.
