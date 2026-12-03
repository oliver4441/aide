"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { UnifiedRelease } from "@/lib/releases";
import "./fallow.css";

const STAGE_VH = [170, 150, 190, 170, 200] as const;

const NAV_LINKS = [
  ["The practice", "#manifesto"],
  ["The toolkit", "#toolkit"],
  ["Every sale", "#receipt"],
  ["Pricing", "#pricing"],
  ["Download", "#download"],
  ["FAQ", "#faq"],
] as const;

const MANIFESTO = "Every sale is a seed. Every stock count, a season. Aide keeps the whole harvest in view — online or off.";
const MANIFESTO_ACCENT = new Set(["Aide", "harvest", "off."]);

const RAIL_ITEMS = [
  { code: "TILL-01", mark: "▦", title: "Point of sale", figure: "KSh 45,230", note: "sold today", tag: "Cash · M-Pesa · Card" },
  { code: "STOK-02", mark: "▣", title: "Inventory", figure: "126 SKUs", note: "on the shelves", tag: "CSV import · low-stock alerts" },
  { code: "RECE-03", mark: "◇", title: "Receipts", figure: "KSh 2,020", note: "latest sale", tag: "Print · QR · thermal" },
  { code: "SHFT-04", mark: "◷", title: "Shifts", figure: "18 orders", note: "today", tag: "Cash drawer · reconciliation" },
  { code: "RPRT-05", mark: "▤", title: "Reports", figure: "KSh 412,800", note: "this month", tag: "Revenue · profit · exports" },
  { code: "SYNC-06", mark: "◈", title: "Offline sync", figure: "100%", note: "capable", tag: "Works without internet" },
] as const;

const RECEIPT_ROWS = [
  ["Arabica coffee × 2", "KSh 1,700"],
  ["Kericho black tea × 1", "KSh 320"],
  ["Subtotal", "KSh 2,020"],
  ["VAT (16% incl.)", "KSh 279"],
  ["Total paid · M-Pesa", "KSh 2,020"],
] as const;

const SEASONS = [
  {
    name: "Spring",
    phase: "Planting",
    copy: "Set the bench: products, prices and categories. One afternoon, then you are trading.",
  },
  {
    name: "Summer",
    phase: "Tending",
    copy: "Sell at the till, count the shelves, reconcile the drawer. Offline is still open for business.",
  },
  {
    name: "Autumn",
    phase: "Harvest",
    copy: "Close the books with clean reports, exports and a full history of every shilling.",
  },
] as const;

const SEASON_FIGURES = [
  ["Revenue this season", "KES 128,400"],
  ["Units sold", "2,437"],
  ["Average order", "KES 52.70"],
] as const;

const PLANS = [
  {
    name: "Free",
    price: "KSh 0",
    period: "/month",
    note: "For the sole trader finding their feet.",
    features: ["1 business & 1 device", "Up to 100 products", "Offline POS & receipts", "Cash, M-Pesa & card", "CSV & JSON export"],
    cta: "Start free",
    popular: false,
  },
  {
    name: "Growth",
    price: "KSh 1,500",
    period: "/month",
    note: "For the counter that never stops.",
    features: ["Unlimited products", "Multi-device cloud sync", "Low-stock alerts", "Thermal & A4 receipts", "Priority support"],
    cta: "Get Growth",
    popular: true,
  },
  {
    name: "Business",
    price: "KSh 4,500",
    period: "/month",
    note: "For branches growing together.",
    features: ["Everything in Growth", "Branches & staff access", "Stock reconciliation", "Custom receipt footer", "Onboarding assistance"],
    cta: "Start with Business",
    popular: false,
  },
] as const;

const PLATFORMS = [
  {
    mark: "◎",
    name: "Web / PWA",
    badge: "Install from any browser",
    copy: "One installable app across Windows, macOS, Linux, Android and iOS. Offline-first, with cloud sync when you reconnect.",
    meta: "manifest.webmanifest · standalone · theme #14130f",
    href: "/login",
    cta: "Open web app",
  },
  {
    mark: "◆",
    name: "Android APK",
    badge: "Native, local-first",
    copy: "Real system alerts, a collapsible nav rail and all your records on the device. No account needed to start selling.",
    meta: "Verified SHA-256 · signed with the pinned release key",
    href: "/downloads#android",
    cta: "Get the APK",
  },
  {
    mark: "▣",
    name: "Desktop",
    badge: "Windows · macOS · Linux",
    copy: "Installers for a fixed counter till, published as their own GitHub releases so they move independently of Android.",
    meta: "EXE · DMG · APPIMAGE · DEB",
    href: "/downloads#desktop",
    cta: "Get desktop",
  },
] as const;

