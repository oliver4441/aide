# AIDE-UX-02: First-run onboarding lifecycle

## Contract

The server is authoritative. `User.onboardingStatus` has four values:

| Status | Meaning | Auto-show onboarding? |
|--------|---------|----------------------|
| `NOT_ELIGIBLE` | Default for every existing/pre-rollout account | No |
| `ELIGIBLE` | Set only during account provisioning (credentials signup, first-time Google account) | Once, if the account has a business |
| `DISMISSED` | User skipped or closed the modal | No |
| `COMPLETED` | User finished the questionnaire | No (terminal) |

`GET/PATCH /api/onboarding` exposes the state to the signed-in user. `PATCH`
accepts only `DISMISSED` or `COMPLETED`, and a `DISMISSED` update cannot regress a
`COMPLETED` account. Preferences are validated against an allowlist by
`parseOnboardingPreferences()`.

## Client gate

`shouldShowOnboarding()` in `src/lib/onboardingState.mjs` is the single source
of truth for the client decision. It fails closed: no email, admin role, no
business, an API error, or a dismissed/completed state all suppress the modal.
`OnboardingFlow` calls it after reading server state; browser storage is only a
best-effort cache used when the PATCH confirming dismissal/completion fails.
That cache never *enables* onboarding — it can only suppress it.

## Sequencing with BusinessGate

`BusinessGate` owns the first-run sequence until the account has a business.
`OnboardingFlow` will not render while `session.user.businessId` is absent, so
the two overlays cannot race. Registration already creates the organization,
first business and OWNER membership in one transaction; onboarding never
creates or overwrites business records.

## Migration

`20261130000000_aide_ux02_onboarding_state` adds the three `User` columns that
were present in the Prisma schema but missing from migrations, and defaults all
pre-existing rows to `NOT_ELIGIBLE`. Existing accounts therefore never get a
surprise questionnaire on their next login.

## Deferred

An explicit "Replay onboarding" entry point in Help/Settings is not included:
`PATCH /api/onboarding` intentionally rejects a client-supplied return to
`ELIGIBLE`, so replay requires a separate privileged action and audit event.
