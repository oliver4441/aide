/**
 * Daraja (Safaricom M-Pesa) configuration.
 *
 * Platform subscription billing uses M-Pesa STK Push (Lipa Na M-Pesa Online).
 * These are secrets and are therefore read server-side only and never exported
 * to the browser. An unset `DARAJA_CONSUMER_KEY`/`DARAJA_CONSUMER_SECRET` pair
 * disables M-Pesa checkout entirely — callers get `configured: false` and should
 * surface a friendly "payments unavailable" state instead of defaulting to the
 * public sandbox credentials, which would silently send real customers to a
 * test shortcode.
 *
 * `DARAJA_ENV` selects the base URL. Production must be HTTPS and publicly
 * reachable or Safaricom will not deliver the confirmation callback.
 */

export type DarajaEnv = "sandbox" | "production";

export const DARAJA_BASE_URLS: Record<DarajaEnv, string> = {
  sandbox: "https://sandbox.safaricom.co.ke",
  production: "https://api.safaricom.co.ke",
};

/** Public API paths (kept out of the callback URL, see the note below). */
export const DARAJA_PATHS = {
  token: "/oauth/v1/generate?grant_type=client_credentials",
  stkPush: "/mpesa/stkpush/v1/processrequest",
  stkQuery: "/mpesa/stkpushquery/v1/query",
} as const;

export type DarajaConfig = {
  configured: boolean;
  env: DarajaEnv;
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  /** Absolute HTTPS URL Safaricom POSTs the STK result to. */
  callbackUrl: string;
};

function readEnv(): DarajaEnv {
  const raw = (process.env.DARAJA_ENV || "sandbox").trim().toLowerCase();
  return raw === "production" ? "production" : "sandbox";
}

/**
 * Resolve the callback URL. Safaricom bans words like `mpesa`, `safaricom`,
 * `query`, `sql`, `exe` in the callback path, so the route lives at
 * `/api/billing/confirmations`. If `DARAJA_CALLBACK_URL` is set it is used
 * verbatim; otherwise we derive it from `NEXTAUTH_URL` / `DARAJA_BASE_URL`.
 */
function resolveCallbackUrl(): string {
  const explicit = (process.env.DARAJA_CALLBACK_URL || "").trim().replace(/\/+$/, "");
  if (explicit) {
    return explicit.endsWith("/api/billing/confirmations")
      ? explicit
      : `${explicit}/api/billing/confirmations`;
  }
  const origin = (process.env.NEXTAUTH_URL || "").trim().replace(/\/+$/, "");
  if (origin) return `${origin}/api/billing/confirmations`;
  return "";
}

/** Snapshot of the environment for a single Daraja call. */
export function getDarajaConfig(): DarajaConfig {
  const env = readEnv();
  const consumerKey = (process.env.DARAJA_CONSUMER_KEY || "").trim();
  const consumerSecret = (process.env.DARAJA_CONSUMER_SECRET || "").trim();
  const shortcode = (process.env.DARAJA_SHORTCODE || "").trim();
  const passkey = (process.env.DARAJA_PASSKEY || "").trim();
  const callbackUrl = resolveCallbackUrl();

  return {
    configured: Boolean(consumerKey && consumerSecret && shortcode && passkey && callbackUrl),
    env,
    baseUrl: DARAJA_BASE_URLS[env],
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    callbackUrl,
  };
}

/** Thrown when a caller tries to use M-Pesa checkout without configuration. */
export class DarajaNotConfiguredError extends Error {
  constructor() {
    super("M-Pesa checkout is not configured on this instance.");
    this.name = "DarajaNotConfiguredError";
  }
}
