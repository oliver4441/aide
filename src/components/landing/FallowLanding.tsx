"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { UnifiedRelease } from "@/lib/releases";
import "./fallow.css";
import "./fallow-landing.css";

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

const PRODUCT_MENU = [
  { label: "One workspace", href: "#workspace", note: "Connected operations" },
  { label: "Everyday operations", href: "#operations", note: "POS & inventory" },
  { label: "Accounting", href: "#accounting", note: "Double-entry books" },
  { label: "Inventory & stock", href: "#inventory", note: "Stock intelligence" },
  { label: "Customers & suppliers", href: "#relationships", note: "Live" },
  { label: "CRM", href: "#relationships", note: "Next", next: true },
  { label: "Reports & insights", href: "#insights", note: "Live" },
];

const RESOURCE_MENU = [
  { label: "Downloads", href: "/downloads", note: "APK · Desktop · PWA" },
  { label: "Changelog", href: "/changelog", note: "Releases" },
  { label: "Help centre", href: "/help", note: "Guides & FAQ" },
  { label: "Documentation", href: "/docs", note: "Setup & API" },
];

/* ------------------------------------------------------------------ */
/* Copy                                                                */
/* ------------------------------------------------------------------ */

const FLOW_NODES = [
  {
    index: "01",
    title: "Sales",
    copy: "Every completed sale is recorded once — with line items, payment method and customer — and flows onward instead of being re-keyed.",
    tag: "Live",
  },
  {
    index: "02",
    title: "Inventory",
    copy: "Stock moves with each sale and adjustment, tracked in an auditable movement ledger so counts stay honest.",
    tag: "Live",
  },
  {
    index: "03",
    title: "Expenses & cash",
    copy: "Cash movements and expenses land in the same financial records, not a separate notebook.",
    tag: "Live",
  },
  {
    index: "04",
    title: "Customers & suppliers",
    copy: "Customer invoices and supplier bills keep receivables and payables in one place, with aging when they run late.",
    tag: "Live",
  },
  {
    index: "05",
    title: "Accounting",
    copy: "POS sales post to a double-entry ledger automatically, and statements build from it.",
    tag: "Live",
  },
  {
    index: "06",
    title: "Reports & insights",
    copy: "Revenue, profit and stock reports turn activity into answers. AI summaries are on the way.",
    tag: "Live + next",
  },
];

const OPS_FEATURES = [
  {
    title: "Fast point of sale",
    copy: "Search products, add to a cart and close the sale in seconds — with a layout built for a busy counter.",
    tag: "Live",
  },
  {
    title: "Cash, M-Pesa & card",
    copy: "Record cash, M-Pesa and card payments, including split payments and discounts, with VAT handled.",
    tag: "Live",
  },
  {
    title: "Receipts that travel",
    copy: "Thermal or A4 receipts with a QR code your customer can scan, and reprints from sales history.",
    tag: "Live",
  },
  {
    title: "Products & categories",
    copy: "Products, prices, SKUs and categories — with CSV and Excel import to bring a catalogue in quickly.",
    tag: "Live",
  },
  {
    title: "Stock adjustments",
    copy: "Record adjustments against a movement ledger so every change has a reason and an audit trail.",
    tag: "Live",
  },
  {
    title: "Low-stock alerts",
    copy: "Know when fast movers are running low before the shelf empties, with per-product thresholds.",
    tag: "Live",
  },
  {
    title: "Sales history",
    copy: "Filter by date, reprint receipts and export sales as CSV or JSON whenever you need them.",
    tag: "Live",
  },
  {
    title: "Offline transactions",
    copy: "Sales and stock run on the device and sync when you reconnect — the till stays open when the internet doesn't.",
    tag: "Live",
  },
];

const ACCOUNTING_FEATURES = [
  {
    title: "Double-entry ledger",
    copy: "Every sale and entry posts debits and credits to a chart of accounts — the books balance by design.",
    tag: "Live",
  },
  {
    title: "Chart of accounts & journals",
    copy: "A seeded Kenyan chart of accounts, with manual journal entries when you need to correct or accrue.",
    tag: "Live",
  },
  {
    title: "Customer invoices & supplier bills",
    copy: "Issue invoices, record supplier bills, allocate payments and track receivables and payables.",
    tag: "Live",
  },
  {
    title: "Payments & expenses",
    copy: "Record payments, cash movements and expenses against the right accounts, with cash-office controls.",
    tag: "Live",
  },
  {
    title: "Financial reports",
    copy: "Profit & loss, balance sheet, cash flow, trial balance and a VAT summary — all generated from the ledger.",
    tag: "Live",
  },
  {
    title: "Accounting periods",
    copy: "Close and review periods with a clear audit trail, so month-end is a process, not a scramble.",
    tag: "Live",
  },
  {
    title: "Bank reconciliation",
    copy: "Import a bank or M-Pesa statement CSV, spot duplicates and match credits to your recorded sales.",
    tag: "Live",
  },
  {
    title: "Fixed assets & depreciation",
    copy: "Track fixed assets and run depreciation entries that post into the same ledger.",
    tag: "Live",
  },
];

