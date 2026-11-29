import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import StatusPageClient from "@/components/status/StatusPageClient";

export const metadata: Metadata = {
  title: "System Status — Aide",
  description:
    "Live availability of Aide services: web app, authentication, database, background jobs, file storage, notifications, integrations and synchronization.",
  alternates: { canonical: `${SITE_URL}/status` },
  openGraph: {
    title: "Aide — System Status",
    description: "Live availability of Aide services.",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Aide status" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Aide — System Status",
    description: "Live availability of Aide services.",
    images: ["/og.jpg"],
  },
};

export default function StatusPage() {
  return <StatusPageClient />;
}
