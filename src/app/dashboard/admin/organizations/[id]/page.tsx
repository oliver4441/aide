"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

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
  UsageBar,
  inputClass,
  money,
  shortDate,
  shortDateTime,
} from "@/components/admin/AdminUi";

type UsageRow = {
  key: string;
  label: string;
  used: number;
  limit: number | null;
  unlimited: boolean;
  overLimit: boolean;
};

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

type Note = {
  id: string;
  body: string;
  authorEmail: string;
  createdAt: string | null;
  subscriptionId: string | null;
  invoiceId: string | null;
};

type AuditRow = {
  id: string;
  action: string;
  actorEmail: string;
  entityType: string;
  createdAt: string | null;
};

type Detail = {
  organization: {
    id: string;
    name: string;
    legalName: string | null;
    slug: string;
    taxId: string | null;
    baseCurrency: string;
    status: string;
    billingEmail: string | null;
    createdAt: string | null;
    updatedAt: string | null;
  };
  counts: { branches: number; warehouses: number; terminals: number; members: number };
  businesses: Array<{
    id: string;
    name: string;
    type: string;
    currency: string;
    createdAt: string | null;
    products: number;
    sales: number;
  }>;
  subscription: null | {
    id: string;
    status: string;
    provider: string;
    amount: number;
    currency: string;
    interval: string;
    trialEnd: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: string | null;
    localOverrideNote: string | null;
    plan: { name: string; key: string };
    planVersion: { version: number; price: number; trialDays: number };
  };
  usage: UsageRow[];
  invoices: Invoice[];
  notes: Note[];
  audit: AuditRow[];
};

