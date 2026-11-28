import type { ReactNode } from "react";

import AdminShell from "@/components/admin/AdminShell";

export const metadata = {
  title: "Admin Console — Aide",
};

/**
 * Layout for the platform admin console (AIDE-ADMIN-02).
 *
 * The console keeps its own chrome: the business Sidebar is replaced by
 * AdminShell, and pages render inside it. Authorization is still enforced on
 * every API route; the shell only shapes what the operator sees.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
