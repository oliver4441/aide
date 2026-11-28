"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  money,
  shortDate,
} from "@/components/admin/AdminUi";

type PlanVersion = {
  id: string;
  version: number;
  status: string;
  displayName: string;
  price: number;
  currency: string;
  interval: string;
  trialDays: number;
  publishedAt: string | null;
  archivedAt: string | null;
  effectiveFrom: string | null;
};

type Plan = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  kind: string;
  createdAt: string | null;
  subscriberCount: number;
  versions: PlanVersion[];
};

type PlansResponse = { canPublish: boolean; plans: Plan[] };

/** The published version is what a new subscriber gets; draft is what is next. */
function pickVersion(plan: Plan, status: string) {
  return plan.versions
    .filter((version) => version.status === status)
    .sort((a, b) => b.version - a.version)[0];
}

export default function PlansPage() {
  const [data, setData] = useState<PlansResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/admin/plans", {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load plans.");
        if (!cancelled) setData(body as PlansResponse);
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
  }, [reloadKey]);

  const retry = useCallback(() => setReloadKey((key) => key + 1), []);
  const plans = useMemo(() => data?.plans ?? [], [data]);

  return (
    <div>
      <PageHeader
        title="Plans"
        description="Plan families and their versions. Publishing always creates a new version — an existing version is never rewritten."
        meta={data?.canPublish ? "You can publish new versions." : "Read-only: publishing needs a super admin."}
      />

      {error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : loading ? (
        <LoadingBlock rows={5} label="Loading plans" />
      ) : plans.length === 0 ? (
        <EmptyState
          title="No plans configured"
          description="Run the platform billing seed to create the starter, professional and enterprise families."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {plans.map((plan) => {
            const published = pickVersion(plan, "PUBLISHED");
            const draft = pickVersion(plan, "DRAFT");
            const shown = published ?? draft;
            return (
              <Panel
                key={plan.id}
                title={plan.name}
                description={plan.description ?? plan.kind}
                footer={
                  <Link
                    href={`/dashboard/admin/plans/${plan.key}`}
                    className="font-display text-[11px] font-black uppercase tracking-wider text-ink underline decoration-rule hover:decoration-ink"
                  >
                    Version history
                  </Link>
                }
              >
                <div className="space-y-3 px-4 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-[11px] font-black uppercase tracking-wider text-secondary">
                      Current price
                    </span>
                    {shown ? (
                      <span className="font-display text-lg font-black text-ink">
                        {money(shown.price, shown.currency)}
                        <span className="ml-1 font-reading text-xs text-secondary">
                          /{shown.interval === "YEARLY" ? "yr" : "mo"}
                        </span>
                      </span>
                    ) : (
                      <span className="font-reading text-sm text-muted">Not priced yet</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {published ? (
                      <StatusBadge status="PUBLISHED" label={`v${published.version} published`} />
                    ) : (
                      <StatusBadge status="DRAFT" label="No published version" />
                    )}
                    {draft && draft.version !== published?.version && (
                      <StatusBadge status="DRAFT" label={`v${draft.version} draft`} />
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-2 border-t border-rule pt-3 font-reading text-xs">
                    <div>
                      <dt className="text-secondary">Subscribers</dt>
                      <dd className="font-display text-sm font-black text-ink">
                        {plan.subscriberCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-secondary">Trial</dt>
                      <dd className="font-display text-sm font-black text-ink">
                        {shown?.trialDays ? `${shown.trialDays} days` : "None"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-secondary">Versions</dt>
                      <dd className="font-display text-sm font-black text-ink">
                        {plan.versions.length}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-secondary">Published</dt>
                      <dd className="font-display text-sm font-black text-ink">
                        {shortDate(published?.publishedAt)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
