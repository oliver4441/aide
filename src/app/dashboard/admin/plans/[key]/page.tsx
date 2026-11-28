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
  money,
  shortDate,
} from "@/components/admin/AdminUi";

type PlanVersion = {
  id: string;
  version: number;
  status: string;
  displayName: string;
  description: string | null;
  price: number;
  currency: string;
  interval: string;
  trialDays: number;
  effectiveFrom: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  changeReason: string | null;
  subscriberCount: number;
};

type PlanDetail = {
  canPublish: boolean;
  plan: {
    id: string;
    key: string;
    name: string;
    description: string | null;
    kind: string;
    createdAt: string | null;
    updatedAt: string | null;
    versions: PlanVersion[];
  };
};

export default function PlanDetailPage() {
  const params = useParams<{ key: string }>();
  const router = useRouter();
  const key = params?.key;

  const [data, setData] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/plans/${key}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            router.replace("/dashboard");
            return;
          }
          throw new Error(body.error || "Could not load this plan.");
        }
        if (!cancelled) setData(body as PlanDetail);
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
  }, [key, router, reloadKey]);

  if (loading) return <LoadingBlock rows={6} label="Loading plan" />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!data) return <EmptyState title="Plan not found" />;

  const { plan, canPublish } = data;
  const versions = [...plan.versions].sort((a, b) => b.version - a.version);
  const published = versions.find((version) => version.status === "PUBLISHED");

  return (
    <div className="space-y-6">
      <PageHeader
        title={plan.name}
        description={plan.description ?? plan.kind}
        meta={
          canPublish
            ? "Publishing creates a new version and needs a reason for the audit trail."
            : "Read-only: publishing needs a super admin."
        }
        actions={
          <Link
            href="/dashboard/admin/plans"
            className="border border-rule px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            All plans
          </Link>
        }
      />

      <Panel title="Plan family" description="Commercial values live on versions, never here.">
        <DetailList
          items={[
            { label: "Key", value: plan.key },
            { label: "Kind", value: plan.kind },
            {
              label: "Published version",
              value: published ? `v${published.version}` : "None yet",
            },
            {
              label: "Current price",
              value: published ? money(published.price, published.currency) : "—",
            },
            { label: "Created", value: shortDate(plan.createdAt) },
            { label: "Updated", value: shortDate(plan.updatedAt) },
          ]}
        />
      </Panel>

      <Panel
        title="Version history"
        description="Newest first. A version already attached to a subscription is never mutated."
      >
        {versions.length === 0 ? (
          <EmptyState
            title="No versions yet"
            description="Create a version to set the price, interval and entitlements."
          />
        ) : (
          <Table
            caption="Plan versions"
            columns={[
              { key: "version", label: "Version", className: "font-black text-ink" },
              { key: "status", label: "Status" },
              { key: "price", label: "Price" },
              { key: "trial", label: "Trial" },
              { key: "effective", label: "Effective" },
              { key: "subscribers", label: "Subscribers" },
              { key: "reason", label: "Reason" },
            ]}
            data={versions}
            rowRenderer={(version: PlanVersion) => [
              `v${version.version}`,
              <StatusBadge key="status" status={version.status} />,
              `${money(version.price, version.currency)} / ${version.interval === "YEARLY" ? "yr" : "mo"}`,
              version.trialDays ? `${version.trialDays} days` : "—",
              shortDate(version.publishedAt ?? version.effectiveFrom),
              version.subscriberCount,
              <span key="reason" className="font-reading text-xs text-secondary">
                {version.changeReason || "—"}
              </span>,
            ]}
          />
        )}
      </Panel>
    </div>
  );
}
