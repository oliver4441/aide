"use client";

import { useState, useEffect, useCallback } from "react";
import { formatMoney } from "@/lib/format";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import PageHeader from "@/components/dashboard/PageHeader";

interface Refund {
  id: string;
  refundNo: string;
  saleId: string;
  reason: string;
  status: string;
  refundedTotal: string | number;
  refundedTax: string | number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export default function RefundsPageInner() {
  const { data: business } = useBusinessSettings();
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRefunds = useCallback(async () => {
    try {
      const res = await fetch("/api/refunds");
      if (res.ok) {
        const data = await res.json();
        setRefunds(data);
      }
    } catch (err) {
      console.error("Failed to fetch refunds:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRefunds();
  }, [fetchRefunds]);

  const statusLabel = (status: string) => {
    switch (status) {
      case "PENDING": return <span className="font-display text-xs font-black uppercase tracking-wider text-warning">Pending</span>;
      case "APPROVED": case "COMPLETED": return <span className="font-display text-xs font-black uppercase tracking-wider text-success">Completed</span>;
      case "REJECTED": return <span className="font-display text-xs font-black uppercase tracking-wider text-accent">Rejected</span>;
      default: return <span className="font-display text-xs font-black uppercase tracking-wider text-secondary">{status}</span>;
    }
  };

  if (loading) {
    return (
      <div className="dash-page space-y-6">
        <div className="h-8 w-64 border-b border-rule" />
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="dash-page-panel h-20 animate-pulse opacity-60" />
          ))}
        </div>
      </div>
    );
  }

  const totalRefunded = refunds.reduce((s, r) => s + Number(r.refundedTotal), 0);

  return (
    <div className="dash-page space-y-8">
      <PageHeader
        kicker="Operations"
        title="Refunds"
        description={`${refunds.length} refund${refunds.length !== 1 ? "s" : ""} · ${formatMoney(totalRefunded, business?.currency)} refunded`}
        actions={
          <a href="/dashboard/sales" className="np-btn">
            Create Refund from Sales
          </a>
        }
      />

      {/* Refund List */}
      {refunds.length === 0 && (
        <div className="dash-empty border p-8 text-center">
          <p className="font-display text-sm text-secondary">No refunds yet.</p>
        </div>
      )}
      <div className="dash-list">
        {refunds.map((refund) => (
          <div
            key={refund.id}
            className="flex items-start justify-between"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-sm font-black text-ink">{refund.refundNo}</span>
                {statusLabel(refund.status)}
              </div>
              <div className="font-display text-sm text-secondary mt-1">
                {refund.reason} · {new Date(refund.createdAt).toLocaleString()}
              </div>
              {refund.notes && (
                <div className="font-display text-sm text-secondary mt-1 italic">{refund.notes}</div>
              )}
            </div>
            <div className="text-right shrink-0 ml-4">
              <div className="font-mono font-black text-accent">
                -{formatMoney(refund.refundedTotal, business?.currency)}
              </div>
              <div className="font-display text-xs text-secondary">
                Tax: {formatMoney(refund.refundedTax, business?.currency)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
