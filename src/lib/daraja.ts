/**
 * Daraja network client (M-Pesa STK Push / Lipa Na M-Pesa Online).
 *
 * Thin, server-only wrapper around Safaricom's REST API. Pure request/response
 * shaping lives in `darajaCore.mjs`; this module owns OAuth-token caching,
 * HTTP, and timeouts. `ResponseCode "0"` on a push only means the request was
 * accepted — the payment itself is confirmed by the callback or a query, so
 * callers must never credit an invoice from `initiateStkPush` alone.
 *
 * The OAuth token is cached in module scope for ~55 minutes; each token request
 * invalidates the previous one, so we deliberately do NOT fetch a fresh token
 * per call. A single in-flight refresh is shared (memoized promise) so a burst
 * of concurrent checkouts does not stampede the token endpoint.
 */
import { getDarajaConfig, DARAJA_PATHS, DarajaNotConfiguredError } from "./darajaEnv";
import {
  buildStkPushPayload,
  buildStkQueryPayload,
  extractCheckout,
  parseStkResult,
} from "./darajaCore.mjs";

export type StkPushInput = {
  phoneNumber: string;
  amount: number;
  accountReference: string;
  transactionDesc?: string;
  transactionType?: string;
};

export type StkPushResult = {
  accepted: boolean;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  responseCode: string | null;
  responseDescription: string | null;
  customerMessage: string | null;
};

const TOKEN_EARLY_REFRESH_MS = 60_000; // refresh 60s before real expiry
let cachedToken: { value: string; expiresAt: number } | null = null;
let inflightToken: Promise<string> | null = null;

export class DarajaApiError extends Error {
  status: number;
  code: string | null;
  requestId: string | null;
  constructor(message: string, { status = 0, code = null, requestId = null }: { status?: number; code?: string | null; requestId?: string | null } = {}) {
    super(message);
    this.name = "DarajaApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

function authHeader(key: string, secret: string) {
  return `Basic ${Buffer.from(`${key}:${secret}`, "utf8").toString("base64")}`;
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Return a valid bearer token, refreshing only when needed. Concurrent callers
 * share one in-flight refresh; each new token replaces the last.
 */
export async function getAccessToken(): Promise<string> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) throw new DarajaNotConfiguredError();

  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now) return cachedToken.value;
  if (inflightToken) return inflightToken;

  inflightToken = (async () => {
    try {
      const res = await fetchWithTimeout(
        `${cfg.baseUrl}${DARAJA_PATHS.token}`,
        { method: "GET", headers: { Authorization: authHeader(cfg.consumerKey, cfg.consumerSecret) } },
        15_000
      );
      if (!res.ok) {
        throw new DarajaApiError(`M-Pesa authentication failed (HTTP ${res.status}).`, {
          status: res.status,
        });
      }
      const data = await res.json();
      const token = data.access_token || data.AccessToken || data.accessToken;
      const expiresIn = Number(data.expires_in || data.ExpiresIn || 3599);
      if (!token) throw new DarajaApiError("M-Pesa did not return an access token.", {});
      cachedToken = { value: token, expiresAt: now + expiresIn * 1000 - TOKEN_EARLY_REFRESH_MS };
      return token;
    } catch (err) {
      cachedToken = null;
      if (err instanceof DarajaApiError) throw err;
      throw new DarajaApiError("Could not reach M-Pesa. Please try again.", {});
    } finally {
      inflightToken = null;
    }
  })();

  return inflightToken;
}

/** Force the next call to fetch a fresh token (e.g. after a 401). */
export function invalidateAccessToken() {
  cachedToken = null;
}

async function postDaraja(path: string, body: Record<string, unknown>): Promise<Record<string, any>> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) throw new DarajaNotConfiguredError();

  const send = async () => {
    const token = await getAccessToken();
    return fetchWithTimeout(
      `${cfg.baseUrl}${path}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      20_000
    );
  };

  let res = await send();
  // A cached-but-rejected token (env swapped, early invalidation): refresh once.
  if (res.status === 401) {
    invalidateAccessToken();
    res = await send();
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new DarajaApiError(`Unexpected M-Pesa response (HTTP ${res.status}).`, { status: res.status });
  }
  if (!res.ok) {
    throw new DarajaApiError(data?.errorMessage || `M-Pesa request failed (HTTP ${res.status}).`, {
      status: res.status,
      code: data?.errorCode ?? data?.ResponseCode ?? null,
    });
  }
  return data;
}

/**
 * Trigger an STK Push prompt on the customer's phone.
 * @returns {{accepted: boolean, checkoutRequestId, merchantRequestId, responseCode, responseDescription, customerMessage}}
 */
export async function initiateStkPush(input: StkPushInput): Promise<StkPushResult> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) throw new DarajaNotConfiguredError();

  const payload = buildStkPushPayload({
    shortcode: cfg.shortcode,
    passkey: cfg.passkey,
    callbackUrl: cfg.callbackUrl,
    ...input,
  });
  const data = await postDaraja(DARAJA_PATHS.stkPush, payload);
  return { accepted: String(data?.ResponseCode ?? "") === "0", ...extractCheckout(data) };
}

/**
 * Query the final status of a pushed prompt. Use this when no callback has
 * landed; a timeout is *unknown*, not failed, until the query answers.
 * @returns {{checkoutRequestId, resultCode, resultDesc, receiptNumber, amount, phone, transactionDate}}
 */
export async function queryStkPush(checkoutRequestId: string): Promise<Record<string, any>> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) throw new DarajaNotConfiguredError();

  const payload = buildStkQueryPayload({
    shortcode: cfg.shortcode,
    passkey: cfg.passkey,
    checkoutRequestId,
  });
  const data = await postDaraja(DARAJA_PATHS.stkQuery, payload);
  return parseStkResult(data);
}

/** Whether M-Pesa checkout is usable right now (env-driven). */
export function isMpesaEnabled() {
  return getDarajaConfig().configured;
}
