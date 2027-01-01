import type { Metadata } from "next";
import FinancialsPageInner from "./FinancialsPageInner";

export const metadata: Metadata = {
  title: "Financials — Aide",
  description:
    "Profit & Loss, Balance Sheet, Cash Flow, Trial Balance, VAT summary, and bank statement reconciliation.",
};

export default function FinancialsPage() {
  return <FinancialsPageInner />;
}
