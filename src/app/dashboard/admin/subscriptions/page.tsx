"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingBlock,
  MetricCard,
  PageHeader,
  StatusBadge,
  Table,
  money,
  shortDate,
} from "@/components/admin/AdminUi";

type SubscriptionRow = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  interval: string;
  trialEnd: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  provider: string;
  organization: { id: string; name: string } | null;
  plan: { id: string; key: string; name: string } | null;
  planVersion: { version: number } | null;
};

type SubscriptionsResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: Record<string, number>;
  subscriptions: SubscriptionRow[];
};

const STATUS_FILTERS: Record<string, string | undefined> = {
  All: undefined,
  Active: "ACTIVE",
  Trialing: "TRIALING",
  "Past due": "PAST_DUE",
  "Grace period": "GRACE_PERIOD",
  Canceled: "CANCELED",
  Expired: "EXPIRED",
};

const FILTER_LABELS = Object.keys(STATUS_FILTERS);

export default function SubscriptionsPage() {
  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [meta, setMeta] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "25" });
        if (term) params.set("q", term);
        const status = STATUS_FILTERS[filter];
        if (status) params.set("status", status);

        const response = await fetch(`/api/admin/subscriptions?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load subscriptions.");
        if (cancelled) return;
        const data = body as SubscriptionsResponse;
        setRows(data.subscriptions ?? []);
        setSummary(data.summary ?? {});
        setMeta({
          page: data.page ?? 1,
          pageSize: data.pageSize ?? 25,
          total: data.total ?? 0,
          totalPages: data.totalPages ?? 1,
        });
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
  }, [page, term, filter, reloadKey]);

  const retry = useCallback(() => setReloadKey((key) => key + 1), []);

  // Monthly recurring revenue from the listed page only — labelled as such so
  // nobody mistakes it for the whole book of business.
  const pageMrr = useMemo(
    () =>
      rows
        .filter((row) => row.status === "ACTIVE")
        .reduce(
          (total, row) => total + (row.interval === "YEARLY" ? row.amount / 12 : row.amount),
          0
        ),
    [rows]
  );

  const columns = useMemo(
    () => [
      { key: "organization", label: "Organization", className: "font-black text-ink" },
      { key: "plan", label: "Plan" },
      { key: "status", label: "Status" },
      { key: "amount", label: "Amount" },
      { key: "period", label: "Period ends" },
    ],
    []
  );

  return (
    <div>
      <PageHeader
        title="Subscriptions"
        description="Platform subscription state per organization. Merchant sales are never used as recurring revenue."
        meta={`${meta.total} subscription${meta.total === 1 ? "" : "s"}`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Active" value={summary.ACTIVE ?? 0} tone="success" />
        <MetricCard label="Trialing" value={summary.TRIALING ?? 0} />
        <MetricCard label="Past due" value={summary.PAST_DUE ?? 0} tone="warning" />
        <MetricCard label="Canceled" value={summary.CANCELED ?? 0} />
      </div>

      <FilterBar
        items={FILTER_LABELS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        value={filter}
        placeholder="Search organization or plan"
        onSearchChange={setQuery}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={6} label="Loading subscriptions" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No subscriptions match"
          description="Adjust the status filter or clear the search."
        />
      ) : (
        <>
          <Table
            caption="Subscriptions"
            columns={columns}
            data={rows}
            rowRenderer={(row: SubscriptionRow) => [
              <div key="org" className="min-w-0">
                {row.organization ? (
                  <Link
                    href={`/dashboard/admin/organizations/${row.organization.id}`}
                    className="font-reading text-sm text-ink underline decoration-rule hover:decoration-ink"
                  >
                    {row.organization.name}
                  </Link>
                ) : (
                  <span className="font-reading text-sm text-muted">Unknown organization</span>
                )}
                <p className="font-reading text-[11px] text-muted">
                  <Link
                    href={`/dashboard/admin/subscriptions/${row.id}`}
                    className="underline decoration-rule hover:decoration-ink"
                  >
                    Subscription detail
                  </Link>
                </p>
              </div>,
              <span key="plan">
                {row.plan?.name ?? "—"} {row.planVersion ? `v${row.planVersion.version}` : ""}
              </span>,
              <StatusBadge key="status" status={row.status} />,
              <span key="amount">{money(row.amount, row.currency)}</span>,
              <span key="period" className="font-reading text-xs text-secondary">
                {shortDate(row.currentPeriodEnd)}
                {row.cancelAtPeriodEnd && (
                  <span className="ml-1 text-warning">· cancels</span>
                )}
              </span>,
            ]}
            pagination={{
              page: meta.page,
              total: meta.total,
              pageSize: meta.pageSize,
              onChange: setPage,
            }}
          />
          <p className="mt-3 font-reading text-xs text-muted">
            Recurring value on this page: {money(pageMrr)}/month (annual plans normalised by 12).
          </p>
        </>
      )}
    </div>
  );
}
