"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import AdminSearch from "./AdminSearch";
import { PERMISSIONS, roleLabel } from "@/lib/platformAdmin.mjs";

type AdminIdentity = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type MeResponse = {
  admin: AdminIdentity;
  permissions: string[];
};

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: string;
  permission: string;
  exact?: boolean;
}> = [
  {
    href: "/dashboard/admin",
    label: "Overview",
    icon: "◧",
    permission: PERMISSIONS.VIEW_OVERVIEW,
    exact: true,
  },
  {
    href: "/dashboard/admin/organizations",
    label: "Organizations",
    icon: "▤",
    permission: PERMISSIONS.VIEW_ORGANIZATIONS,
  },
  {
    href: "/dashboard/admin/subscriptions",
    label: "Subscriptions",
    icon: "↻",
    permission: PERMISSIONS.VIEW_SUBSCRIPTIONS,
  },
  {
    href: "/dashboard/admin/plans",
    label: "Plans",
    icon: "◆",
    permission: PERMISSIONS.VIEW_PLANS,
  },
  {
    href: "/dashboard/admin/billing",
    label: "Billing",
    icon: "₭",
    permission: PERMISSIONS.VIEW_BILLING,
    exact: true,
  },
  {
    href: "/dashboard/admin/billing/events",
    label: "Webhook events",
    icon: "⚡",
    permission: PERMISSIONS.VIEW_EVENTS,
  },
  {
    href: "/dashboard/admin/reviews",
    label: "Reviews",
    icon: "★",
    permission: PERMISSIONS.VIEW_REVIEWS,
  },
  {
    href: "/dashboard/admin/status",
    label: "Status",
    icon: "◉",
    permission: PERMISSIONS.MANAGE_STATUS,
    exact: true,
  },
];

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function titleCase(segment: string) {
  return segment
    .replace(/-/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * Chrome for the AIDE-ADMIN platform console.
 *
 * - Collapsible left rail: 76px icon-only by default, 208px with labels from
 *   600px up (or when the operator expands it). It survives navigation because
 *   the state lives here, not in the page.
 * - Breadcrumb derived from the pathname.
 * - Role badge and sign-out.
 * - Global search slide-over (AdminSearch), which only returns platform data.
 * - Skip link, landmarks and visible focus for keyboard/screen-reader use.
 *
 * Permissions are read from `/api/admin/me` for display only — every write is
 * re-authorized server side.
 */
export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Desktop/tablet start expanded; phones stay icon-only until asked.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia("(min-width: 600px)");
    setExpanded(query.matches);
    const onChange = (event: MediaQueryListEvent) => setExpanded(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/admin/me", { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(body.error || "This account cannot open the admin console.");
        }
        if (!cancelled) setMe(body as MeResponse);
      } catch (error) {
        if (!cancelled) setMeError((error as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keyboard shortcut: "/" or Cmd/Ctrl+K opens platform search.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (typing) return;
      if (event.key === "/" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const permissions = me?.permissions ?? [];
  const can = useCallback(
    (permission: string) => permissions.includes(permission),
    [permissions]
  );

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => (me ? can(item.permission) : true)),
    [me, can]
  );

  const segments = pathname.split("/").filter(Boolean).slice(2);
  const breadcrumb = segments.length === 0 ? "Overview" : segments.map(titleCase).join(" / ");

  const railWidth = expanded ? "w-[208px]" : "w-[76px]";

  if (meError) {
    return (
      <div className="min-h-screen bg-ground p-6">
        <div className="mx-auto max-w-lg border border-danger/50 bg-surface p-6" role="alert">
          <h1 className="font-display text-lg font-black text-ink">Admin console unavailable</h1>
          <p className="mt-2 font-reading text-sm text-secondary">{meError}</p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="border border-ink bg-ink px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ground focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Sign out
            </button>
            <Link
              href="/dashboard"
              className="border border-rule px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Business dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ground">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[90] focus:border focus:border-ink focus:bg-surface focus:px-3 focus:py-2 focus:font-display focus:text-xs focus:font-black focus:uppercase"
      >
        Skip to main content
      </a>

      <nav
        aria-label="Admin console"
        className={`fixed inset-y-0 left-0 z-40 flex ${railWidth} flex-col border-r border-rule bg-surface transition-[width] duration-200 ease-out`}
      >
        <div className="flex h-14 items-center gap-2 border-b border-rule px-3">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-ink font-display text-sm font-black text-ink"
          >
            A
          </span>
          {expanded && (
            <span className="min-w-0 truncate font-display text-[11px] font-black uppercase tracking-wider text-secondary">
              Aide Admin
            </span>
          )}
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto p-2">
          {visibleNav.map((item) => {
            const active = isActive(pathname, item.href, item.exact);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  title={item.label}
                  className={`flex items-center gap-3 px-2 py-2 font-display text-[11px] font-black uppercase tracking-wider focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                    active
                      ? "border border-ink bg-ink/5 text-ink"
                      : "border border-transparent text-secondary hover:border-rule hover:text-ink"
                  }`}
                >
                  <span aria-hidden="true" className="w-5 shrink-0 text-center text-sm">
                    {item.icon}
                  </span>
                  {expanded && <span className="truncate">{item.label}</span>}
                  {!expanded && <span className="sr-only">{item.label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-rule p-2">
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            aria-expanded={expanded}
            className="w-full border border-rule px-2 py-1.5 font-display text-[11px] font-black uppercase tracking-wider text-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true">{expanded ? "«" : "»"}</span>
            {expanded && <span className="ml-2">Collapse</span>}
            <span className="sr-only">Toggle navigation width</span>
          </button>
        </div>
      </nav>

      <div className={`${railWidth} min-h-screen`}>
        <header className="sticky top-0 z-30 border-b border-rule bg-ground/90 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-[11px] font-black uppercase tracking-wider text-secondary">
                Platform console
              </p>
              <p className="truncate font-reading text-sm text-ink">{breadcrumb}</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="border border-rule px-2.5 py-1.5 font-display text-[11px] font-black uppercase tracking-wider text-secondary hover:border-ink hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                Search <span className="text-muted">/</span>
              </button>

              {me && (
                <span className="border border-accent/50 px-2 py-0.5 font-display text-[10px] font-black uppercase tracking-wider text-accent">
                  {roleLabel(me.admin.role)}
                </span>
              )}

              <button
                type="button"
                onClick={() => signOut({ callbackUrl: "/login" })}
                className="border border-rule px-2.5 py-1.5 font-display text-[11px] font-black uppercase tracking-wider text-secondary hover:border-danger hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                Sign out
              </button>
            </div>
          </div>
        </header>

        <main id="admin-main" className="mx-auto max-w-[1400px] px-4 py-6">
          {children}
        </main>
      </div>

      <AdminSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        organizationsAllowed={can(PERMISSIONS.VIEW_ORGANIZATIONS)}
        billingAllowed={can(PERMISSIONS.VIEW_BILLING)}
        eventsAllowed={can(PERMISSIONS.VIEW_EVENTS)}
      />
    </div>
  );
}
