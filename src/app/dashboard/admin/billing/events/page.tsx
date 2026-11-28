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
  shortDateTime,
} from "@/components/admin/AdminUi";

type WebhookEvent = {
  id: string;
  providerEventId: string;
  type: string;
  status: string;
  attempts: number;
  receivedAt: string | null;
  processedAt: string | null;
  lastError: string | null;
  correlationId: string | null;
  organization: { id: string; name: string } | null;
  subscriptionId: string | null;
};

type EventsResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: Record<string, number>;
  types: Array<{ type: string; count: number }>;
  events: WebhookEvent[];
};

const STATUS_FILTERS: Record<string, string | undefined> = {
  All: undefined,
  Pending: "PENDING",
  Processing: "PROCESSING",
  Succeeded: "SUCCEEDED",
  Failed: "FAILED",
  "Dead letter": "DEAD_LETTER",
};

const FILTER_LABELS = Object.keys(STATUS_FILTERS);

export default function WebhookEventsPage() {
  const [rows, setRows] = useState<WebhookEvent[]>([]);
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

        const response = await fetch(`/api/admin/billing/events?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load webhook events.");
        if (cancelled) return;
        const data = body as EventsResponse;
        setRows(data.events ?? []);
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

  const columns = useMemo(
    () => [
      { key: "type", label: "Type", className: "font-black text-ink" },
      { key: "status", label: "Status" },
      { key: "organization", label: "Organization" },
      { key: "attempts", label: "Attempts" },
      { key: "received", label: "Received" },
    ],
    []
  );

  return (
    <div>
      <PageHeader
        title="Webhook events"
        description="Provider deliveries and their processing state. Payloads are stored redacted; failures are replayable by a super admin."
        meta={`${meta.total} event${meta.total === 1 ? "" : "s"}`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Pending" value={summary.PENDING ?? 0} />
        <MetricCard label="Succeeded" value={summary.SUCCEEDED ?? 0} tone="success" />
        <MetricCard label="Failed" value={summary.FAILED ?? 0} tone="danger" />
        <MetricCard label="Dead letter" value={summary.DEAD_LETTER ?? 0} tone="danger" />
      </div>

      <FilterBar
        items={FILTER_LABELS}
        onChange={(value) => {
          setFilter(value);
          setPage(1);
        }}
        value={filter}
        placeholder="Search event id, correlation id or type"
        onSearchChange={setQuery}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={6} label="Loading webhook events" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No events match"
          description="Nothing has been delivered for this filter yet."
        />
      ) : (
        <Table
          caption="Webhook events"
          columns={columns}
          data={rows}
          rowRenderer={(event: WebhookEvent) => [
            <div key="type" className="min-w-0">
              <Link
                href={`/dashboard/admin/billing/events/${event.id}`}
                className="font-reading text-sm text-ink underline decoration-rule hover:decoration-ink"
              >
                {event.type}
              </Link>
              <p className="truncate font-reading text-[11px] text-muted">
                {event.providerEventId}
              </p>
            </div>,
            <StatusBadge key="status" status={event.status} />,
            <span key="org" className="font-reading text-xs text-secondary">
              {event.organization?.name ?? "—"}
            </span>,
            <span key="attempts">{event.attempts}</span>,
            <span key="received" className="font-reading text-xs text-secondary">
              {shortDateTime(event.receivedAt)}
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
    </div>
  );
}
