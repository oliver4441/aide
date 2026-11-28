"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  DetailList,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  Table,
  Timeline,
  money,
  shortDate,
  shortDateTime,
} from "@/components/admin/AdminUi";

type Invoice = {
  id: string;
  number: string;
  status: string;
  amount: number;
  amountPaid: number;
  currency: string;
  issuedAt: string | null;
  dueAt: string | null;
  paidAt: string | null;
};

type Detail = {
  subscription: {
    id: string;
    status: string;
    amount: number;
    currency: string;
    interval: string;
    trialStart: string | null;
    trialEnd: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: string | null;
    endedAt: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    provider: string;
    providerSubscriptionId: string | null;
    localOverrideNote: string | null;
    organization?: { id: string; name: string } | null;
    plan?: { name: string; key: string } | null;
    planVersion?: { version: number; price: number; trialDays: number } | null;
    invoices: Invoice[];
    notes: Array<{
      id: string;
      body: string;
      authorEmail: string;
      createdAt: string | null;
    }>;
  };
  providerState?: {
    note: string;
    provider: string;
    providerSubscriptionId: string | null;
    status: string;
  };
  audit: Array<{
    id: string;
    action: string;
    actorEmail: string;
    createdAt: string | null;
  }>;
};

export default function SubscriptionDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/subscriptions/${id}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            router.replace("/dashboard");
            return;
          }
          throw new Error(body.error || "Could not load this subscription.");
        }
        if (!cancelled) setDetail(body as Detail);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [id, router, reloadKey]);

  if (loading) return <LoadingBlock rows={8} label="Loading subscription" />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!detail) return <EmptyState title="Subscription not found" />;

  const { subscription, providerState, audit } = detail;
  const organization = subscription.organization ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={organization ? organization.name : "Subscription"}
        description={`Subscription ${subscription.id}`}
        meta={`Created ${shortDate(subscription.createdAt)}`}
        actions={
          <Link
            href="/dashboard/admin/subscriptions"
            className="border border-rule px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            All subscriptions
          </Link>
        }
      />

      <Panel title="Provider state" description={providerState?.note}>
        <DetailList
          items={[
            { label: "Status", value: <StatusBadge status={subscription.status} /> },
            { label: "Provider", value: subscription.provider },
            { label: "Provider ID", value: subscription.providerSubscriptionId || "—" },
            { label: "Plan", value: subscription.plan?.name ?? "—" },
            {
              label: "Plan version",
              value: subscription.planVersion ? `v${subscription.planVersion.version}` : "—",
            },
            { label: "Amount", value: money(subscription.amount, subscription.currency) },
            { label: "Interval", value: subscription.interval },
            { label: "Local override", value: subscription.localOverrideNote || "None" },
          ]}
        />
      </Panel>

      <Panel title="Billing period">
        <DetailList
          items={[
            { label: "Trial start", value: shortDate(subscription.trialStart) },
            { label: "Trial end", value: shortDate(subscription.trialEnd) },
            { label: "Period start", value: shortDate(subscription.currentPeriodStart) },
            { label: "Period end", value: shortDate(subscription.currentPeriodEnd) },
            {
              label: "Cancels at period end",
              value: subscription.cancelAtPeriodEnd ? "Yes" : "No",
            },
            { label: "Canceled", value: shortDateTime(subscription.canceledAt) },
            { label: "Ended", value: shortDateTime(subscription.endedAt) },
            { label: "Last update", value: shortDateTime(subscription.updatedAt) },
          ]}
        />
      </Panel>

      <Panel title="Invoices" description="Invoices raised against this subscription.">
        {subscription.invoices.length === 0 ? (
          <EmptyState title="No invoices" />
        ) : (
          <Table
            caption="Subscription invoices"
            columns={[
              { key: "number", label: "Invoice", className: "font-black text-ink" },
              { key: "status", label: "Status" },
              { key: "amount", label: "Amount" },
              { key: "issued", label: "Issued" },
              { key: "paid", label: "Paid" },
            ]}
            data={subscription.invoices}
            rowRenderer={(invoice: Invoice) => [
              invoice.number,
              <StatusBadge key="status" status={invoice.status} />,
              money(invoice.amount, invoice.currency),
              shortDate(invoice.issuedAt),
              shortDate(invoice.paidAt),
            ]}
          />
        )}
      </Panel>

      <Panel title="Support notes">
        <Timeline
          items={subscription.notes.map((entry) => ({
            id: entry.id,
            title: entry.body,
            detail: entry.authorEmail,
            meta: shortDateTime(entry.createdAt),
          }))}
        />
      </Panel>

      <Panel title="Audit trail">
        <Timeline
          items={audit.map((row) => ({
            id: row.id,
            title: row.action,
            detail: row.actorEmail,
            meta: shortDateTime(row.createdAt),
          }))}
        />
      </Panel>
    </div>
  );
}
