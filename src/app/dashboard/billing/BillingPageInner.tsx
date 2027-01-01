"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageHeader from "@/components/dashboard/PageHeader";
import UiButton from "@/components/ui/UiButton";
import UiLoader from "@/components/ui/UiLoader";
import Link from "next/link";

type Interval = "MONTHLY" | "YEARLY";

type Plan = {
  key: string;
  name: string;
  description?: string | null;
  price: number;
  currency: string;
  interval: Interval;
  trialDays: number;
  free: boolean;
  entitlements?: Record<string, unknown> | null;
  limits?: Record<string, unknown> | null;
};

type Checkout = {
  id: string;
  checkoutRequestId: string;
  status: "PENDING" | "PAID" | "FAILED" | "CANCELED" | "EXPIRED";
  purpose: string;
  amount: number;
  currency: string;
  phone: string;
  receiptNumber: string | null;
  failureReason: string | null;
  requestedAt: string | null;
  expiresAt: string | null;
  confirmedAt: string | null;
};

type Subscription = {
  id: string;
  status: string;
  provider: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialEnd: string | null;
  amount: number;
  currency: string;
  interval: Interval;
  plan: { key: string; name: string; description: string | null };
  planVersion: { version: number; displayName: string; price: number; currency: string; interval: Interval; trialDays: number };
  invoices: { id: string; number: string; status: string; amount: number; currency: string; issuedAt: string | null; paidAt: string | null }[];
  checkouts: Checkout[];
  pending: Checkout | null;
};

type Snapshot = { enabled: boolean; subscription: Subscription | null };

type PaymentStatus = Checkout & { message?: string; settled?: boolean };

const POLL_MS = 4000;
const STATUS_POLL_MS = 3000;

