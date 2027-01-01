"use client";

/**
 * Payroll-ready time register (Shifts page).
 *
 * Hours come from CLOSED cashier shifts in the selected period, alongside
 * sales handled, refunds and tips per cashier. Aide deliberately does not
 * calculate salaries or payslips — rates and statutory deductions stay in
 * your payroll process. Export this register (CSV) for your accountant or
 * payroll provider; Team role templates control who can see what.
 */

import { useCallback, useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { buildFinancialCsv } from "@/lib/kenyaLocalization.mjs";
import type { PayrollRow, PayrollTotals } from "@/lib/payrollCore.mjs";

interface PayrollResponse {
  period: { from: string; to: string };
  currency: string;
  rows: PayrollRow[];
  totals: PayrollTotals;
}

export default function PayrollSummaryPanel() {
  const now = new Date();
  const [fromDate, setFromDate] = useState(() =>
    new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().split("T")[0]
  );
  const [toDate, setToDate] = useState(() => now.toISOString().split("T")[0]);
  const [data, setData] = useState<PayrollResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/payroll?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error(res.status === 403 ? "Your role cannot view payroll data." : `Payroll summary failed (${res.status}).`);
      setData((await res.json()) as PayrollResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the payroll register.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = () => {
    if (!data || data.rows.length === 0) return;
    const csv = buildFinancialCsv(
      data.rows.map((r) => ({
        cashier: r.name,
        shifts: r.shiftCount,
        closedShifts: r.closedCount,
        openShifts: r.openCount,
        hours: r.hours,
        salesHandled: r.salesHandled,
        refundsHandled: r.refundsHandled,
        tips: r.tips,
        cashDifference: r.cashDifference,
      })),
      [
        { key: "cashier", label: "Cashier" },
        { key: "shifts", label: "Shifts" },
        { key: "closedShifts", label: "Closed shifts" },
        { key: "openShifts", label: "Open shifts" },
        { key: "hours", label: "Hours (closed shifts)" },
        { key: "salesHandled", label: "Sales handled" },
        { key: "refundsHandled", label: "Refunds handled" },
        { key: "tips", label: "Tips" },
        { key: "cashDifference", label: "Cash difference" },
      ]
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aide-payroll-time-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currency = data?.currency;

  return (
    <section className="mt-10">
      <div className="flex items-end justify-between flex-wrap gap-3 mb-3">
        <div>
          <h2 className="np-kicker">Payroll &amp; time tracking</h2>
          <p className="font-display text-sm text-secondary mt-1 max-w-2xl">
            Hours from closed cashier shifts, with sales, refunds and tips per person.
            Aide tracks the time — salary rates, PAYE/NSSF/SHA and payslips stay in
            your payroll process. Export this register for your accountant or payroll provider.
          </p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!data || data.rows.length === 0} className="np-btn">
          Export register CSV
        </button>
      </div>

      <div className="dash-page-panel flex items-end gap-6 flex-wrap mb-4">
        <div>
          <label className="np-kicker" htmlFor="payroll-from">From</label>
          <input
            id="payroll-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 border border-rule bg-ground text-ink font-display text-control focus:outline-none mt-1"
          />
        </div>
        <div>
          <label className="np-kicker" htmlFor="payroll-to">To</label>
          <input
            id="payroll-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 border border-rule bg-ground text-ink font-display text-control focus:outline-none mt-1"
          />
        </div>
        <button onClick={load} disabled={loading} className="np-btn">
          {loading ? "Loading…" : "Refresh"}
        </button>
        {data && (
          <span className="text-xs font-display text-secondary">
            {data.totals.cashierCount} cashier(s) · {data.totals.shiftCount} shift(s) · {data.totals.hours}h closed-shift time
          </span>
        )}
      </div>

      {error && (
        <p className="border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">{error}</p>
      )}

      <div className="dash-page-panel dash-page-panel--flush overflow-x-auto">
        <table className="w-full font-display text-sm">
          <thead>
            <tr className="border-b border-rule text-left text-xs uppercase tracking-wider text-secondary">
              <th className="p-3">Cashier</th>
              <th className="p-3 text-right">Shifts</th>
              <th className="p-3 text-right">Hours</th>
              <th className="p-3 text-right">Sales handled</th>
              <th className="p-3 text-right">Refunds</th>
              <th className="p-3 text-right">Tips</th>
              <th className="p-3 text-right">Cash diff.</th>
            </tr>
          </thead>
          <tbody>
            {data && data.rows.length === 0 && !loading && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-secondary">
                  No shifts in this period yet.
                </td>
              </tr>
            )}
            {(data?.rows || []).map((row) => (
              <tr key={row.cashierId} className="border-b border-rule/50">
                <td className="p-3 text-ink font-black">
                  {row.name}
                  {row.openCount > 0 && (
                    <span className="ml-2 text-xs font-black uppercase tracking-wider text-accent">
                      {row.openCount} open
                    </span>
                  )}
                </td>
                <td className="p-3 text-right font-mono text-ink">{row.shiftCount}</td>
                <td className="p-3 text-right font-mono text-ink">{row.hours}</td>
                <td className="p-3 text-right font-mono text-ink">{formatMoney(row.salesHandled, currency)}</td>
                <td className="p-3 text-right font-mono text-ink">{formatMoney(row.refundsHandled, currency)}</td>
                <td className="p-3 text-right font-mono text-ink">{formatMoney(row.tips, currency)}</td>
                <td className={`p-3 text-right font-mono ${row.cashDifference < 0 ? "text-accent font-black" : "text-ink"}`}>
                  {formatMoney(row.cashDifference, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs font-display text-secondary">
        Hours count closed shifts only. Pair this register with Team role templates
        (Settings → Team &amp; Access) so each person only sees the data their job needs.
      </p>
    </section>
  );
}
