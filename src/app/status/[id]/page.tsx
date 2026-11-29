import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import IncidentDetailClient from "@/components/status/IncidentDetailClient";

export const dynamicParams = true;

export const metadata: Metadata = {
  title: "Incident — Aide",
  description: "Aide platform incident detail and update history.",
  alternates: { canonical: `${SITE_URL}/status/` },
};

export default function IncidentPage() {
  return <IncidentDetailClient />;
}
