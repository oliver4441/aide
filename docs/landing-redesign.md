# Aide landing page — strategic redesign

**Branch:** `arena/277c836b-aide`
**Scope:** strategic repositioning of `https://aide.omixsystems.store` (landing page only; no product functionality changed).

## What changed

- Rebuilt the landing page information architecture from a scroll-pinned POS poster into an 11-part product story:
  hero → one connected workspace → everyday operations → accounting → inventory → customers/CRM → insights → devices → sow/tend/harvest → pricing → trust → releases → FAQ → final CTA.
- New positioning: **“Run your business. Understand every number.”** with supporting copy about one connected workspace, online or offline.
- New navigation: minimal top bar with **Product** and **Resources** dropdowns, Accounting, Inventory, CRM, Pricing, Downloads, Sign in and a visible **Start free** CTA. Mobile hamburger with an accessible drawer.
- Added interface previews for the Aide workspace (dashboard, POS, accounting statements, inventory), all clearly labelled *illustrative / sample data* so they are not mistaken for real customer results.
- Added a connected-operations flow that states which links are live (sales → ledger, stock → sales, AR/AP, statements) and which are next (CRM, AI).
- Added a major accounting section (double-entry, chart of accounts, journals, invoices, supplier bills, payments/expenses, statements, periods, CSV bank reconciliation, fixed assets) with an explicit “what’s next” note.
- Added an honest CRM/AI separation: live customer/supplier/AR/AP features vs clearly labelled roadmap items (segmentation, leads, pipeline, AI summaries). No fake AI chat.
- Added a trust section limited to verified capabilities (export, bcrypt + TOTP, RBAC, tenant isolation, PWA sync vs local-only Android, offline storage, releases).
- Refined pricing tiers and features without changing prices (Free KSh 0, Growth KSh 1,500, Business KSh 4,500). Core double-entry accounting is on every plan.

## What was preserved

- Brand identity: dark charcoal palette, coral accent, Anton / Martian Mono / Host Grotesk typography, sharp rectangular surfaces, pill primary buttons, editorial mono kickers.
- “Sow. Tend. Harvest.” agricultural language and the editorial voice.
- Existing routes and behaviour: `/downloads`, `/changelog`, `/help`, `/docs`, `/login`, `/privacy`, `/terms`, `/sitemap.xml`, `/robots.txt`.
- Release cards, GitHub links, SHA-256/checksum messaging and download destinations.
- Pricing logic (no billing changes) and the existing CTA destinations (`/login`).
- The `fallow.css` design tokens and the `/downloads` styles (new styles live in `fallow-landing.css`).

## New sections and messaging

See the section list above. Copy is intentionally explicit about what is live vs planned.

## SEO improvements

- Homepage title: “Aide | Business Management, Accounting and POS Software”.
- Meta description, Open Graph, Twitter/X and canonical (`SITE_URL`) updated.
- Structured data: `SoftwareApplication` (feature list + offers), `FAQPage`, plus existing `Organization` and `WebSite`.
- Sitemap adds `/changelog` and refreshes `lastModified`; `llms.txt` description updated to the platform positioning.
- Semantic heading hierarchy (single `h1`, section `h2`s), `aria-label`s on interface previews, skip link.

## Performance and accessibility

- Removed the heavy pinned-scroll/canvas hero; replaced with lightweight CSS and a single IntersectionObserver reveal.
- No new dependencies. No images added; previews are CSS/DOM (no layout shift, no large media).
- Respects `prefers-reduced-motion`; keyboard-focusable dropdown with Escape/outside-click close; mobile drawer with focus-friendly markup and `aria-expanded`/`aria-controls`.
- Contrast raised on small muted text.

## Capabilities still needing implementation before advertising

- **CRM**: segmentation, leads/opportunities, follow-ups/reminders, pipeline (currently roadmap-only and labelled as such).
- **AI insights**: performance summaries, anomaly alerts, forecasts (labelled “in development”; no AI chat).
- **Live bank feeds**: only CSV bank/M-Pesa statement import + reconciliation exists; no automatic bank posting.
- **Dedicated product pages** (`/pos`, `/inventory`, `/accounting`, `/crm`, `/business-management`, `/pricing`): not created yet — the homepage links to on-page sections so no thin/duplicate pages exist.
- **Real product screenshots**: no real screenshots exist in the repo (the `og-*.jpg` files are text banners). Previews are clearly-labelled illustrations and should be replaced with genuine captures once a seeded demo environment is available.

## Remaining issues

- `npm run build` could not complete in this sandbox because Prisma engine download (`binaries.prisma.sh`) is blocked by the sandbox network policy; the failure is a pre-existing type error in `scripts/decimal-backfill.ts` (`@prisma/client` not generated). Compile, lint and the dev server for the landing page all succeeded; changed files type-check cleanly.
- `npm ci` reports the repo's `package-lock.json` is out of sync with `package.json` (pre-existing); installs used the frozen `pnpm-lock.yaml`.
- Pricing tiers shown on the landing page are marketing tiers; the billing backend’s plan keys are `starter`/`professional`/`enterprise` managed in the admin console. No billing behaviour was changed.

## Validation performed

- All navigation anchors resolve; all internal routes return 200.
- Existing test suite: **357/357 passing** (`node --test scripts/tests/*.test.mjs`).
- TypeScript: no errors in changed files (remaining errors are the pre-existing ungenerated Prisma client).
- ESLint on changed files: only pre-existing warnings.
- Dev server renders `/`, `/downloads`, `/changelog`, `/help`, `/docs`, `/login`, `/sitemap.xml` with 200.