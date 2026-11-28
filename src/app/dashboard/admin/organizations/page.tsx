"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingBlock,
  PageHeader,
  StatusBadge,
  Table,
  money,
  shortDate,
} from "@/components/admin/AdminUi";

type OrganizationRow = {
  id: string;
  name: string;
  legalName: string | null;
  slug: string;
  status: string;
  baseCurrency: string;
  billingEmail: string | null;
  createdAt: string | null;
  branches: number;
  ownerName: string | null;
  ownerEmail: string | null;
  plan: string;
  planKey: string;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
  amount: number;
  currency: string;
  interval: string | null;
  trialEnd: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

type OrganizationsResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  organizations: OrganizationRow[];
};

const STATUS_FILTERS: Record<string, string | undefined> = {
  All: undefined,
  Active: "ACTIVE",
  Trialing: "TRIALING",
  "Past due": "PAST_DUE",
  Canceled: "CANCELED",
  Expired: "EXPIRED",
};

const FILTER_LABELS = Object.keys(STATUS_FILTERS);

export default function OrganizationsPage() {
  const [rows, setRows] = useState<OrganizationRow[]>([]);
  const [meta, setMeta] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Debounce the search box so typing does not fire a request per keystroke.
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

        const response = await fetch(`/api/admin/organizations?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load organizations.");
        if (cancelled) return;
        const data = body as OrganizationsResponse;
        setRows(data.organizations ?? []);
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

  const columns = useMemo(
    () => [
      { key: "name", label: "Organization", className: "font-black text-ink" },
      { key: "branches", label: "Branches" },
      { key: "plan", label: "Plan" },
      { key: "subscription", label: "Subscription" },
      { key: "renews", label: "Renews" },
      { key: "owner", label: "Owner" },
    ],
    []
  );

  return (
    <div>
      <PageHeader
        title="Organizations"
        description="Every organization on the platform, with its subscription state. Merchant sales figures are never shown here."
        meta={`${meta.total} organization${meta.total === 1 ? "" : "s"}`}
      />

      <FilterBar
        items={FILTER_LABELS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        value={filter}
        placeholder="Search name, slug or billing email"
        onSearchChange={setQuery}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={6} label="Loading organizations" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No organizations match"
          description="Try a different search term or clear the status filter."
        />
      ) : (
        <Table
          caption="Organizations"
          columns={columns}
          data={rows}
          rowRenderer={(row: OrganizationRow) => [
            <div key="name" className="min-w-0">
              <Link
                href={`/dashboard/admin/organizations/${row.id}`}
                className="font-reading text-sm text-ink underline decoration-rule hover:decoration-ink"
              >
                {row.name}
              </Link>
              <p className="font-reading text-[11px] text-muted">
                {row.billingEmail || row.slug}
              </p>
            </div>,
            <span key="branches">{row.branches}</span>,
            <span key="plan">{row.plan}</span>,
            row.subscriptionStatus ? (
              <StatusBadge key="status" status={row.subscriptionStatus} />
            ) : (
              <span key="status" className="font-reading text-xs text-muted">
                No subscription
              </span>
            ),
            <span key="renews" className="font-reading text-xs text-secondary">
              {row.planKey === "starter" && !row.subscriptionId
                ? "—"
                : shortDate(row.currentPeriodEnd)}
            </span>,
            <span key="owner" className="font-reading text-xs text-secondary">
              {row.ownerName || "—"}
            </span>,
          ]}
          pagination={{
            page: meta.page,
            total: meta.total,
            pageSize: meta.pageSize,
            onChange: setPage,
          }}
        />
      )}

      {rows.some((row) => row.amount > 0) && (
        <p className="mt-3 font-reading text-xs text-muted">
          Largest listed subscription:{" "}
          {money(Math.max(...rows.map((row) => row.amount)), rows[0]?.currency ?? "KES")} · amounts
          are platform subscription fees, not merchant revenue.
        </p>
      )}
    </div>
  );
}
