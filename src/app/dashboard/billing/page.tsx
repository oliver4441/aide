import type { Metadata } from "next";
import BillingPageInner from "./BillingPageInner";

export const metadata: Metadata = {
  title: "Billing — Aide",
  description: "Manage your Aide plan and pay with M-Pesa.",
};

export default function BillingPage() {
  return <BillingPageInner />;
}
