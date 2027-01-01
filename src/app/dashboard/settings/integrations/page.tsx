import type { Metadata } from "next";
import IntegrationsPageInner from "./IntegrationsPageInner";

export const metadata: Metadata = {
  title: "Integrations & API — Aide",
  description:
    "Connect Aide to CRMs, e-commerce and your own systems with scoped API keys and signed webhooks.",
};

export default function IntegrationsPage() {
  return <IntegrationsPageInner />;
}