export default function OrganizationDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [note, setNote] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/organizations/${id}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            router.replace("/dashboard");
            return;
          }
          throw new Error(body.error || "Could not load this organization.");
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

  const addNote = useCallback(async () => {
    if (!id) return;
    const text = note.trim();
    if (text.length < 3) {
      setNoteError("A note needs at least 3 characters.");
      return;
    }
    setNoteBusy(true);
    setNoteError(null);
    try {
      const response = await fetch("/api/admin/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: id, body: text }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save the note.");
      setNote("");
      setReloadKey((key) => key + 1);
    } catch (err) {
      setNoteError((err as Error).message);
    } finally {
      setNoteBusy(false);
    }
  }, [id, note]);

  if (loading) return <LoadingBlock rows={8} label="Loading organization" />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!detail) {
    return (
      <EmptyState title="Organization not found" description="It may have been removed." />
    );
  }

  const { organization, subscription, usage, invoices, notes, audit, businesses, counts } = detail;

  return (
    <div className="space-y-6">
      <PageHeader
        title={organization.name}
        description={organization.legalName || organization.slug}
        meta={`Created ${shortDate(organization.createdAt)} · ${organization.baseCurrency}`}
        actions={
          <Link
            href="/dashboard/admin/organizations"
            className="border border-rule px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            All organizations
          </Link>
        }
      />

      <Panel title="Profile" description="Identity and billing contact for this organization.">
        <DetailList
          items={[
            { label: "Status", value: <StatusBadge status={organization.status} /> },
            { label: "Slug", value: organization.slug },
            { label: "Billing email", value: organization.billingEmail || "—" },
            { label: "Tax ID", value: organization.taxId || "—" },
            { label: "Branches", value: counts.branches },
            { label: "Members", value: counts.members },
            { label: "Warehouses", value: counts.warehouses },
            { label: "Terminals", value: counts.terminals },
            { label: "Updated", value: shortDateTime(organization.updatedAt) },
          ]}
        />
      </Panel>

      <Panel
        title="Plan usage"
        description="Consumption against the limits defined on the subscribed plan version."
      >
        <div className="space-y-3 px-4 py-4">
          {usage.map((row) => (
            <UsageBar
              key={row.key}
              label={row.label}
              used={row.used}
              limit={row.limit}
              unlimited={row.unlimited}
            />
          ))}
        </div>
      </Panel>

      <Panel
        title="Subscription"
        description="Mirrors the payment provider; a local exception never overwrites provider state."
      >
        {subscription ? (
          <DetailList
            items={[
              { label: "Status", value: <StatusBadge status={subscription.status} /> },
              { label: "Plan", value: `${subscription.plan.name} v${subscription.planVersion.version}` },
              { label: "Amount", value: money(subscription.amount, subscription.currency) },
              { label: "Interval", value: subscription.interval },
              { label: "Provider", value: subscription.provider },
              { label: "Trial ends", value: shortDate(subscription.trialEnd) },
              { label: "Period start", value: shortDate(subscription.currentPeriodStart) },
              { label: "Period end", value: shortDate(subscription.currentPeriodEnd) },
              {
                label: "Cancels at period end",
                value: subscription.cancelAtPeriodEnd ? "Yes" : "No",
              },
              { label: "Local override", value: subscription.localOverrideNote || "None" },
            ]}
          />
        ) : (
          <EmptyState
            title="No platform subscription"
            description="This organization is on the implicit free tier."
          />
        )}
      </Panel>

      <Panel title="Branches" description="Businesses belonging to this organization.">
        {businesses.length === 0 ? (
          <EmptyState title="No branches yet" />
        ) : (
          <Table
            caption="Branches"
            columns={[
              { key: "name", label: "Branch", className: "font-black text-ink" },
              { key: "type", label: "Type" },
              { key: "products", label: "Products" },
              { key: "sales", label: "Sales" },
              { key: "created", label: "Created" },
            ]}
            data={businesses}
            rowRenderer={(branch: Detail["businesses"][number]) => [
              branch.name,
              branch.type,
              branch.products,
              branch.sales,
              shortDate(branch.createdAt),
            ]}
          />
        )}
      </Panel>

      <Panel title="Invoices" description="Platform subscription invoices, newest first.">
        {invoices.length === 0 ? (
          <EmptyState title="No invoices" description="Nothing has been invoiced yet." />
        ) : (
          <Table
            caption="Invoices"
            columns={[
              { key: "number", label: "Invoice", className: "font-black text-ink" },
              { key: "status", label: "Status" },
              { key: "amount", label: "Amount" },
              { key: "issued", label: "Issued" },
              { key: "due", label: "Due" },
            ]}
            data={invoices}
            rowRenderer={(invoice: Invoice) => [
              invoice.number,
              <StatusBadge key="status" status={invoice.status} />,
              money(invoice.amount, invoice.currency),
              shortDate(invoice.issuedAt),
              shortDate(invoice.dueAt),
            ]}
          />
        )}
      </Panel>

      <Panel
        title="Support notes"
        description="Visible to every platform role; every write is audited."
      >
        <Timeline
          items={notes.map((entry) => ({
            id: entry.id,
            title: entry.body,
            detail: `${entry.authorEmail} · ${entry.subscriptionId ? "subscription" : entry.invoiceId ? "invoice" : "organization"}`,
            meta: shortDateTime(entry.createdAt),
          }))}
        />
        <div className="border-t border-rule px-4 py-4">
          <label
            htmlFor="note-body"
            className="block font-display text-[11px] font-black uppercase tracking-wider text-secondary"
          >
            Add a note
          </label>
          <textarea
            id="note-body"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={2000}
            className={inputClass}
            placeholder="What changed and why — this is kept in the audit trail."
          />
          {noteError && (
            <p role="alert" className="mt-1 font-reading text-xs text-danger">
              {noteError}
            </p>
          )}
          <button
            type="button"
            onClick={addNote}
            disabled={noteBusy}
            className="mt-2 border border-ink bg-ink px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ground disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {noteBusy ? "Saving…" : "Save note"}
          </button>
        </div>
      </Panel>

      <Panel title="Audit trail" description="Platform actions recorded against this organization.">
        <Timeline
          items={audit.map((row) => ({
            id: row.id,
            title: row.action,
            detail: `${row.actorEmail} · ${row.entityType}`,
            meta: shortDateTime(row.createdAt),
          }))}
        />
      </Panel>
    </div>
  );
}
