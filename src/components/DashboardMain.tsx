"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AdBanner from "@/components/ads/AdBanner";
import NotificationBell from "@/components/notifications/NotificationBell";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import { cn } from "@/lib/utils";
import "@/app/dashboard/dashboard.css";

const CRUMBS: Array<[string, string]> = [
  ["/dashboard/pos", "Point of Sale"],
  ["/dashboard/sales", "Sales History"],
  ["/dashboard/inventory", "Inventory"],
  ["/dashboard/reports", "Reports"],
  ["/dashboard/settings", "Settings"],
  ["/dashboard/shifts", "Shifts"],
  ["/dashboard/refunds", "Refunds"],
  ["/dashboard/customers", "Customers"],
  ["/dashboard/invoices", "Invoices"],
  ["/dashboard/suppliers", "Suppliers"],
  ["/dashboard/financials", "Financials"],
  ["/dashboard/import", "Data Import"],
  ["/dashboard/calculator", "Calculator"],
  ["/dashboard/notifications", "Notifications"],
  ["/dashboard/admin", "Admin"],
];

function crumbFor(pathname: string): string {
  if (pathname === "/dashboard") return "Dashboard";
  const match = CRUMBS.find(([prefix]) => pathname.startsWith(prefix));
  return match?.[1] ?? "Dashboard";
}

/**
 * Owns the dashboard content column so the sidebar collapse state actually
 * moves the content, and lets the dashboard home render a full-bleed hero
 * instead of being boxed into the shared page padding.
 */
export default function DashboardMain({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { collapsed } = useSidebarCollapsed();
  const isDashboardHome = pathname === "/dashboard";

  return (
    <div
      className={cn(
        "min-h-screen pb-24 md:pb-6 transition-[margin-left] duration-300 ease-out",
        collapsed ? "md:ml-[72px]" : "md:ml-[260px]"
      )}
    >
      <header className="sticky top-0 z-40 border-b border-rule bg-ground/85 backdrop-blur-xl">
        <div className="px-4 md:px-10 py-3 max-w-[1440px] mx-auto flex items-center justify-between gap-4">
          <nav
            className="text-sm text-secondary flex items-center gap-2 flex-wrap"
            aria-label="Breadcrumb"
          >
            <Link href="/" className="hover:text-ink">
              Home
            </Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-ink font-medium">
              {crumbFor(pathname)}
            </span>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <NotificationBell />
          </div>
        </div>
      </header>

      {isDashboardHome ? (
        <>{children}</>
      ) : (
        <>
          <AdBanner />
          <div className="p-4 md:px-10 md:py-8 max-w-[1400px] mx-auto">{children}</div>
        </>
      )}
    </div>
  );
}