const INVENTORY_FEATURES = [
  { title: "Stock levels", copy: "Live quantities per product, with low-stock thresholds you set.", tag: "Live" },
  { title: "Movement ledger", copy: "Sales, adjustments, transfers and receipts all recorded as movements.", tag: "Live" },
  { title: "Product costs & valuation", copy: "Weighted-average stock valuation from recorded buying costs.", tag: "Live" },
  { title: "Reordering & alerts", copy: "Low-stock monitoring and reorder points so you restock before you run out.", tag: "Live" },
  { title: "Inventory reports", copy: "Valuation and movement reports you can export for your accountant.", tag: "Live" },
  { title: "Multi-location stock", copy: "Track stock across branches and locations on the Business plan.", tag: "Business" },
];

const RELATIONSHIP_LIVE = [
  { title: "Customer profiles", copy: "Contact details, balances and notes in one record.", tag: "Live" },
  { title: "Invoices & balances", copy: "Customer invoices, payment allocation and receivable aging.", tag: "Live" },
  { title: "Supplier records", copy: "Suppliers, bills and payables in the same workspace.", tag: "Live" },
  { title: "Receivables & payables", copy: "Aging reports for both sides of the ledger.", tag: "Live" },
];

const RELATIONSHIP_NEXT = [
  "Customer segmentation",
  "Leads & opportunities",
  "Follow-ups & reminders",
  "Sales pipeline management",
];

const INSIGHTS_LIVE = [
  "Revenue trends over time",
  "Sales performance & top products",
  "Payment-method breakdown",
  "Profit and margin",
  "Inventory insights",
  "CSV & JSON exports",
];

const INSIGHTS_NEXT = [
  "Plain-language performance summaries",
  "Unusual-activity alerts",
  "Profitability & cash-flow forecasts",
];

const PLATFORMS = [
  {
    mark: "◎",
    name: "Web / PWA",
    badge: "Cloud sync + offline",
    copy: "Install from any browser. Full offline-first POS, inventory and accounting, with cloud sync when you reconnect. Sign in with your Aide account.",
    meta: "manifest.webmanifest · standalone · theme #14130f",
    href: "/login",
    cta: "Open web app",
  },
  {
    mark: "◆",
    name: "Android APK",
    badge: "Native, local-first",
    copy: "A native phone and tablet app with real system alerts and a collapsible nav rail. Local-only: no account and no cloud sync, so export your data before uninstalling.",
    meta: "Verified SHA-256 · signed with the pinned release key",
    href: "/downloads#android",
    cta: "Get the APK",
  },
  {
    mark: "▣",
    name: "Desktop",
    badge: "Windows · macOS · Linux",
    copy: "Installers for a fixed counter till, running the Aide web workspace in a native window using your Aide account. Published as their own GitHub releases.",
    meta: "EXE · DMG · APPIMAGE · DEB",
    href: "/downloads#desktop",
    cta: "Get desktop",
  },
];

const PLANS = [
  {
    name: "Free",
    price: "KSh 0",
    period: "/month",
    note: "For the sole trader finding their feet.",
    features: [
      "1 business & 1 device",
      "Up to 100 products",
      "Offline POS & receipts",
      "Cash, M-Pesa & card",
      "Double-entry accounting & statements",
      "CSV & JSON export",
    ],
    cta: "Start free",
    popular: false,
  },
  {
    name: "Growth",
    price: "KSh 1,500",
    period: "/month",
    note: "For the counter that never stops.",
    features: [
      "Unlimited products",
      "Multi-device cloud sync",
      "Low-stock alerts",
      "Customer invoices & supplier bills",
      "Bank statement import & reconciliation",
      "Thermal & A4 receipts",
      "Priority support",
    ],
    cta: "Get Growth",
    popular: true,
  },
  {
    name: "Business",
    price: "KSh 4,500",
    period: "/month",
    note: "For branches growing together.",
    features: [
      "Everything in Growth",
      "Branches, staff roles & approvals",
      "Stock across locations",
      "Payroll time register",
      "Tax & VAT reports",
      "API keys & webhooks",
      "Onboarding assistance",
    ],
    cta: "Start with Business",
    popular: false,
  },
];

const TRUST = [
  {
    title: "Data ownership & export",
    copy: "Export products, sales and reports as CSV or JSON whenever you want — your data stays yours.",
    tag: "Live",
  },
  {
    title: "Account security",
    copy: "Email and password with bcrypt hashing, plus optional TOTP two-factor authentication.",
    tag: "Live",
  },
  {
    title: "Role-based access",
    copy: "Owner, manager and staff roles scope who can see and change what.",
    tag: "Live",
  },
  {
    title: "Business isolation",
    copy: "Every record is scoped to its business. One tenant cannot read another's data.",
    tag: "Live",
  },
  {
    title: "Backup & sync",
    copy: "PWA data syncs to the cloud when online. The Android APK is local-only and is not backed up automatically.",
    tag: "Live",
  },
  {
    title: "Offline data protection",
    copy: "Offline records stay on the device until they sync — no sale is lost when the connection drops.",
    tag: "Live",
  },
  {
    title: "Product updates",
    copy: "Regular releases with public changelogs and SHA-256 checksums on every build.",
    tag: "Live",
  },
];

