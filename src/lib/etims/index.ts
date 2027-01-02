/**
 * eTIMS (KRA electronic tax invoice) SKELETON.
 *
 * NOT COMPLIANT. No KRA API calls are made. No invoice is submitted.
 * Every function here returns "not_implemented" or "not_configured".
 * Do not describe Aide as eTIMS-compliant until KRA onboarding, sandbox
 * testing, and certification are completed and verified.
 * See docs/architecture/etims-skeleton.md.
 */

export type EtimsStatus =
  | { state: "not_configured"; reason: string }
  | { state: "not_implemented"; reason: string };

export type EtimsConfig = {
  /** Set only after KRA onboarding. Never hardcode credentials. */
  environment?: "sandbox" | "production";
  branchCode?: string;
};

export type EtimsInvoiceRef = {
  businessId: string;
  invoiceId: string;
  /** Kenyan PIN of the seller. Validated format is not verified here. */
  sellerPin?: string | null;
};

export function getEtimsConfig(): EtimsConfig | null {
  // Intentionally returns null until a per-tenant configuration store exists.
  return null;
}

export function submitInvoice(ref: EtimsInvoiceRef): EtimsStatus {
  void ref;
  return {
    state: getEtimsConfig() ? "not_implemented" : "not_configured",
    reason: "eTIMS submission is not implemented; KRA integration and certification are pending.",
  };
}