const FAQS = [
  {
    q: "Does Aide work without internet?",
    a: "Yes. Sales, inventory and receipts run locally in your browser. Changes sync to the cloud automatically when you reconnect.",
  },
  {
    q: "What does it cost to start?",
    a: "Free to start, no card required. Growth is KSh 1,500/month and Business is KSh 4,500/month when you need sync, branches and support.",
  },
  {
    q: "Where do I download the Android APK?",
    a: "The downloads page has the latest signed APK, SHA-256 checksums, every GitHub release and a live changelog. Desktop installers are there too.",
  },
  {
    q: "Can I export my business data?",
    a: "Everything is yours. Export products, sales and reports as CSV or JSON whenever you need them for your accountant.",
  },
  {
    q: "Which devices does it run on?",
    a: "Web, Android, Windows, macOS and Linux. One workspace, the same numbers, online or off.",
  },
] as const;

function FallowReleases() {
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

const vars = (values: Record<string, string | number>) => values as CSSProperties;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export default function FallowLanding() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const stages = Array.from(root.querySelectorAll<HTMLElement>("[data-stage]"));
    const rail = railRef.current;
    const set = (name: string, value: string) => root.style.setProperty(name, value);
    let frame = 0;

    const update = () => {
      frame = 0;
      const vh = window.innerHeight || 1;
      const y = window.scrollY;
      const docMax = Math.max(1, document.documentElement.scrollHeight - vh);

      set("--scroll-progress", clamp01(y / docMax).toFixed(4));
      set("--nav-alpha", (0.72 + clamp01(y / 220) * 0.26).toFixed(3));

      const local = stages.map((el) => {
        const rect = el.getBoundingClientRect();
        const top = rect.top + y;
        const through = clamp01((y - top) / Math.max(1, rect.height - vh));
        const enter = clamp01((y - (top - vh * 0.85)) / (vh * 0.85));
        return { through, enter };
      });

      const hero = local[0];
      set("--hero-y", `${(-hero.through * 96).toFixed(1)}px`);
      set("--hero-scale", (1 - hero.through * 0.14).toFixed(3));
      set("--hero-alpha", clamp01(1 - hero.through * 1.2).toFixed(3));
      set("--hint-alpha", clamp01(1 - hero.through / 0.1).toFixed(3));

      const manifesto = local[1];
      set("--manifesto-enter", clamp01((manifesto.enter - 0.1) / 0.6).toFixed(3));

      const toolkit = local[2];
      const railEnter = clamp01((toolkit.enter - 0.1) / 0.5);
      set("--rail-enter", railEnter.toFixed(3));
      set("--rail-progress", toolkit.through.toFixed(4));
      const viewport = rail?.parentElement?.clientWidth ?? 0;
      const overflow = Math.max(0, (rail?.scrollWidth ?? 0) - viewport + 48);
      set("--rail-x", `${(-toolkit.through * overflow).toFixed(1)}px`);

      const receipt = local[3];
      const packet = clamp01((receipt.enter - 0.1) / 0.55);
      set("--packet-enter", packet.toFixed(3));
      set("--packet-scale", (0.94 + packet * 0.06).toFixed(3));
      set("--packet-rotate", `${((1 - packet) * -2.5).toFixed(2)}deg`);

      const season = local[4];
      set("--season-enter", clamp01((season.enter - 0.1) / 0.5).toFixed(3));
      set("--plate-shift", `${(-season.through * 90).toFixed(1)}px`);
      set("--plate-scale", (1 + season.through * 0.08).toFixed(3));
      set("--season-1-alpha", clamp01(1 - (season.through - 0.05) / 0.22).toFixed(3));
      set("--season-2-alpha", (clamp01((season.through - 0.2) / 0.2) - clamp01((season.through - 0.58) / 0.2)).toFixed(3));
      set("--season-3-alpha", clamp01((season.through - 0.58) / 0.2).toFixed(3));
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
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = false;
    let running = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time: number) => {
      frame = 0;
      ctx.clearRect(0, 0, width, height);
      const rows = 14;
      for (let r = 0; r < rows; r += 1) {
        const baseY = height * 0.46 + r * (height * 0.042);
        const drift = reduce ? 0 : Math.sin(time / 2800 + r * 0.55) * 3;
        ctx.beginPath();
        ctx.moveTo(-24, baseY);
        for (let x = -24; x <= width + 24; x += 16) {
          ctx.lineTo(x, baseY + Math.sin(x / 96 + r * 0.7) * 6 + drift);
        }
        ctx.strokeStyle = r % 3 === 0 ? "rgba(255,107,87,.17)" : "rgba(243,239,230,.11)";
        ctx.lineWidth = r % 3 === 0 ? 1.4 : 1;
        ctx.stroke();
      }
      if (!reduce) {
        for (let i = 0; i < 6; i += 1) {
          const x = ((i * 211 + time * 0.014) % (width + 160)) - 80;
          const y = height * (0.54 + (i % 4) * 0.085);
          ctx.beginPath();
          ctx.arc(x, y, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255,107,87,.55)";
          ctx.fill();
        }
      }
      if (running && visible && !reduce) frame = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (running || reduce || document.hidden) return;
      running = true;
      frame = window.requestAnimationFrame(draw);
    };
    const stop = () => {
      running = false;
      window.cancelAnimationFrame(frame);
      frame = 0;
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(() => {
      resize();
      draw(0);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(canvas);
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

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
          {NAV_LINKS.map(([label, href]) => (
            <a key={label} href={href}>
              {label}
            </a>
          ))}
        </div>
        <Link href="/login" prefetch={false} className="fallow-nav-cta">
          Open Aide <span aria-hidden="true">↗</span>
        </Link>
      </nav>

      <main id="main">
        <div
          data-stage="hero"
          className="fallow-stage fallow-hero"
          style={{ height: `${STAGE_VH[0]}svh` }}
        >
          <div className="fallow-pin">
            <canvas ref={canvasRef} className="fallow-canvas" aria-hidden="true" />
            <div className="fallow-hero-lockup">
              <p className="fallow-kicker">For the shops that never stop</p>
              <h1 className="fallow-hero-title">AIDE</h1>
              <p className="fallow-hero-sub">Offline-first business management</p>
            </div>
            <div className="fallow-hint" aria-hidden="true">
              Scroll to cultivate ↓
            </div>
          </div>
        </div>

        <div
          data-stage="manifesto"
          id="manifesto"
          className="fallow-stage fallow-manifesto"
          style={{ height: `${STAGE_VH[1]}svh` }}
        >
          <div className="fallow-pin">
            <div className="fallow-manifesto-inner">
              <p className="fallow-kicker">01 / The practice</p>
              <p className="fallow-manifesto-copy">
                {MANIFESTO.split(" ").map((word, i) => (
                  <span
                    key={`${word}-${i}`}
                    className={`fallow-word${MANIFESTO_ACCENT.has(word) ? " fallow-word--accent" : ""}`}
                    style={vars({ "--wi": i })}
                  >
                    {word}
                  </span>
                ))}
              </p>
            </div>
          </div>
        </div>

        <div
          data-stage="toolkit"
          id="toolkit"
          className="fallow-stage fallow-toolkit"
          style={{ height: `${STAGE_VH[2]}svh` }}
        >
          <div className="fallow-pin">
            <div className="fallow-toolkit-head">
              <p className="fallow-kicker">02 / The toolkit</p>
              <h2 className="fallow-toolkit-title">Built for the daily grind.</h2>
            </div>
            <div className="fallow-rail-viewport">
              <div ref={railRef} className="fallow-rail-track">
                {RAIL_ITEMS.map((item, i) => (
                  <article key={item.code} className="fallow-card" style={vars({ "--ci": i })}>
                    <span className="fallow-card-code">{item.code}</span>
                    <span className="fallow-card-mark" aria-hidden="true">
                      {item.mark}
                    </span>
                    <h3 className="fallow-card-title">{item.title}</h3>
                    <p className="fallow-card-figure">{item.figure}</p>
                    <p className="fallow-card-note">{item.note}</p>
                    <p className="fallow-card-tag">{item.tag}</p>
                  </article>
                ))}
              </div>
            </div>
            <div className="fallow-meter" aria-hidden="true">
              <span />
            </div>
          </div>
        </div>

        <div
          data-stage="receipt"
          id="receipt"
          className="fallow-stage fallow-receipt"
          style={{ height: `${STAGE_VH[3]}svh` }}
        >
          <div className="fallow-pin">
            <div className="fallow-receipt-inner">
              <p className="fallow-kicker">03 / Every sale, accounted for</p>
              <div className="fallow-packet" style={{ marginTop: "1.5rem" }}>
                <div className="fallow-packet-top">
                  <span>Aide.</span>
                  <span>RECEIPT No. 0047</span>
                </div>
                <div className="fallow-packet-rule" />
                {RECEIPT_ROWS.map(([label, amount], i) => (
                  <div
                    key={label}
                    className={`fallow-packet-row${i === RECEIPT_ROWS.length - 1 ? " fallow-packet-row--total" : ""}`}
                    style={vars({ "--ri": i })}
                  >
                    <span>{label}</span>
                    <span>{amount}</span>
                  </div>
                ))}
                <div className="fallow-packet-foot">Thank you. Grow well.</div>
                <div className="fallow-perforation" />
              </div>
            </div>
          </div>
        </div>

        <div
          data-stage="seasons"
          id="seasons"
          className="fallow-stage fallow-seasons"
          style={{ height: `${STAGE_VH[4]}svh` }}
        >
          <div className="fallow-pin">
            <div className="fallow-plate" aria-hidden="true" />
            <div className="fallow-seasons-inner">
              <div className="fallow-season-head">
                <p className="fallow-kicker">04 / The seasons</p>
                <h2 className="fallow-season-title">Sow. Tend. Harvest.</h2>
              </div>
              <div style={{ position: "relative", minHeight: "9rem", marginTop: "2rem" }}>
                {SEASONS.map((season, i) => (
                  <div key={season.name} className={`fallow-phase fallow-phase-${i + 1}`}>
                    <p className="fallow-phase-name">
                      {season.name} / {season.phase}
                    </p>
                    <p className="fallow-phase-copy">{season.copy}</p>
                  </div>
                ))}
              </div>
              <dl className="fallow-figures">
                {SEASON_FIGURES.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <Link href="/login" prefetch={false} className="fallow-cta">
                Open Aide — it&apos;s free <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </div>

        <section id="pricing" className="fallow-section fallow-pricing">
          <div className="fallow-section-inner">
            <p className="fallow-kicker">05 / Subscriptions</p>
            <h2 className="fallow-section-title">Start free. Grow when the harvest calls.</h2>
            <p className="fallow-section-intro">
              Simple pricing in KES. No hardware lock-in, no surprises — pick the plan that
              fits your counter today.
            </p>
            <div className="fallow-plans">
              {PLANS.map((plan) => (
                <article
                  key={plan.name}
                  className={`fallow-plan${plan.popular ? " fallow-plan--popular" : ""}`}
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
          </div>
        </section>

        <section id="download" className="fallow-section fallow-download">
          <div className="fallow-section-inner">
            <p className="fallow-kicker">06 / Every device</p>
            <h2 className="fallow-section-title">Choose your ground.</h2>
            <p className="fallow-section-intro">
              The same workspace in your browser, on your phone or on a fixed counter.
              Every build is published publicly with checksums and a changelog.
            </p>
            <div className="fallow-platforms">
              {PLATFORMS.map((platform) => (
                <article key={platform.name} className="fallow-platform">
                  <span className="fallow-platform-mark" aria-hidden="true">
                    {platform.mark}
                  </span>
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
            <p className="fallow-section-foot">
              All builds are verified with SHA-256 checksums and tracked in the{" "}
              <Link href="/downloads" prefetch={false}>
                downloads hub
              </Link>
              .
            </p>
          </div>
        </section>

        <section id="releases" className="fallow-section fallow-releases">
          <div className="fallow-section-inner">
            <p className="fallow-kicker">07 / Fresh from the field</p>
            <h2 className="fallow-section-title">What&apos;s new in Aide</h2>
            <p className="fallow-section-intro">
              Live from GitHub Releases — Android APKs, desktop installers and every note
              that shipped with them.
            </p>
            <FallowReleases />
            <div className="fallow-release-links">
              <Link href="/downloads" prefetch={false}>
                All downloads &amp; releases ↗
              </Link>
              <Link href="/changelog" prefetch={false}>
                Full changelog ↗
              </Link>
              <a
                href="https://github.com/oliver4441/aide/releases"
                target="_blank"
                rel="noopener noreferrer"
              >
                GitHub ↗
              </a>
            </div>
          </div>
        </section>

        <section id="faq" className="fallow-faq">
          <div className="fallow-faq-inner">
            <p className="fallow-kicker">Questions, answered</p>
            <h2 className="fallow-faq-title">Frequently asked</h2>
            {FAQS.map(({ q, a }) => (
              <details key={q} className="fallow-faq-item">
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="fallow-footer">
        <span>2026 Aide. All rights reserved.</span>
        <span>Built for offline-first business management</span>
        <div className="fallow-footer-links">
          <Link href="/downloads" prefetch={false}>Downloads</Link>
          <Link href="/changelog" prefetch={false}>Changelog</Link>
          <a href="/help">Help</a>
        </div>
      </footer>
    </div>
  );
}
