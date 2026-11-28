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

type Invoice = {
  id: string;
  number: string;
  providerInvoiceId: string | null;
  status: string;
  amount: number;
  amountPaid: number;
  currency: string;
  issuedAt: string | null;
  dueAt: string | null;
  paidAt: string | null;
  hostedUrl: string | null;
  organization: { id: string; name: string } | null;
  payments: Array<{ id: string; status: string; amount: number; attemptedAt: string | null }>;
};

type InvoicesResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: Record<string, number>;
  outstandingByCurrency: Array<{ currency: string; outstanding: number }>;
  invoices: Invoice[];
};

const STATUS_FILTERS: Record<string, string | undefined> = {
  All: undefined,
  Open: "OPEN",
  Paid: "PAID",
  Draft: "DRAFT",
  Void: "VOID",
  Uncollectible: "UNCOLLECTIBLE",
};

const FILTER_LABELS = Object.keys(STATUS_FILTERS);

export default function BillingPage() {
  const [rows, setRows] = useState<Invoice[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [outstanding, setOutstanding] = useState<Array<{ currency: string; outstanding: number }>>([]);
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

        const response = await fetch(`/api/admin/billing/invoices?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load invoices.");
        if (cancelled) return;
        const data = body as InvoicesResponse;
        setRows(data.invoices ?? []);
        setSummary(data.summary ?? {});
        setOutstanding(data.outstandingByCurrency ?? []);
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
      { key: "number", label: "Invoice", className: "font-black text-ink" },
      { key: "organization", label: "Organization" },
      { key: "status", label: "Status" },
      { key: "amount", label: "Amount" },
      { key: "issued", label: "Issued" },
      { key: "due", label: "Due" },
    ],
    []
  );

  return (
    <div>
      <PageHeader
        title="Billing"
        description="Platform subscription invoices. Outstanding totals are kept per currency and never added together."
        meta={`${meta.total} invoice${meta.total === 1 ? "" : "s"}`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Open" value={summary.OPEN ?? 0} tone="warning" />
        <MetricCard label="Paid" value={summary.PAID ?? 0} tone="success" />
        <MetricCard label="Void" value={summary.VOID ?? 0} />
        <MetricCard label="Uncollectible" value={summary.UNCOLLECTIBLE ?? 0} tone="danger" />
      </div>

      {outstanding.length > 0 && (
        <div className="mb-6 border border-rule bg-surface px-4 py-3">
          <p className="font-display text-[11px] font-black uppercase tracking-wider text-secondary">
            Outstanding
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1 font-reading text-sm text-ink">
            {outstanding.map((bucket) => (
              <li key={bucket.currency}>
                {money(bucket.outstanding, bucket.currency)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <FilterBar
        items={FILTER_LABELS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        value={filter}
        placeholder="Search invoice number, organization or provider reference"
        onSearchChange={setQuery}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={6} label="Loading invoices" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No invoices match"
          description="Adjust the status filter or clear the search."
        />
      ) : (
        <Table
          caption="Platform invoices"
          columns={columns}
          data={rows}
          rowRenderer={(invoice: Invoice) => [
            <span key="number" className="font-reading text-sm text-ink">
              {invoice.number}
            </span>,
            invoice.organization ? (
              <Link
                key="org"
                href={`/dashboard/admin/organizations/${invoice.organization.id}`}
                className="font-reading text-sm text-ink underline decoration-rule hover:decoration-ink"
              >
                {invoice.organization.name}
              </Link>
            ) : (
              <span key="org" className="text-muted">—</span>
            ),
            <StatusBadge key="status" status={invoice.status} />,
            <span key="amount">
              {money(invoice.amount, invoice.currency)}
              {invoice.amountPaid > 0 && invoice.amountPaid < invoice.amount && (
                <span className="ml-1 font-reading text-[11px] text-warning">
                  {money(invoice.amountPaid, invoice.currency)} paid
                </span>
              )}
            </span>,
            shortDate(invoice.issuedAt),
            shortDate(invoice.dueAt),
          ]}
          pagination={{
            page: meta.page,
            total: meta.total,
            pageSize: meta.pageSize,
            onChange: setPage,
          }}
        />
      )}

      <p className="mt-6 font-reading text-xs text-muted">
        Looking for webhook deliveries?{" "}
        <Link
          href="/dashboard/admin/billing/events"
          className="underline decoration-rule hover:decoration-ink"
        >
          Open the webhook event log
        </Link>
        .
      </p>
    </div>
  );
}