const FAQS = [
  {
    q: "Does Aide work without internet?",
    a: "Yes. The web app and PWA run sales, inventory and accounting locally and sync to the cloud when you reconnect. The Android APK is local-only — it keeps data on the device and does not sync, so export anything you need to keep before uninstalling.",
  },
  {
    q: "Is Aide just a POS, or does it do accounting too?",
    a: "Aide keeps double-entry books. When a sale completes it posts to your ledger automatically, and you get profit & loss, balance sheet, cash flow, trial balance and VAT reports. Customer invoices, supplier bills, payments and expenses are tracked in the same workspace.",
  },
  {
    q: "What does it cost to start?",
    a: "Free to start, no card required. Growth is KSh 1,500/month and Business is KSh 4,500/month when you need sync, branches, bank reconciliation and support. Core double-entry accounting is included on every plan.",
  },
  {
    q: "Which CRM and AI features are available today?",
    a: "Customer and supplier records, invoices and aging reports are live. CRM capabilities such as segmentation, leads and pipelines, and AI-powered summaries, are on the roadmap and clearly labelled as such on this page.",
  },
  {
    q: "Where do I download Aide?",
    a: "The downloads page has the latest signed Android APK, SHA-256 checksums, every GitHub release and a live changelog. Desktop installers for Windows, macOS and Linux are there too.",
  },
  {
    q: "Can I export my business data?",
    a: "Everything is yours. Export products, sales and reports as CSV or JSON whenever you need them for your accountant.",
  },
];

/* ------------------------------------------------------------------ */
/* Small components                                                    */
/* ------------------------------------------------------------------ */