function formatMoney(amount: number, currency = "KES") {
  try {
    return new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeZone: "Africa/Nairobi" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function periodLabel(interval: Interval) {
  return interval === "YEARLY" ? "per year" : "per month";
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "text-emerald-400",
  TRIALING: "text-accent",
  PAST_DUE: "text-amber-400",
  GRACE_PERIOD: "text-amber-400",
  CANCELED: "text-muted",
  EXPIRED: "text-muted",
  PAID: "text-emerald-400",
  PENDING: "text-accent",
  FAILED: "text-red-400",
  CANCELED_PAY: "text-muted",
};

function humanize(status: string) {
  return status
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Human labels for plan entitlements shown on plan cards (mirrors
// ENTITLEMENT_LABELS in platformPlans.mjs; kept local so this client
// component does not grow a server-import dependency).
const ENTITLEMENT_LABELS_BILLING: Record<string, string> = {
  api_access: "API access & webhooks (integrations)",
  bank_reconciliation: "Bank statement import & reconciliation",
  tax_reports: "Tax (VAT) & compliance reports",
  payroll_time_tracking: "Payroll time tracking & register",
};

// The four QuickBooks-comparable capability groups, presented honestly:
// each names what Aide actually does today and which plan entitlement
// unlocks it. Availability text is derived live from the plans payload.
const CAPABILITIES: {
  key: string;
  title: string;
  entitlement: string;
  href: string;
  cta: string;
  blurb: string;
}[] = [
  {
    key: "bank",
    title: "Bank feeds & reconciliation",
    entitlement: "bank_reconciliation",
    href: "/dashboard/financials",
    cta: "Open bank reconciliation",
    blurb:
      "Import your bank or M-Pesa statement CSV, spot duplicates, verify the running balance and auto-categorise salary, KRA, utilities and charges. Credits then match to your recorded sales by exact amount. Kenyan banks don't offer live feeds to small-business tools, so CSV import is the supported path — nothing posts to your ledger automatically.",
  },
  {
    key: "tax",
    title: "Tax & compliance reporting",
    entitlement: "tax_reports",
    href: "/dashboard/financials",
    cta: "Open VAT & tax",
    blurb:
      "A period VAT summary (output VAT, input VAT and the net amount payable to KRA) from your general ledger, alongside audit-ready Profit & Loss, Balance Sheet, Cash Flow and Trial Balance statements you can export.",
  },
  {
    key: "integrations",
    title: "Third-party integrations",
    entitlement: "api_access",
    href: "/dashboard/settings/integrations",
    cta: "Manage API keys & webhooks",
    blurb:
      "Scoped API keys and signed webhooks connect Aide to your CRM, e-commerce store or your own systems — sales, payments, stock and imports flow automatically instead of being typed twice. Aide has no native app marketplace; partners build on these keys.",
  },
  {
    key: "payroll",
    title: "Payroll time tracking & permissions",
    entitlement: "payroll_time_tracking",
    href: "/dashboard/shifts",
    cta: "See the payroll register",
    blurb:
      "Every cashier shift becomes hours, sales handled, refunds and tips in a payroll-ready register you can export to your accountant. Salary rates, PAYE/NSSF/SHA and payslips stay in your payroll process. Team role templates scope what each person can see and do.",
  },
];

export default function BillingPageInner() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [action, setAction] = useState<{ type: "checkout" | "renew"; checkoutId: string } | null>(null);
  const [payment, setPayment] = useState<PaymentStatus | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [snap, pl] = await Promise.all([
      fetch("/api/billing/subscription", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/billing/plans", { cache: "no-store" }).then((r) => r.json()),
    ]);
    if (!snap || snap.error) throw new Error(snap?.error || "Could not load billing.");
    setSnapshot(snap as Snapshot);
    setPlans((pl?.plans || []) as Plan[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load().catch((err) => {
      setError(err.message);
      setLoading(false);
    });
  }, [load]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  // Poll the server-authoritative status while an M-Pesa prompt is open.
  const startPolling = useCallback(
    (checkoutRequestId: string) => {
      stopPolling();
      const tick = async () => {
        try {
          const res = await fetch(`/api/billing/payments/${encodeURIComponent(checkoutRequestId)}`, {
            cache: "no-store",
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || "Status check failed.");
          setPayment(data as PaymentStatus);
          if (data.settled) {
            stopPolling();
            await load();
          }
        } catch (err) {
          stopPolling();
          setError(err instanceof Error ? err.message : "Status check failed.");
        }
      };
      tick();
      pollRef.current = setInterval(tick, STATUS_POLL_MS);
    },
    [load, stopPolling]
  );

  // Resume polling if we reload with a still-open checkout.
  useEffect(() => {
    const pending = snapshot?.subscription?.pending;
    if (pending && pending.status === "PENDING") {
      setAction((a) => a || { type: "checkout", checkoutId: pending.checkoutRequestId });
      setPayment((p) => p || ({ ...pending, message: "Waiting for M-Pesa confirmation…", settled: false } as PaymentStatus));
      startPolling(pending.checkoutRequestId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.subscription?.pending?.checkoutRequestId]);

  const pay = useCallback(
    async (planKey: string) => {
      setError(null);
      setBusyKey(planKey);
      try {
        const res = await fetch("/api/billing/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planKey, phone }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Could not start the payment.");
        if (data.free) {
          await load();
          return;
        }
        if (data.checkoutRequestId) {
          setAction({ type: "checkout", checkoutId: data.checkoutRequestId });
          setPayment({
            checkoutRequestId: data.checkoutRequestId,
            status: "PENDING",
            amount: data.amount,
            message: "Check your phone and enter your M-Pesa PIN.",
          } as PaymentStatus);
          startPolling(data.checkoutRequestId);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Payment failed.");
      } finally {
        setBusyKey(null);
      }
    },
    [phone, load, startPolling]
  );

  const renew = useCallback(async () => {
    setError(null);
    setBusyKey("__renew__");
    try {
      const res = await fetch("/api/billing/renew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not start the renewal.");
      if (data.status === "ACTIVE" && !data.renewed) {
        await load();
        return;
      }
      if (data.checkoutRequestId) {
        setAction({ type: "renew", checkoutId: data.checkoutRequestId });
        setPayment({
          checkoutRequestId: data.checkoutRequestId,
          status: "PENDING",
          amount: data.amount,
          message: "Check your phone and enter your M-Pesa PIN to renew.",
        } as PaymentStatus);
        startPolling(data.checkoutRequestId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Renewal failed.");
    } finally {
      setBusyKey(null);
    }
  }, [phone, load, startPolling]);

  const cancel = useCallback(async () => {
    setError(null);
    setBusyKey("__cancel__");
    try {
      const res = await fetch("/api/billing/cancel", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not update your subscription.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your subscription.");
    } finally {
      setBusyKey(null);
    }
  }, [load]);

  const dismissPrompt = useCallback(() => {
    stopPolling();
    setAction(null);
    setPayment(null);
  }, [stopPolling]);

  const subscription = snapshot?.subscription ?? null;

  const currentPlan = useMemo(() => {
    if (!subscription) return null;
    return plans.find((p) => p.key === subscription.plan.key) || null;
  }, [subscription, plans]);

  if (loading) {
    return (
      <div className="dash-page">
        <UiLoader label="Loading your billing…" />
      </div>
    );
  }

  return (
    <div className="dash-page space-y-8 font-reading">
      <PageHeader
        kicker="Account"
        title="Billing & plan"
        description="Pay for Aide with M-Pesa. Choose a plan, enter your number, then approve the prompt on your phone."
      />

      {error && (
        <div className="border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      {snapshot && !snapshot.enabled && (
        <div className="border border-rule bg-surface px-4 py-3 text-sm text-secondary">
          M-Pesa checkout is not configured on this instance yet. Plans below show what will be available once
          payments are enabled.
        </div>
      )}

      {/* Current subscription */}
      {subscription ? (
        <section className="dash-page-panel">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="dash-page-kicker">Current plan</p>
              <h2 className="font-display text-2xl font-black text-ink">{subscription.plan.name}</h2>
              <p className="mt-1 text-sm text-secondary">
                {subscription.plan.description || "Your active Aide subscription."}
              </p>
            </div>
            <div className="text-right">
              <span className={`font-display text-sm font-bold uppercase tracking-wide ${STATUS_STYLE[subscription.status] || "text-ink"}`}>
                {humanize(subscription.status)}
              </span>
              <p className="mt-1 text-2xl font-display font-black tabular-nums text-ink">
                {formatMoney(subscription.amount, subscription.currency)}
              </p>
              <p className="text-xs text-muted">{periodLabel(subscription.interval)}</p>
            </div>
          </div>

          <dl className="mt-6 grid gap-x-8 gap-y-3 border-t border-rule pt-4 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Renews</dt>
              <dd className="text-ink">{subscription.status === "CANCELED" ? "—" : formatDate(subscription.currentPeriodEnd)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Payment</dt>
              <dd className="text-ink">{subscription.provider === "mpesa" ? "M-Pesa" : humanize(subscription.provider)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Status</dt>
              <dd className={STATUS_STYLE[subscription.status] || "text-ink"}>
                {subscription.status === "TRIALING" && subscription.trialEnd
                  ? `Trial until ${formatDate(subscription.trialEnd)}`
                  : humanize(subscription.status)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Auto-renew</dt>
              <dd className="text-ink">{subscription.cancelAtPeriodEnd ? "Off — ends at period close" : "On"}</dd>
            </div>
          </dl>

          {subscription.invoices.length > 0 && (
            <div className="mt-6 border-t border-rule pt-4">
              <h3 className="font-display text-sm font-bold text-ink">Recent invoices</h3>
              <ul className="mt-3 divide-y divide-rule text-sm">
                {subscription.invoices.map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between gap-4 py-2">
                    <span className="text-muted tabular-nums">{inv.number}</span>
                    <span className="text-secondary">{formatDate(inv.issuedAt)}</span>
                    <span className={`font-display tabular-nums ${STATUS_STYLE[inv.status] || "text-ink"}`}>
                      {formatMoney(inv.amount, inv.currency)} · {humanize(inv.status)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3 border-t border-rule pt-4">
            {needsRenewal(subscription) && (
              <UiButton variant="primary" onClick={renew} loading={busyKey === "__renew__"} disabled={!snapshot?.enabled}>
                Renew with M-Pesa
              </UiButton>
            )}
            {!subscription.cancelAtPeriodEnd && subscription.status !== "CANCELED" && subscription.amount > 0 && (
              <UiButton variant="outline" onClick={cancel} loading={busyKey === "__cancel__"}>
                Cancel at period end
              </UiButton>
            )}
          </div>
        </section>
      ) : (
        <section className="dash-page-panel">
          <p className="text-sm text-secondary">
            You are on the free plan. Pick a paid plan below whenever you are ready to upgrade — you will approve each
            charge from your phone with M-Pesa.
          </p>
        </section>
      )}

      {/* Live M-Pesa prompt */}
      {payment && (
        <section
          className="dash-page-panel border-accent/50"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="dash-page-kicker">M-Pesa</p>
              <h3 className="font-display text-lg font-black text-ink">
                {payment.status === "PENDING" ? "Waiting for your PIN" : humanize(payment.status)}
              </h3>
              <p className="mt-1 text-sm text-secondary">
                {payment.status === "PENDING"
                  ? `A request for ${formatMoney(payment.amount || 0)} was sent to your phone.`
                  : payment.message || payment.failureReason || ""}
              </p>
              {payment.receiptNumber && (
                <p className="mt-2 text-sm text-ink">
                  M-Pesa receipt: <span className="font-display font-bold tabular-nums">{payment.receiptNumber}</span>
                </p>
              )}
            </div>
            {payment.status !== "PENDING" && (
              <UiButton variant="outline" size="sm" onClick={dismissPrompt}>
                Close
              </UiButton>
            )}
          </div>
          {payment.status === "PENDING" && (
            <div className="mt-4">
              <div className="h-1 w-full overflow-hidden bg-ground">
                <div className="np-spinner h-full w-full origin-left animate-pulse bg-accent/70" />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Plan chooser */}
      <section>
        <h2 className="font-display text-xl font-black text-ink">Choose your plan</h2>
        {plans.length === 0 ? (
          <p className="mt-3 text-sm text-secondary">No paid plans are published yet.</p>
        ) : (
          <>
            <div className="mt-4 flex flex-col gap-3">
              <label className="text-sm text-muted" htmlFor="billing-phone">
                M-Pesa phone number
              </label>
              <input
                id="billing-phone"
                inputMode="tel"
                autoComplete="tel"
                placeholder="07XX XXX XXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full max-w-sm px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
              />
            </div>
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {plans.map((plan) => {
                const isCurrent = currentPlan?.key === plan.key && subscription?.status !== "CANCELED";
                return (
                  <article
                    key={plan.key}
                    className={`flex flex-col rounded-xl border p-6 ${
                      isCurrent ? "border-accent/60 bg-surface" : "border-rule bg-surface"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-black text-ink">{plan.name}</h3>
                      {isCurrent && (
                        <span className="rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="font-display text-2xl font-black tabular-nums text-ink">
                        {plan.free ? "Free" : formatMoney(plan.price, plan.currency)}
                      </span>
                      {!plan.free && <span className="text-xs text-muted">{periodLabel(plan.interval)}</span>}
                    </div>
                    {plan.description && <p className="mt-2 text-sm text-secondary">{plan.description}</p>}
                    <div className="mt-4 flex-1">
                      <PlanFeatures plan={plan} />
                    </div>
                    <div className="mt-5">
                      {plan.free ? (
                        <span className="text-xs text-muted">Included with every account</span>
                      ) : (
                        <UiButton
                          variant={isCurrent ? "outline" : "primary"}
                          size="sm"
                          onClick={() => pay(plan.key)}
                          loading={busyKey === plan.key}
                          disabled={!snapshot?.enabled}
                        >
                          {isCurrent ? "Pay / top-up" : "Pay with M-Pesa"}
                        </UiButton>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Capability groups — what each plan unlocks (entitlement-driven) */}
      <section aria-labelledby="billing-capabilities">
        <h2 id="billing-capabilities" className="np-kicker mb-1">What your plan unlocks</h2>
        <p className="text-sm text-secondary mb-4">
          Bank reconciliation, tax reporting, integrations and payroll time tracking
          sit behind plan entitlements. Badges below reflect your current plan.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {CAPABILITIES.map((cap) => {
            const onCurrentPlan = currentPlan?.entitlements?.[cap.entitlement] === true;
            const includedIn = plans
              .filter((p) => !p.free && p.entitlements?.[cap.entitlement] === true)
              .map((p) => p.name);
            return (
              <article key={cap.key} className="border border-rule bg-surface p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-black text-ink">{cap.title}</h3>
                  {onCurrentPlan ? (
                    <span className="rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent shrink-0">
                      On your plan
                    </span>
                  ) : (
                    <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted shrink-0">
                      Upgrade
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm text-secondary flex-1">{cap.blurb}</p>
                <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs text-muted">
                    {includedIn.length > 0 ? `Included in: ${includedIn.join(", ")}` : "See plan details above"}
                  </span>
                  <Link href={cap.href} className="text-sm font-black text-ink underline hover:text-accent">
                    {cap.cta} →
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function PlanFeatures({ plan }: { plan: Plan }) {
  const lines = useMemo(() => {
    const out: string[] = [];
    if (plan.trialDays > 0) out.push(`${plan.trialDays}-day free trial`);
    const limits = plan.limits || {};
    for (const [k, v] of Object.entries(limits)) {
      if (v === null) out.push(`Unlimited ${humanize(k).toLowerCase()}`);
      else if (typeof v === "number") out.push(`${v} ${humanize(k).toLowerCase()}`);
    }
    const ent = plan.entitlements || {};
    for (const [k, v] of Object.entries(ent)) {
      if (v === true) out.push(ENTITLEMENT_LABELS_BILLING[k] || humanize(k));
    }
    return out.slice(0, 8);
  }, [plan]);

  if (lines.length === 0) return <p className="text-xs text-muted">Core POS, inventory and reports.</p>;
  return (
    <ul className="space-y-1.5">
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-2 text-sm text-secondary">
          <span className="mt-0.5 text-accent" aria-hidden>
            ✓
          </span>
          {line}
        </li>
      ))}
    </ul>
  );
}

function needsRenewal(sub: Subscription) {
  if (!sub || sub.amount <= 0) return false;
  if (sub.status === "PAST_DUE" || sub.status === "GRACE_PERIOD" || sub.status === "EXPIRED") return true;
  if (sub.cancelAtPeriodEnd) return false;
  if (!sub.currentPeriodEnd) return false;
  const soon = Date.now() + 7 * 24 * 3600 * 1000;
  return new Date(sub.currentPeriodEnd).getTime() < soon;
}
