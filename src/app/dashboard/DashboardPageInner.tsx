"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Box,
  History,
  Package,
  Search,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useDashboard } from "@/hooks/useDashboard";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import { useProducts } from "@/hooks/useProducts";
import { formatMoney } from "@/lib/format";
import "./dashboard.css";

type Period = "today" | "week";
type Density = "comfortable" | "compact";

const DENSITY_KEY = "aide_dash_density";
const MOTION_KEY = "aide_dash_motion";
const PERIOD_KEY = "aide_dash_period";

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 21) return "Good evening";
  return "Good night";
}

function greetingName(name?: string | null, email?: string | null): string {
  const n = name?.trim();
  if (n) return n.split(/\s+/)[0];
  const local = email?.split("@")[0]?.trim();
  if (local) return local.charAt(0).toUpperCase() + local.slice(1);
  return "there";
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString("en-KE", { month: "short", day: "numeric" });
}

function readStored<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  return raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

function compactMoney(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(Math.round(value));
}

export default function DashboardPageInner() {
  const { data: session, status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated" && (session?.user as any)?.role === "admin") {
      router.replace("/dashboard/admin");
    }
  }, [status, session, router]);

  const { data: business } = useBusinessSettings();
  const businessId = business?.id ?? (session?.user as any)?.businessId;
  const {
    todaySalesCount,
    todayRevenue,
    todayProfit,
    lowStockProducts,
    totalProducts,
    recentSales,
    weekSeries,
    weekRevenue,
    weekProfit,
    weekSalesCount,
    loading,
  } = useDashboard(businessId);
  const { data: inventory } = useProducts(businessId);
  const saleProducts = useMemo(
    () => inventory.filter((product) => product.isActive && !product.deletedAt),
    [inventory]
  );

  const [period, setPeriod] = useState<Period>("today");
  const [density, setDensity] = useState<Density>("comfortable");
  const [motion, setMotion] = useState(true);
  const [query, setQuery] = useState("");
  const heroRef = useRef<HTMLElement | null>(null);

  // Restore visual preferences after mount (avoids hydration mismatch).
  useEffect(() => {
    setPeriod(readStored<Period>(PERIOD_KEY, "today", ["today", "week"]));
    setDensity(readStored<Density>(DENSITY_KEY, "comfortable", ["comfortable", "compact"]));
    const storedMotion = window.localStorage.getItem(MOTION_KEY);
    if (storedMotion === "off") setMotion(false);
    else if (storedMotion === "on") setMotion(true);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(PERIOD_KEY, period);
  }, [period]);

  useEffect(() => {
    window.localStorage.setItem(DENSITY_KEY, density);
  }, [density]);

  useEffect(() => {
    window.localStorage.setItem(MOTION_KEY, motion ? "on" : "off");
  }, [motion]);

  // Ambient "window seat" light follows the pointer on desktop; skipped on
  // touch devices and whenever the user (or OS) turns motion off.
  useEffect(() => {
    const el = heroRef.current;
    if (!el || !motion) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    let raf = 0;
    let nextX = 0;
    let nextY = 0;
    const apply = () => {
      raf = 0;
      el.style.setProperty("--mx", nextX.toFixed(3));
      el.style.setProperty("--my", nextY.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      nextX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      nextY = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const onLeave = () => {
      nextX = 0;
      nextY = 0;
      if (!raf) raf = window.requestAnimationFrame(apply);
    };

    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [motion, loading]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return saleProducts;
    return saleProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q)
    );
  }, [saleProducts, query]);

  const visibleProducts = filteredProducts.slice(0, 10);
  const lowStockList = useMemo(
    () =>
      saleProducts
        .filter((p) => !p.isService && p.quantity <= p.lowStock)
        .sort((a, b) => a.quantity - b.quantity)
        .slice(0, 4),
    [saleProducts]
  );

  const weekMax = Math.max(1, ...weekSeries.map((d) => d.revenue));
  const revenue = period === "today" ? todayRevenue : weekRevenue;
  const profit = period === "today" ? todayProfit : weekProfit;
  const salesCount = period === "today" ? todaySalesCount : weekSalesCount;
  const averageSale = salesCount > 0 ? revenue / salesCount : 0;
  const periodLabel = period === "today" ? "Today" : "Last 7 days";
  const todayKey = weekSeries[weekSeries.length - 1]?.key;
  const userFirstName = greetingName(session?.user?.name, session?.user?.email);

  const shellClass = [
    "dash",
    density === "compact" ? "dash--compact" : "",
    motion ? "" : "dash--no-motion",
  ]
    .filter(Boolean)
    .join(" ");

  if (loading) {
    return (
      <div className={shellClass}>
        <section className="dash-hero">
          <div className="dash-hero-inner">
            <div className="dash-skel dash-skel--hero-copy" />
            <div className="dash-skel dash-skel--hero-card" />
          </div>
        </section>
        <div className="dash-body" aria-busy="true" aria-label="Loading dashboard">
          <div className="dash-kpis">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="dash-skel dash-skel--kpi" />
            ))}
          </div>
          <div className="dash-split">
            <div className="dash-skel dash-skel--panel" />
            <div className="dash-skel dash-skel--panel" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={shellClass}>
      {/* Full-bleed hero with ambient light and layered glass */}
      <section className="dash-hero" ref={heroRef} aria-labelledby="dash-hero-title">
        <div className="dash-ambient" aria-hidden="true">
          <span className="dash-glow dash-glow--one" />
          <span className="dash-glow dash-glow--two" />
          <span className="dash-glow dash-glow--three" />
          <span className="dash-beam" />
        </div>

        <div className="dash-hero-inner">
          <div className="dash-hero-copy">
            <p className="dash-eyebrow">
              <span className="dash-live-dot" aria-hidden="true" />
              {periodLabel} · {business?.name ?? "Your business"}
            </p>
            <h1 id="dash-hero-title" className="dash-title">
              {getGreeting()},<span>{userFirstName}</span>
            </h1>
            <p className="dash-lede">
              {salesCount > 0
                ? `You've rung up ${salesCount} ${salesCount === 1 ? "sale" : "sales"} ${
                    period === "today" ? "today" : "in the last 7 days"
                  } for ${formatMoney(revenue)} in revenue.`
                : "Your till is quiet right now. Start a sale and your live figures will appear here."}
            </p>

            <div className="dash-hero-actions">
              <Link href="/dashboard/pos" className="dash-btn dash-btn--primary">
                <ShoppingCart aria-hidden="true" />
                New Sale
              </Link>
              <Link href="/dashboard/reports" className="dash-btn dash-btn--glass">
                <BarChart3 aria-hidden="true" />
                View Reports
              </Link>
            </div>

            <div className="dash-controls" aria-label="Dashboard display controls">
              <div className="dash-segmented" role="group" aria-label="Time period">
                <button
                  type="button"
                  aria-pressed={period === "today"}
                  onClick={() => setPeriod("today")}
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-pressed={period === "week"}
                  onClick={() => setPeriod("week")}
                >
                  7 days
                </button>
              </div>
              <button
                type="button"
                className="dash-control"
                aria-pressed={density === "compact"}
                onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")}
              >
                {density === "compact" ? "Compact" : "Comfortable"}
              </button>
              <button
                type="button"
                className="dash-control"
                aria-pressed={motion}
                onClick={() => setMotion((v) => !v)}
              >
                {motion ? "Motion on" : "Motion off"}
              </button>
            </div>
          </div>

          <div className="dash-hero-visual">
            <div className="dash-glass dash-glass--main">
              <div className="dash-glass-head">
                <span>Revenue · {periodLabel}</span>
                <span className="dash-live-pill">
                  <Activity size={12} aria-hidden="true" />
                  Live
                </span>
              </div>
              <p className="dash-glass-label">{business?.currency ?? "KES"} performance</p>
              <p className="dash-glass-value">{formatMoney(revenue)}</p>
              <p className="dash-glass-sub">
                {salesCount} {salesCount === 1 ? "sale" : "sales"} · avg{" "}
                {formatMoney(averageSale)}
              </p>

              <div
                className="dash-spark"
                role="img"
                aria-label="Revenue for the last seven days"
              >
                {weekSeries.map((day, i) => {
                  const heightPct =
                    day.revenue > 0 ? Math.max(8, Math.round((day.revenue / weekMax) * 100)) : 4;
                  return (
                    <div key={day.key} className="dash-spark-col">
                      <span
                        className="dash-spark-bar"
                        style={{ "--h": `${heightPct}%`, "--i": i } as CSSProperties}
                        title={`${day.dateLabel}: ${formatMoney(day.revenue)}`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="dash-spark-axis" aria-hidden="true">
                {weekSeries.map((day) => (
                  <span key={day.key}>{day.label}</span>
                ))}
              </div>
            </div>

            <div className="dash-glass dash-float dash-float--profit">
              <span className="dash-float-label">Profit · {periodLabel}</span>
              <strong>{formatMoney(profit)}</strong>
              <span className="dash-float-meta">After cost of goods</span>
            </div>

            <div
              className={`dash-glass dash-float dash-float--stock${
                lowStockProducts > 0 ? " is-alert" : ""
              }`}
            >
              <span className="dash-float-label">Low stock</span>
              <strong>{lowStockProducts}</strong>
              {lowStockProducts > 0 ? (
                <Link href="/dashboard/inventory" className="dash-float-link">
                  Restock now →
                </Link>
              ) : (
                <span className="dash-float-meta">All products stocked</span>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="dash-body">
        {/* KPI row */}
        <section className="dash-kpis" aria-label="Key figures">
          <article className="dash-kpi dash-reveal" style={{ "--i": 0 } as CSSProperties}>
            <span className="dash-kpi-icon">
              <Wallet aria-hidden="true" />
            </span>
            <p className="dash-kpi-label">Revenue · {periodLabel}</p>
            <p className="dash-kpi-value">{formatMoney(revenue)}</p>
            <p className="dash-kpi-meta">
              {todaySalesCount > 0
                ? `${todaySalesCount} ${todaySalesCount === 1 ? "sale" : "sales"} today`
                : "No sales yet today"}
            </p>
          </article>

          <article className="dash-kpi dash-reveal" style={{ "--i": 1 } as CSSProperties}>
            <span className="dash-kpi-icon">
              <TrendingUp aria-hidden="true" />
            </span>
            <p className="dash-kpi-label">Profit · {periodLabel}</p>
            <p className="dash-kpi-value">{formatMoney(profit)}</p>
            <p className="dash-kpi-meta">
              {revenue > 0
                ? `${Math.round((profit / revenue) * 100)}% margin`
                : "No margin recorded yet"}
            </p>
          </article>

          <article className="dash-kpi dash-reveal" style={{ "--i": 2 } as CSSProperties}>
            <span className="dash-kpi-icon">
              <Package aria-hidden="true" />
            </span>
            <p className="dash-kpi-label">Products</p>
            <p className="dash-kpi-value">{totalProducts}</p>
            <p className="dash-kpi-meta">
              {lowStockProducts > 0 ? `${lowStockProducts} low stock` : "All stocked"}
            </p>
          </article>

          <article
            className="dash-kpi dash-reveal"
            style={{ "--i": 3 } as CSSProperties}
          >
            <span className="dash-kpi-icon">
              <AlertTriangle aria-hidden="true" />
            </span>
            <p className="dash-kpi-label">Low Stock</p>
            <p className="dash-kpi-value">{lowStockProducts}</p>
            <p className="dash-kpi-meta">
              {lowStockProducts > 0 ? "Check inventory" : "All stocked"}
            </p>
          </article>
        </section>

        {/* Chart + low-stock watchlist */}
        <section className="dash-split" aria-label="Trends and stock watch">
          <article className="dash-panel dash-reveal" style={{ "--i": 0 } as CSSProperties}>
            <div className="dash-section-head">
              <div className="dash-section-head-copy">
                <p className="dash-kicker">Last 7 days</p>
                <h2 className="dash-section-title">Revenue rhythm</h2>
                <p className="dash-section-copy">
                  {formatMoney(weekRevenue)} across {weekSalesCount}{" "}
                  {weekSalesCount === 1 ? "sale" : "sales"}.
                </p>
              </div>
              <Link href="/dashboard/reports" className="dash-link">
                Full report <ArrowUpRight aria-hidden="true" />
              </Link>
            </div>

            <div className="dash-chart" role="img" aria-label="Daily revenue for the last 7 days">
              {weekSeries.map((day, i) => {
                const heightPct =
                  day.revenue > 0 ? Math.max(6, Math.round((day.revenue / weekMax) * 100)) : 4;
                return (
                  <div
                    key={day.key}
                    className={`dash-chart-col${day.key === todayKey ? " is-today" : ""}`}
                  >
                    <span className="dash-chart-value">
                      {day.revenue > 0 ? compactMoney(day.revenue) : "—"}
                    </span>
                    <div className="dash-chart-bar-wrap">
                      <span
                        className="dash-chart-bar"
                        style={{ "--h": `${heightPct}%`, "--i": i } as CSSProperties}
                        title={`${day.dateLabel}: ${formatMoney(day.revenue)}`}
                      />
                    </div>
                    <span className="dash-chart-label">{day.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="dash-chart-foot">
              <span>Profit over the last 7 days</span>
              <strong>{formatMoney(weekProfit)}</strong>
            </div>
          </article>

          <article className="dash-panel dash-reveal" style={{ "--i": 1 } as CSSProperties}>
            <div className="dash-section-head">
              <div className="dash-section-head-copy">
                <p className="dash-kicker">Watchlist</p>
                <h2 className="dash-section-title">Needs restocking</h2>
              </div>
              <Link href="/dashboard/inventory" className="dash-link">
                Inventory <ArrowRight aria-hidden="true" />
              </Link>
            </div>

            {lowStockList.length === 0 ? (
              <div className="dash-empty">
                <Box size={24} aria-hidden="true" />
                <p>Everything is stocked. New low-stock alerts will show up here.</p>
              </div>
            ) : (
              <div className="dash-watch-list">
                {lowStockList.map((product, i) => {
                  const ratio =
                    product.lowStock > 0
                      ? Math.min(100, Math.max(8, (product.quantity / product.lowStock) * 100))
                      : 8;
                  return (
                    <div
                      key={product.id}
                      className="dash-watch-item dash-reveal"
                      style={{ "--i": i } as CSSProperties}
                    >
                      <div className="dash-watch-top">
                        <span className="dash-watch-name">{product.name}</span>
                        <span className="dash-watch-qty">
                          {product.quantity} / {product.lowStock}
                        </span>
                      </div>
                      <div className="dash-watch-track" aria-hidden="true">
                        <span
                          className="dash-watch-fill"
                          style={{ "--w": `${ratio}%`, "--i": i } as CSSProperties}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </section>

        {/* Quick sale */}
        <section className="dash-section dash-reveal" aria-labelledby="quick-sale-heading">
          <div className="dash-section-head">
            <div className="dash-section-head-copy">
              <p className="dash-kicker">Quick sale</p>
              <h2 id="quick-sale-heading" className="dash-section-title">
                Start a sale
              </h2>
              <p className="dash-section-copy">
                Tap a product to add it straight to a new sale.
              </p>
            </div>
            <div className="dash-section-head" style={{ marginBottom: 0 }}>
              <div className="dash-search">
                <Search aria-hidden="true" />
                <label htmlFor="dash-product-search" className="sr-only">
                  Search products
                </label>
                <input
                  id="dash-product-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products…"
                  autoComplete="off"
                />
              </div>
              <Link href="/dashboard/pos" className="dash-link">
                Open full POS <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          </div>

          {saleProducts.length === 0 ? (
            <div className="dash-empty">
              <Box size={26} aria-hidden="true" />
              <p>
                Your inventory is empty.{" "}
                <Link href="/dashboard/inventory" className="dash-link">
                  Add a product
                </Link>{" "}
                to start selling.
              </p>
            </div>
          ) : visibleProducts.length === 0 ? (
            <div className="dash-empty">
              <Search size={24} aria-hidden="true" />
              <p>No products match “{query}”. Try another name or SKU.</p>
            </div>
          ) : (
            <div className="dash-products">
              {visibleProducts.map((product, i) => (
                <Link
                  key={product.id}
                  href={`/dashboard/pos?product=${encodeURIComponent(product.id)}`}
                  aria-label={`Create a sale with ${product.name}, ${formatMoney(product.sellingPrice)}`}
                  className="dash-product dash-reveal"
                  style={{ "--i": i } as CSSProperties}
                >
                  <div className="dash-product-media">
                    {product.thumbnailUrl || product.imageUrl ? (
                      <img
                        src={product.thumbnailUrl || product.imageUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <Box size={34} aria-hidden="true" />
                    )}
                    {!product.isService && product.quantity <= product.lowStock && (
                      <span className="dash-product-badge">
                        {product.quantity <= 0 ? "Out of stock" : "Low stock"}
                      </span>
                    )}
                  </div>
                  <div className="dash-product-info">
                    <p className="dash-product-name">{product.name}</p>
                    <p className="dash-product-price">
                      {formatMoney(product.sellingPrice)}
                    </p>
                    <p className="dash-product-stock">
                      {product.isService
                        ? "Service"
                        : `${product.quantity} in stock`}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Recent sales */}
        <section className="dash-section dash-reveal" aria-labelledby="recent-sales-heading">
          <div className="dash-section-head">
            <div className="dash-section-head-copy">
              <p className="dash-kicker">Activity</p>
              <h2 id="recent-sales-heading" className="dash-section-title">
                Recent sales
              </h2>
            </div>
            <Link href="/dashboard/sales" className="dash-link">
              Sales history <ArrowRight aria-hidden="true" />
            </Link>
          </div>

          {recentSales.length === 0 ? (
            <div className="dash-empty">
              <History size={26} aria-hidden="true" />
              <p>
                No sales yet — start your first sale at the{" "}
                <Link href="/dashboard/pos" className="dash-link">
                  POS
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="dash-sale-list">
              {recentSales.slice(0, 6).map((sale, i) => (
                <article
                  key={sale.id}
                  className="dash-sale-row dash-reveal"
                  style={{ "--i": i } as CSSProperties}
                >
                  <span className="dash-sale-icon">
                    <ShoppingCart aria-hidden="true" />
                  </span>
                  <div className="dash-sale-main">
                    <p className="dash-sale-title">
                      {sale.notes?.trim() || `Sale · ${sale.paymentMethod || "Cash"}`}
                    </p>
                    <p className="dash-sale-meta">
                      {timeLabel(sale.createdAt)}
                      {sale.cashier ? ` · ${sale.cashier}` : ""}
                    </p>
                  </div>
                  <span className="dash-sale-badge">{sale.paymentMethod || "Cash"}</span>
                  <p className="dash-sale-amount">{formatMoney(sale.total)}</p>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Quick actions */}
        <section className="dash-section dash-reveal" aria-label="Quick actions">
          <div className="dash-products">
            {[
              {
                label: "New Sale",
                hint: "Ring up a customer",
                href: "/dashboard/pos",
                icon: ShoppingCart,
              },
              {
                label: "Inventory",
                hint: "Stock & products",
                href: "/dashboard/inventory",
                icon: Package,
              },
              {
                label: "Sales History",
                hint: "Every transaction",
                href: "/dashboard/sales",
                icon: History,
              },
              {
                label: "Reports",
                hint: "Trends & exports",
                href: "/dashboard/reports",
                icon: BarChart3,
              },
            ].map((action, i) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.href}
                  href={action.href}
                  className="dash-panel dash-reveal"
                  style={
                    {
                      "--i": i,
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "16px",
                      transition: "transform 0.25s var(--ease), border-color 0.25s ease",
                    } as CSSProperties
                  }
                >
                  <span className="dash-sale-icon">
                    <Icon aria-hidden="true" />
                    </span>
                  <span style={{ minWidth: 0 }}>
                    <span
                      style={{
                        display: "block",
                        fontFamily: "var(--dp-typography-display), sans-serif",
                        fontSize: "var(--text-base)",
                        fontWeight: 600,
                        color: "var(--dp-color-ink)",
                      }}
                    >
                      {action.label}
                    </span>
                    <span
                      style={{
                        display: "block",
                        marginTop: "2px",
                        fontSize: "var(--text-sm)",
                        color: "var(--ink-soft)",
                      }}
                    >
                      {action.hint}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