const vars = (values: Record<string, string | number>) => values as CSSProperties;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function Tag({ label, next }: { label: string; next?: boolean }) {
  return (
    <span className={`fl-tag ${next ? "fl-tag--next" : "fl-tag--live"}`}>
      <span className="fl-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

function Releases() {
  const [releases, setReleases] = useState<UnifiedRelease[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/changelog")
      .then((res) => (res.ok ? res.json() : { releases: [] }))
      .then((data) => {
        if (active) setReleases(Array.isArray(data?.releases) ? data.releases.slice(0, 3) : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="fallow-release-grid">
      {releases.length === 0
        ? ["", "", ""].map((_, i) => (
            <div key={i} className="fallow-release-card fallow-release-empty">
              Waiting for the first release…
            </div>
          ))
        : releases.map((r) => (
            <article key={r.tag ?? r.name ?? "release"} className="fallow-release-card">
              <div className="fallow-release-top">
                <span className="fallow-release-version">v{r.version ?? r.tag}</span>
                <span className="fallow-release-family">
                  {r.family === "desktop" ? "Desktop" : "Android"}
                </span>
              </div>
              <p className="fallow-release-date">
                {r.publishedAt
                  ? new Date(r.publishedAt).toLocaleDateString("en-KE", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })
                  : "—"}
              </p>
              <p className="fallow-release-notes">
                {(r.notes ?? "Release notes on GitHub.")
                  .replace(/[#*_]/g, "")
                  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
                  .split("\n")
                  .filter(Boolean)
                  .slice(0, 3)
                  .join(" · ")}
              </p>
              {r.url && (
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="fallow-release-link">
                  View on GitHub ↗
                </a>
              )}
            </article>
          ))}
    </div>
  );
}

/* Illustrative application previews — these mirror the real Aide workspace
   layout (sidebar + dashboard + POS) using clearly sample figures. */

function DashboardPreview() {
  return (
    <div className="fl-preview" role="img" aria-label="Illustrative preview of the Aide workspace: today's revenue, profit, low-stock items and recent sales">
      <div className="fl-preview-bar" aria-hidden="true">
        <span className="fl-preview-dots"><i /><i /><i /></span>
        <span className="fl-preview-url">aide.omixsystems.store / dashboard</span>
      </div>
      <div className="fl-preview-body" aria-hidden="true">
        <div className="fl-preview-side">
          <span className="fl-preview-brand">Aide<span>.</span></span>
          <span className="fl-side-item fl-side-item--active"><i />Dashboard</span>
          <span className="fl-side-item"><i />Point of sale</span>
          <span className="fl-side-item"><i />Inventory</span>
          <span className="fl-side-item"><i />Accounting</span>
          <span className="fl-side-item"><i />Customers</span>
          <span className="fl-side-item"><i />Reports</span>
        </div>
        <div className="fl-preview-main">
          <div className="fl-preview-head">
            <h3>Today&apos;s business</h3>
            <span>Illustrative data</span>
          </div>
          <div className="fl-stat-grid">
            <div className="fl-stat">
              <span className="fl-stat-label">Sales</span>
              <span className="fl-stat-value">KSh 45,230</span>
            </div>
            <div className="fl-stat">
              <span className="fl-stat-label">Profit</span>
              <span className="fl-stat-value">KSh 12,410</span>
            </div>
            <div className="fl-stat fl-stat--accent">
              <span className="fl-stat-label">Low stock</span>
              <span className="fl-stat-value">3 items</span>
            </div>
          </div>
          <div className="fl-chart">
            <div className="fl-chart-title">Revenue rhythm · last 7 days</div>
            <div className="fl-bars"><i /><i /><i /><i /><i /><i /><i /></div>
          </div>
          <div className="fl-sales-list">
            <div className="fl-sale-row"><span>Order #0047 · <b>Kericho tea ×1</b></span><span className="fl-sale-method">M-Pesa</span></div>
            <div className="fl-sale-row"><span>Order #0046 · <b>Arabica coffee ×2</b></span><span className="fl-sale-method">Cash</span></div>
            <div className="fl-sale-row"><span>Order #0045 · <b>Groceries basket</b></span><span className="fl-sale-method">Card</span></div>
          </div>
        </div>
      </div>
      <div className="fl-preview-caption">
        <span>Aide workspace — illustrative preview</span>
        <Tag label="Sample data" />
      </div>
    </div>
  );
}

function PosPreview() {
  return (
    <div className="fl-mock" role="img" aria-label="Illustrative preview of the Aide point of sale screen with a cart and payment options">
      <div className="fl-mock-head" aria-hidden="true">
        <h3>Point of sale</h3>
        <span>Counter 01 · shift open</span>
      </div>
      <div className="fl-mock-body" aria-hidden="true">
        <div className="fl-sale-row"><span>Arabica coffee × 2</span><span><b>KSh 1,700</b></span></div>
        <div className="fl-sale-row"><span>Kericho black tea × 1</span><span><b>KSh 320</b></span></div>
        <div className="fl-sale-row"><span>Subtotal</span><span><b>KSh 2,020</b></span></div>
        <div className="fl-sale-row"><span className="fl-sale-method">VAT 16% incl.</span><span>KSh 279</span></div>
        <div className="fl-valuation">
          <span>Total · M-Pesa</span>
          <b>KSh 2,020</b>
        </div>
        <div className="fl-sale-row" style={{ marginTop: ".2rem" }}>
          <span className="fl-sale-method">Cash</span>
          <span className="fl-sale-method">M-Pesa</span>
          <span className="fl-sale-method">Card</span>
          <span className="fl-sale-method">Split</span>
        </div>
      </div>
      <div className="fl-preview-caption">
        <span>Illustrative preview</span>
        <Tag label="Sample data" />
      </div>
    </div>
  );
}

function AccountingPreview() {
  return (
    <div className="fl-mock" role="img" aria-label="Illustrative preview of the Aide accounting statements showing profit and loss and balance sheet lines">
      <div className="fl-mock-head" aria-hidden="true">
        <h3>Profit &amp; loss</h3>
        <span>Period · March 2026</span>
      </div>
      <div className="fl-mock-body" aria-hidden="true">
        <div className="fl-stmt-row fl-stmt-row--head"><span>Account</span><span>KES</span></div>
        <div className="fl-stmt-row"><span>4000 · Sales revenue</span><span>128,400</span></div>
        <div className="fl-stmt-row"><span>5000 · Cost of goods sold</span><span>(74,120)</span></div>
        <div className="fl-stmt-row fl-stmt-row--accent"><span>Gross profit</span><span>54,280</span></div>
        <div className="fl-stmt-row"><span>6000 · Operating expenses</span><span>(28,910)</span></div>
        <div className="fl-stmt-row fl-stmt-row--total"><span>Net profit</span><span>25,370</span></div>
      </div>
      <div className="fl-preview-caption">
        <span>Generated from the double-entry ledger</span>
        <Tag label="Sample data" />
      </div>
    </div>
  );
}

function InventoryPreview() {
  return (
    <div className="fl-mock" role="img" aria-label="Illustrative preview of the Aide inventory screen showing stock levels and a low-stock status">
      <div className="fl-mock-head" aria-hidden="true">
        <h3>Inventory</h3>
        <span>126 SKUs</span>
      </div>
      <div className="fl-mock-body" aria-hidden="true">
        <table className="fl-table">
          <thead>
            <tr><th>Product</th><th>Stock</th><th>Status</th></tr>
          </thead>
          <tbody>
            <tr><td>Arabica coffee 250g</td><td>42</td><td><span className="fl-pill fl-pill--ok">In stock</span></td></tr>
            <tr><td>Kericho black tea</td><td>18</td><td><span className="fl-pill fl-pill--ok">In stock</span></td></tr>
            <tr><td>Refined sugar 1kg</td><td>4</td><td><span className="fl-pill fl-pill--low">Low stock</span></td></tr>
            <tr><td>Cooking oil 1L</td><td>9</td><td><span className="fl-pill fl-pill--ok">In stock</span></td></tr>
          </tbody>
        </table>
        <div className="fl-valuation">
          <span>Stock valuation · weighted average cost</span>
          <b>KSh 84,600</b>
        </div>
      </div>
      <div className="fl-preview-caption">
        <span>Illustrative preview</span>
        <Tag label="Sample data" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Navigation dropdown                                                 */
/* ------------------------------------------------------------------ */

function MenuDropdown({ label, items }: { label: string; items: { label: string; href: string; note: string; next?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="fl-menu-wrap" ref={ref}>
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        {label}
        <span className="fl-menu-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="fl-menu" role="menu">
          {items.map((item) => (
            <a
              key={item.href + item.label}
              href={item.href}
              role="menuitem"
              data-next={item.next ? "" : undefined}
              onClick={() => setOpen(false)}
            >
              {item.label}
              <span className="fl-menu-sub">{item.note}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Landing                                                             */
/* ------------------------------------------------------------------ */

export default function FallowLanding() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  /* Scroll progress + reveal-on-scroll. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const set = (name: string, value: string) => root.style.setProperty(name, value);
    let frame = 0;

    const update = () => {
      frame = 0;
      const vh = window.innerHeight || 1;
      const y = window.scrollY;
      const docMax = Math.max(1, document.documentElement.scrollHeight - vh);
      set("--scroll-progress", clamp01(y / docMax).toFixed(4));
      set("--nav-alpha", (0.78 + clamp01(y / 220) * 0.2).toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(".fl-reveal"));
    if (!("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <div ref={rootRef} className="fallow">
      <a href="#main" className="fallow-skip">
        Skip to content
      </a>

      <div className="fallow-progress" aria-hidden="true">
        <span />
      </div>

      <nav className="fallow-nav" aria-label="Primary">
        <Link href="/" prefetch={false} className="fallow-brand">
          Aide<span>.</span>
        </Link>

        <div className="fallow-nav-links">
          <MenuDropdown label="Product" items={PRODUCT_MENU} />
          <a href="#accounting">Accounting</a>
          <a href="#inventory">Inventory</a>
          <a href="#relationships">CRM</a>
          <a href="#pricing">Pricing</a>
          <Link href="/downloads" prefetch={false}>Downloads</Link>
          <MenuDropdown label="Resources" items={RESOURCE_MENU} />
          <Link href="/login" prefetch={false} className="fallow-nav-signin">Sign in</Link>
        </div>

        <Link href="/login" prefetch={false} className="fallow-nav-cta">
          Start free <span aria-hidden="true">↗</span>
        </Link>

        <button
          type="button"
          className="fallow-nav-toggle"
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={menuOpen}
          aria-controls="fallow-mobile-menu"
          onClick={() => setMenuOpen((o) => !o)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            {menuOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="m6 6 12 12M18 6 6 18" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
            )}
          </svg>
        </button>
      </nav>

      {menuOpen && (
        <div id="fallow-mobile-menu" className="fallow-mobile-menu">
          <details>
            <summary>Product ▾</summary>
            <div>
              {PRODUCT_MENU.map((item) => (
                <a key={item.label} href={item.href} onClick={() => setMenuOpen(false)}>
                  {item.label} <span>{item.note}</span>
                </a>
              ))}
            </div>
          </details>
          <a href="#accounting" onClick={() => setMenuOpen(false)}>Accounting</a>
          <a href="#inventory" onClick={() => setMenuOpen(false)}>Inventory</a>
          <a href="#relationships" onClick={() => setMenuOpen(false)}>CRM</a>
          <a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a>
          <Link href="/downloads" prefetch={false} onClick={() => setMenuOpen(false)}>Downloads</Link>
          <details>
            <summary>Resources</summary>
            <div>
              {RESOURCE_MENU.map((item) => (
                <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
                  {item.label} <span>{item.note}</span>
                </a>
              ))}
            </div>
          </details>
          <div className="fallow-mobile-cta">
            <Link href="/login" prefetch={false} onClick={() => setMenuOpen(false)}>Sign in</Link>
            <Link href="/login" prefetch={false} onClick={() => setMenuOpen(false)}>Start free ↗</Link>
          </div>
        </div>
      )}

      <main id="main">
        {/* ------------------------------- HERO ------------------------------ */}
        <section className="fl-hero" aria-labelledby="hero-title">
          <div className="fl-hero-grid">
            <div className="fl-hero-copy">
              <p className="fl-hero-kicker">Business management for shops that never stop</p>
              <h1 id="hero-title" className="fl-hero-title">
                Run your business. <em>Understand every number.</em>
              </h1>
              <p className="fl-hero-sub">
                From everyday sales and stock to accounting, customers and performance, Aide
                brings your business operations into one connected workspace. Work online or
                offline — and keep your business moving.
              </p>
              <div className="fl-hero-ctas">
                <Link href="/login" prefetch={false} className="fl-btn fl-btn--primary">
                  Start free <span aria-hidden="true">↗</span>
                </Link>
                <a href="#workspace" className="fl-btn fl-btn--ghost">Explore Aide</a>
              </div>
              <div className="fl-hero-chips">
                <span className="fl-chip"><span className="fl-dot" aria-hidden="true" />Works offline · syncs when you reconnect</span>
                <span className="fl-chip"><span className="fl-dot" aria-hidden="true" />Daily operations + financial visibility</span>
              </div>
              <div className="fl-hero-meta">
                <span>Sales</span>
                <span>Inventory</span>
                <span>Accounting</span>
                <span>Customers</span>
                <span>Reports</span>
                <span>Offline-first</span>
              </div>
            </div>
            <div className="fl-hero-preview">
              <DashboardPreview />
            </div>
          </div>
        </section>

        {/* --------------------------- ONE WORKSPACE ------------------------- */}
        <section id="workspace" className="fl-section fl-section--alt" aria-labelledby="workspace-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">01 / One workspace</p>
              <h2 id="workspace-title" className="fl-section-title">
                One workspace. <em>Connected operations.</em>
              </h2>
              <p className="fl-prose">
                Aide is built around a single business record. The same sale that rings up at the
                till updates stock, posts to your ledger and shows up in reports — so the picture
                you see is the picture your accountant gets.
              </p>
            </div>

            <div className="fl-flow">
              {FLOW_NODES.map((node, i) => (
                <article
                  key={node.index}
                  className="fl-node fl-reveal"
                  style={vars({ "--ci": i })}
                >
                  <div className="fl-node-top">
                    <span className="fl-node-index">{node.index}</span>
                    <Tag label={node.tag} next={node.tag.includes("next")} />
                  </div>
                  <h3 className="fl-node-title">{node.title}</h3>
                  <p className="fl-node-copy">{node.copy}</p>
                  {i < FLOW_NODES.length - 1 && (
                    <span className="fl-node-arrow" aria-hidden="true">→</span>
                  )}
                </article>
              ))}
            </div>

            <p className="fl-note" style={{ marginTop: "1.6rem" }}>
              <strong>Honest by design:</strong> sales, stock, expenses, customers and accounting
              are connected today. CRM and AI insights are in progress and are labelled as such —
              we don&apos;t advertise what isn&apos;t built yet.
            </p>
          </div>
        </section>

        {/* ------------------------ EVERYDAY OPERATIONS ---------------------- */}
        <section id="operations" className="fl-section" aria-labelledby="operations-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">02 / Everyday operations</p>
              <h2 id="operations-title" className="fl-section-title">
                The daily work, <em>handled.</em>
              </h2>
              <p className="fl-prose">
                Ring up sales, take cash, M-Pesa or card, print receipts, manage products and
                adjust stock — all from a workspace that keeps working when the internet doesn&apos;t.
              </p>
            </div>

            <div className="fl-split" style={{ marginTop: "2.4rem" }}>
              <div className="fl-reveal">
                <PosPreview />
              </div>
              <div>
                <div className="fl-feature-list">
                  {OPS_FEATURES.map((feature, i) => (
                    <div key={feature.title} className="fl-feature fl-reveal" style={vars({ "--ci": i })}>
                      <span className="fl-feature-num">{String(i + 1).padStart(2, "0")}</span>
                      <div>
                        <h3>
                          {feature.title} <Tag label={feature.tag} />
                        </h3>
                        <p>{feature.copy}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------- ACCOUNTING -------------------------- */}
        <section id="accounting" className="fl-section fl-section--alt" aria-labelledby="accounting-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">03 / Accounting &amp; financial control</p>
              <h2 id="accounting-title" className="fl-section-title">
                From sales to <em>financial clarity.</em>
              </h2>
              <p className="fl-prose">
                Aide keeps double-entry books behind the till. When a sale completes, it posts to
                your ledger automatically — so your profit, balance sheet and cash position reflect
                what actually happened, not what someone re-typed.
              </p>
            </div>

            <div className="fl-split" style={{ marginTop: "2.4rem" }}>
              <div className="fl-reveal">
                <AccountingPreview />
              </div>
              <div>
                <div className="fl-card-grid" style={{ marginTop: 0, gridTemplateColumns: "repeat(auto-fit, minmax(13rem, 1fr))" }}>
                  {ACCOUNTING_FEATURES.map((feature, i) => (
                    <article key={feature.title} className="fl-card fl-reveal" style={vars({ "--ci": i })}>
                      <h3>{feature.title}</h3>
                      <p>{feature.copy}</p>
                      <div style={{ marginTop: "auto" }}>
                        <Tag label={feature.tag} />
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>

            <p className="fl-note" style={{ marginTop: "1.8rem" }}>
              <strong>What&apos;s next:</strong> live bank feeds, recurring entries and automated
              tax filing are on the roadmap. Today, bank reconciliation is CSV-based and nothing
              posts from your bank automatically. We won&apos;t claim full accounting coverage until
              the remaining workflows are connected and tested.
            </p>
          </div>
        </section>

        {/* ------------------------------ INVENTORY -------------------------- */}
        <section id="inventory" className="fl-section" aria-labelledby="inventory-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">04 / Inventory &amp; stock intelligence</p>
              <h2 id="inventory-title" className="fl-section-title">
                More than <em>a product list.</em>
              </h2>
              <p className="fl-prose">
                Stock levels, movement and costs live together — so you know what you have, what it
                cost, and what&apos;s about to run out. Inventory is connected to sales and the
                ledger, not a separate spreadsheet.
              </p>
            </div>

            <div className="fl-split" style={{ marginTop: "2.4rem" }}>
              <div className="fl-card-grid" style={{ marginTop: 0 }}>
                {INVENTORY_FEATURES.map((feature, i) => (
                  <article key={feature.title} className="fl-card fl-reveal" style={vars({ "--ci": i })}>
                    <h3>{feature.title}</h3>
                    <p>{feature.copy}</p>
                    <div style={{ marginTop: "auto" }}>
                      <Tag label={feature.tag} next={feature.tag === "Business"} />
                    </div>
                  </article>
                ))}
              </div>
              <div className="fl-reveal">
                <InventoryPreview />
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------- RELATIONSHIPS ------------------------- */}
        <section id="relationships" className="fl-section fl-section--alt" aria-labelledby="relationships-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">05 / Customers, suppliers &amp; CRM</p>
              <h2 id="relationships-title" className="fl-section-title">
                Know who you&apos;re selling to — <em>and who you owe.</em>
              </h2>
              <p className="fl-prose">
                Aide already keeps customer and supplier records, invoices and balances together.
                The next step is a CRM layer on top of the same data, so relationships don&apos;t
                live in a separate app.
              </p>
            </div>

            <div className="fl-card-grid">
              {RELATIONSHIP_LIVE.map((item, i) => (
                <article key={item.title} className="fl-card fl-reveal" style={vars({ "--ci": i })}>
                  <h3>{item.title}</h3>
                  <p>{item.copy}</p>
                  <div style={{ marginTop: "auto" }}>
                    <Tag label={item.tag} />
                  </div>
                </article>
              ))}
            </div>

            <div className="fl-card fl-card--plan fl-reveal" style={{ marginTop: "1.25rem", background: "var(--dark-loam)" }}>
              <div className="fl-node-top">
                <h3>CRM — on the roadmap</h3>
                <Tag label="In development" next />
              </div>
              <p>
                We&apos;re building a CRM on the customer data Aide already holds. These capabilities
                are planned, not shipped — and we&apos;ll label them clearly when they land.
              </p>
              <ul>
                {RELATIONSHIP_NEXT.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ------------------------------ INSIGHTS --------------------------- */}
        <section id="insights" className="fl-section" aria-labelledby="insights-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">06 / Business intelligence &amp; AI insights</p>
              <h2 id="insights-title" className="fl-section-title">
                See how the business is <em>really doing.</em>
              </h2>
              <p className="fl-prose">
                Reports turn activity into answers: what sold, what it cost, what you made. AI
                summaries are being built on top — we&apos;ll show them when they&apos;re real.
              </p>
            </div>

            <div className="fl-card-grid">
              <article className="fl-card fl-reveal">
                <div className="fl-node-top">
                  <h3>Available today</h3>
                  <Tag label="Live" />
                </div>
                <ul>
                  {INSIGHTS_LIVE.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
              <article className="fl-card fl-reveal" style={{ background: "var(--dark-loam)" }}>
                <div className="fl-node-top">
                  <h3>On the roadmap</h3>
                  <Tag label="In development" next />
                </div>
                <ul>
                  {INSIGHTS_NEXT.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
            </div>

            <p className="fl-note" style={{ marginTop: "1.6rem" }}>
              <strong>No fake assistant:</strong> there is no AI chat here. When AI summaries ship,
              they&apos;ll be clearly marked and based on your own numbers — never invented for effect.
            </p>
          </div>
        </section>

        {/* ------------------------------ DEVICES ---------------------------- */}
        <section id="download" className="fl-section fl-section--alt" aria-labelledby="download-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">07 / Work across devices</p>
              <h2 id="download-title" className="fl-section-title">
                Choose <em>your ground.</em>
              </h2>
              <p className="fl-prose">
                The same Aide workspace in your browser, on your phone, or on a fixed counter.
                Every build is published publicly with checksums and a changelog.
              </p>
            </div>

            <div className="fallow-platforms" style={{ marginTop: "2.4rem" }}>
              {PLATFORMS.map((platform, i) => (
                <article key={platform.name} className="fallow-platform fl-reveal" style={vars({ "--ci": i })}>
                  <span className="fallow-platform-mark" aria-hidden="true">{platform.mark}</span>
                  <h3>{platform.name}</h3>
                  <p className="fallow-platform-badge">{platform.badge}</p>
                  <p className="fallow-platform-copy">{platform.copy}</p>
                  <p className="fallow-platform-meta">{platform.meta}</p>
                  <Link href={platform.href} prefetch={false} className="fallow-platform-cta">
                    {platform.cta} ↗
                  </Link>
                </article>
              ))}
            </div>

            <div className="fl-note fl-reveal" style={{ marginTop: "1.8rem", display: "grid", gap: ".5rem" }}>
              <span><strong>Offline behaviour:</strong> the PWA stores data on the device and syncs to the cloud when you reconnect. The Android APK is local-only — its data is not automatically backed up, so export before uninstalling.</span>
              <span><strong>Sync:</strong> the web app syncs when online; if a change is still pending you&apos;ll see it in the app. We don&apos;t promise seamless sync where it hasn&apos;t been implemented and tested.</span>
              <span>
                All builds are verified with SHA-256 checksums and tracked in the{" "}
                <Link href="/downloads" prefetch={false} style={{ color: "var(--hot-red)", textDecoration: "underline" }}>downloads hub</Link>{" "}
                and{" "}
                <Link href="/changelog" prefetch={false} style={{ color: "var(--hot-red)", textDecoration: "underline" }}>changelog</Link>.
              </span>
            </div>
          </div>
        </section>

        {/* --------------------------- SOW / TEND / HARVEST ------------------ */}
        <section className="fl-section" aria-label="The practice: sow, tend, harvest">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">The practice</p>
              <h2 className="fl-section-title">
                Sow. Tend. <em>Harvest.</em>
              </h2>
            </div>
            <div className="fl-sow fl-reveal">
              <div>
                <h3>Sow <em>· Planting</em></h3>
                <p>Set the bench: products, prices, categories and your chart of accounts. One afternoon, then you&apos;re trading.</p>
                <Tag label="Setup" />
              </div>
              <div>
                <h3>Tend <em>· Tending</em></h3>
                <p>Sell at the till, count the shelves, reconcile the drawer. Offline is still open for business.</p>
                <Tag label="Daily operations" />
              </div>
              <div>
                <h3>Harvest <em>· Harvest</em></h3>
                <p>Close the books with clean statements, exports and a full history of every shilling.</p>
                <Tag label="Accounting" />
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ PRICING ---------------------------- */}
        <section id="pricing" className="fl-section fl-section--alt fl-pricing" aria-labelledby="pricing-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">08 / Pricing</p>
              <h2 id="pricing-title" className="fl-section-title">
                Start free. Grow when <em>the harvest calls.</em>
              </h2>
              <p className="fl-prose">
                Simple monthly pricing in KES. No hardware lock-in, no surprises. Every plan
                includes core double-entry accounting — you shouldn&apos;t have to pay extra just to
                understand your numbers.
              </p>
            </div>

            <div className="fallow-plans">
              {PLANS.map((plan, i) => (
                <article
                  key={plan.name}
                  className={`fallow-plan${plan.popular ? " fallow-plan--popular" : ""} fl-reveal`}
                  style={vars({ "--ci": i })}
                >
                  <div className="fallow-plan-head">
                    <h3>{plan.name}</h3>
                    {plan.popular && <span>Most sown</span>}
                  </div>
                  <p className="fallow-plan-price">
                    {plan.price}
                    <span>{plan.period}</span>
                  </p>
                  <p className="fallow-plan-note">{plan.note}</p>
                  <ul>
                    {plan.features.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                  <Link
                    href="/login"
                    prefetch={false}
                    className={`fallow-plan-cta${plan.popular ? " fallow-plan-cta--accent" : ""}`}
                  >
                    {plan.cta} ↗
                  </Link>
                </article>
              ))}
            </div>

            <div className="fl-pricing-note fl-reveal">
              <span>Prices shown monthly in KES</span>
              <span>No card required to start</span>
              <span>Core accounting on every plan</span>
            </div>
          </div>
        </section>

        {/* ------------------------------- TRUST ----------------------------- */}
        <section id="trust" className="fl-section" aria-labelledby="trust-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">09 / Trust &amp; security</p>
              <h2 id="trust-title" className="fl-section-title">
                Your data <em>is yours.</em>
              </h2>
              <p className="fl-prose">
                We describe only what Aide does today — no certifications or guarantees we
                haven&apos;t earned.
              </p>
            </div>

            <div className="fl-trust-grid">
              {TRUST.map((item, i) => (
                <div key={item.title} className="fl-reveal" style={vars({ "--ci": i })}>
                  <h3>{item.title}</h3>
                  <p>{item.copy}</p>
                  <Tag label={item.tag} />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------ RELEASES --------------------------- */}
        <section id="releases" className="fl-section fl-section--alt fl-releases" aria-labelledby="releases-title">
          <div className="fl-wrap">
            <div className="fl-section-head fl-reveal">
              <p className="fallow-kicker">Fresh from the field</p>
              <h2 id="releases-title" className="fl-section-title">
                What&apos;s new in <em>Aide</em>
              </h2>
              <p className="fl-prose">
                Live from GitHub Releases — Android APKs, desktop installers and every note that
                shipped with them.
              </p>
            </div>
            <div className="fl-reveal" style={{ marginTop: "2rem" }}>
              <Releases />
            </div>
            <div className="fallow-release-links fl-reveal">
              <Link href="/downloads" prefetch={false}>All downloads &amp; releases ↗</Link>
              <Link href="/changelog" prefetch={false}>Full changelog ↗</Link>
              <a href="https://github.com/oliver4441/aide/releases" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
            </div>
          </div>
        </section>

        {/* -------------------------------- FAQ ------------------------------ */}
        <section id="faq" className="fallow-faq fl-faq" aria-labelledby="faq-title">
          <div className="fallow-faq-inner">
            <p className="fallow-kicker">Questions, answered</p>
            <h2 id="faq-title" className="fallow-faq-title">Frequently asked</h2>
            {FAQS.map(({ q, a }) => (
              <details key={q} className="fallow-faq-item">
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ----------------------------- FINAL CTA --------------------------- */}
        <section className="fl-final" aria-labelledby="final-title">
          <div className="fl-final-inner fl-reveal">
            <p className="fallow-kicker">Ready when you are</p>
            <h2 id="final-title" className="fl-final-title">
              Your business deserves <em>a clearer picture.</em>
            </h2>
            <p className="fl-final-sub">
              Manage the work. Understand the numbers. Build with confidence.
            </p>
            <div className="fl-final-ctas">
              <Link href="/login" prefetch={false} className="fl-btn fl-btn--primary">
                Start using Aide <span aria-hidden="true">↗</span>
              </Link>
              <Link href="/docs" prefetch={false} className="fl-btn fl-btn--ghost">
                Read the docs
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="fallow-footer">
        <span>2026 Aide. All rights reserved.</span>
        <span>Built for offline-first business management</span>
        <div className="fallow-footer-links">
          <Link href="/downloads" prefetch={false}>Downloads</Link>
          <Link href="/changelog" prefetch={false}>Changelog</Link>
          <Link href="/help" prefetch={false}>Help</Link>
          <Link href="/docs" prefetch={false}>Docs</Link>
          <Link href="/privacy" prefetch={false}>Privacy</Link>
          <Link href="/terms" prefetch={false}>Terms</Link>
        </div>
      </footer>
    </div>
  );
}