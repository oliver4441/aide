"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  ConfirmDialog,
  DetailList,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  Toast,
  Timeline,
  inputClass,
  shortDateTime,
} from "@/components/admin/AdminUi";

type EventDetail = {
  canReplay: boolean;
  event: {
    id: string;
    providerEventId: string;
    type: string;
    status: string;
    attempts: number;
    receivedAt: string | null;
    processedAt: string | null;
    lastError: string | null;
    correlationId: string | null;
    subscriptionId: string | null;
    invoiceId: string | null;
    organizationId: string | null;
    payloadSummary: unknown;
  };
  history: Array<{
    id: string;
    action: string;
    actorEmail: string;
    createdAt: string | null;
  }>;
};

const REPLAYABLE = new Set(["FAILED", "DEAD_LETTER"]);

function summarise(payload: unknown): string {
  if (payload === null || payload === undefined) return "No payload recorded.";
  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
}

export default function WebhookEventDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [data, setData] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/billing/events/${id}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            router.replace("/dashboard");
            return;
          }
          throw new Error(body.error || "Could not load this event.");
        }
        if (!cancelled) setData(body as EventDetail);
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

  const submitReplay = useCallback(async () => {
    if (!id) return;
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setDialogError("Give a reason of at least 10 characters.");
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const response = await fetch(`/api/admin/billing/events/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: trimmed }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The replay did not start.");
      setDialogOpen(false);
      setReason("");
      setToast({ message: "Replay queued. Refresh in a moment to see the result.", tone: "success" });
      setReloadKey((key) => key + 1);
    } catch (err) {
      setDialogError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [id, reason]);

  if (loading) return <LoadingBlock rows={6} label="Loading webhook event" />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!data) return <EmptyState title="Event not found" />;

  const { event, history, canReplay } = data;
  const replayable = canReplay && REPLAYABLE.has(event.status);

  return (
    <div className="space-y-6">
      <PageHeader
        title={event.type}
        description={event.providerEventId}
        meta={`Received ${shortDateTime(event.receivedAt)}`}
        actions={
          <Link
            href="/dashboard/admin/billing/events"
            className="border border-rule px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            All events
          </Link>
        }
      />

      <Panel title="Processing state">
        <DetailList
          items={[
            { label: "Status", value: <StatusBadge status={event.status} /> },
            { label: "Attempts", value: event.attempts },
            { label: "Processed", value: shortDateTime(event.processedAt) },
            { label: "Correlation ID", value: event.correlationId || "—" },
            { label: "Subscription", value: event.subscriptionId || "—" },
            { label: "Invoice", value: event.invoiceId || "—" },
          ]}
        />
        {event.lastError && (
          <div className="border-t border-rule px-4 py-3" role="alert">
            <p className="font-display text-[11px] font-black uppercase tracking-wider text-danger">
              Last error
            </p>
            <p className="mt-1 break-words font-reading text-sm text-ink">{event.lastError}</p>
          </div>
        )}
      </Panel>

      <Panel
        title="Replay"
        description="Only failed or dead-lettered events can be replayed, and a reason is stored in the audit trail."
      >
        <div className="px-4 py-4">
          {replayable ? (
            <button
              type="button"
              onClick={() => {
                setDialogError(null);
                setDialogOpen(true);
              }}
              className="border border-ink bg-ink px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ground focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Replay event
            </button>
          ) : (
            <p className="font-reading text-sm text-secondary">
              {canReplay
                ? `This event is ${event.status.toLowerCase().replace(/_/g, " ")} — nothing to replay.`
                : "Your role cannot replay events. A super admin can."}
            </p>
          )}
        </div>
      </Panel>

      <Panel title="Redacted payload" description="Secrets, card data and provider keys are removed.">
        <pre className="max-h-80 overflow-auto px-4 py-4 font-mono text-xs leading-relaxed text-ink">
          {summarise(event.payloadSummary)}
        </pre>
      </Panel>

      <Panel title="History">
        <Timeline
          items={history.map((row) => ({
            id: row.id,
            title: row.action,
            detail: row.actorEmail,
            meta: shortDateTime(row.createdAt),
          }))}
        />
      </Panel>

      {dialogOpen && (
        <ConfirmDialog
          title="Replay webhook event"
          description="The handler is idempotent, so an already-processed event will not duplicate actions."
          confirmLabel="Replay"
          busy={busy}
          onConfirm={submitReplay}
          onCancel={() => setDialogOpen(false)}
        >
          <label
            htmlFor="replay-reason"
            className="block font-display text-[11px] font-black uppercase tracking-wider text-secondary"
          >
            Reason (kept in the audit trail)
          </label>
          <textarea
            id="replay-reason"
            rows={3}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            className={inputClass}
            placeholder="Why is this event being replayed?"
          />
          {dialogError && (
            <p role="alert" className="mt-1 font-reading text-xs text-danger">
              {dialogError}
            </p>
          )}
        </ConfirmDialog>
      )}

      {toast && (
        <Toast
          message={toast.message}
          tone={toast.tone}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  );
}
