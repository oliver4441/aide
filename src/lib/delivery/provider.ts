/**
 * AIDE-AR-01: Invoice delivery provider boundary.
 *
 * A provider adapter turns a rendered message into an outbound send over a
 * specific transport (email, SMS). This module defines the boundary and a
 * default no-op provider so the delivery flow is wired and testable end to end
 * without a live email/SMS provider or credentials.
 *
 * Safety rules enforced at this boundary:
 *   - A send is only reported as `accepted` when the provider actually
 *     accepted it. The delivery core never records SENT/DELIVERED from an
 *     optimistic client state or a browser redirect.
 *   - Provider credentials are read server-side only and never exported to the
 *     browser. An unset provider configuration disables sending and surfaces a
 *     friendly "delivery unavailable" state — it never silently no-ops as if
 *     the invoice had been delivered.
 *   - Card and payment data is out of scope here (see #55 / Daraja). Delivery
 *     only transmits the rendered invoice message.
 *
 * To enable a real transport, implement `DeliveryProvider` and register it in
 * `getDeliveryProvider` behind an env flag. Do not commit credentials.
 */
import type { RenderedMessage } from "./types";

export type SendResult =
  | {
      accepted: true;
      /** Provider-assigned message id for traceability (Message-ID / SMS id). */
      providerMessageId: string;
      /** Optional provider event name, e.g. "accepted" / "queued". */
      providerEvent?: string;
    }
  | {
      accepted: false;
      /** Machine-readable reason code for the failure. */
      reason: "not_configured" | "invalid_recipient" | "provider_error" | "suppressed";
      error: string;
    };

export interface DeliveryProvider {
  /** Channel this provider handles. */
  readonly channel: "EMAIL" | "SMS";
  /** Whether the provider is usable right now (env-driven). */
  isConfigured(): boolean;
  /** Attempt to send. Resolves with whether the provider accepted it. */
  send(message: RenderedMessage): Promise<SendResult>;
}

/**
 * Default no-op provider. It is intentionally NOT configured unless an env
 * flag is set, so a send through it always reports `not_configured`. This
 * keeps the delivery log honest: nothing is ever recorded as delivered just
 * because the dev environment has no transport wired up.
 */
export class NoopDeliveryProvider implements DeliveryProvider {
  readonly channel: "EMAIL" | "SMS";
  private configured: boolean;

  constructor(channel: "EMAIL" | "SMS", configured: boolean) {
    this.channel = channel;
    this.configured = configured;
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async send(message: RenderedMessage): Promise<SendResult> {
    if (!this.configured) {
      return {
        accepted: false,
        reason: "not_configured",
        error: `No ${this.channel} delivery provider is configured.`,
      };
    }
    // Inert even when "configured": no transport is wired. A real provider
    // implementation replaces this branch.
    return {
      accepted: false,
      reason: "provider_error",
      error: `${this.channel} delivery provider is not implemented.`,
    };
  }
}

/**
 * Resolve the delivery provider for a channel. Today every channel resolves
 * to a not-configured no-op. The hook is where a real adapter (email via
 * Resend/SMTP, SMS via a gateway) gets registered once configured.
 */
export function getDeliveryProvider(channel: "EMAIL" | "SMS"): DeliveryProvider {
  const configured = isDeliveryConfigured(channel);
  return new NoopDeliveryProvider(channel, configured);
}

function isDeliveryConfigured(channel: "EMAIL" | "SMS"): boolean {
  // No transport is wired in v1. Set EMAIL_DELIVERY_PROVIDER / SMS_DELIVERY_PROVIDER
  // to enable a real adapter; until then sending reports "not configured".
  const flag =
    channel === "EMAIL"
      ? process.env.EMAIL_DELIVERY_PROVIDER
      : process.env.SMS_DELIVERY_PROVIDER;
  return Boolean(flag && flag.trim());
}
