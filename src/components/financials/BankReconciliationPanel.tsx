"use client";

/**
 * Bank / mobile-money statement reconciliation (Financials → Bank Rec).
 *
 * Stateless by design: the statement CSV never leaves the browser except
 * for the sales fetch that matching runs against. Aide parses Kenyan bank
 * and M-Pesa statement formats, flags duplicates, auto-categorises rows,
 * verifies the running balance, and matches credits to recorded sales by
 * exact amount + date (see bankReconciliation.mjs for the pure logic).
 * Export the reconciled CSV for your accountant or import it into your
 * bookkeeping system — nothing here posts journals automatically.
 */

import { useState } from "react";
import { formatMoney } from "@/lib/format";
import {
  parseBankStatementCsv,
  reconcileRows,
  rowsToCsv,
  type ReconciledRow,
  type StatementRow,
} from "@/lib/bankReconciliation.mjs";

interface ParseResult {
  rows: StatementRow[];
  errors: string[];
  summary: ReturnType<typeof parseBankStatementCsv>["summary"];
}

export default function BankReconciliationPanel({ currency }: { currency?: string }) {
  const [pasteText, setPasteText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [reconciled, setReconciled] = useState<ReconciledRow[] | null>(null);
  const [matchSummary, setMatchSummary] = useState<ReturnType<typeof reconcileRows>["summary"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  const runParse = (text: string, sourceName?: string) => {
    const parsed = parseBankStatementCsv(text);
    setResult(parsed);
    setReconciled(null);
    setMatchSummary(null);
    setMatchError(null);
    setFileName(sourceName ?? null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    runParse(await file.text(), file.name);
  };

  const matchAgainstSales = async () => {
    if (!result || result.rows.length === 0) return;
    setBusy(true);
    setMatchError(null);
    try {
      const res = await fetch("/api/sales?limit=200", { cache: "no-store" });
      if (!res.ok) throw new Error(`Sales lookup failed (${res.status}).`);
      const data = await res.json();
      const candidates = (data.sales || []).map((s: any) => ({
        id: s.id,
        date: s.createdAt,
        description: [
          ...(Array.isArray(s.items) ? s.items.map((i: any) => i.name) : []),
          s.paymentMethod,
        ].filter(Boolean).join(" "),
        amount: Number(s.paid) > 0 ? Number(s.paid) : Number(s.total),
      }));
      const outcome = reconcileRows(result.rows, candidates, { windowDays: 3 });
      setReconciled(outcome.rows);
      setMatchSummary(outcome.summary);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : "Matching failed.");
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const rows = reconciled ?? result?.rows;
    if (!rows || rows.length === 0) return;
    const csv = rowsToCsv(rows as ReconciledRow[]);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aide-bank-reconciliation.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayRows: ReconciledRow[] =
    reconciled ?? (result?.rows.map((r) => ({ ...r, match: null })) || []);

  return (
    <div className="dash-page-panel space-y-6">
      <div>
        <h2 className="font-display text-lg font-black text-ink">Import a bank or M-Pesa statement</h2>
        <p className="font-display text-sm text-secondary mt-1">
          Upload the CSV your bank or M-Pesa provides. Aide recognises Kenyan bank
          and mobile-money formats, detects duplicates, categorises transactions,
          checks the running balance, and can match credits to your recorded sales.
          The file is processed in your browser — nothing is uploaded or posted to
          the ledger automatically.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="np-kicker" htmlFor="bank-statement-file">Statement CSV file</label>
          <input
            id="bank-statement-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => onFile(e.target.files?.[0])}
            className="mt-1 block font-display text-sm text-ink"
          />
        </div>
        <button
          type="button"
          onClick={matchAgainstSales}
          disabled={!result || result.rows.length === 0 || busy}
          className="np-btn np-btn--accent"
        >
          {busy ? "Matching…" : "Match credits to Aide sales"}
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={displayRows.length === 0}
          className="np-btn"
        >
          Export reconciled CSV
        </button>
      </div>

      <div>
        <label className="np-kicker" htmlFor="bank-statement-paste">…or paste statement CSV</label>
        <textarea
          id="bank-statement-paste"
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          rows={4}
          placeholder={"Date,Description,Debit,Credit,Balance,Reference\n02/01/2027,Payment from customer,,15000.00,115000.00,QH7X…"}
          className="mt-1 w-full px-3 py-2 border border-rule bg-ground text-ink font-mono text-xs focus:outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={() => runParse(pasteText)}
          disabled={!pasteText.trim()}
          className="np-btn mt-2"
        >
          Import pasted statement
        </button>
      </div>

      {matchError && (
        <p className="border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">{matchError}</p>
      )}
      {result && result.errors.length > 0 && (
        <div className="border border-rule p-3 text-sm text-secondary" role="alert">
          {result.errors.slice(0, 5).map((e, i) => <p key={i}>{e}</p>)}
        </div>
      )}

      {result?.summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-display text-sm">
            <div className="border border-rule p-3">
              <p className="np-kicker">Transactions</p>
              <p className="font-black text-ink">{result.summary.count}</p>
              <p className="text-xs text-secondary">{fileName ?? "pasted statement"}</p>
            </div>
            <div className="border border-rule p-3">
              <p className="np-kicker">Money in / out</p>
              <p className="font-black text-ink">{formatMoney(result.summary.totalIn, currency)}</p>
              <p className="text-xs text-secondary">Out: {formatMoney(result.summary.totalOut, currency)}</p>
            </div>
            <div className="border border-rule p-3">
              <p className="np-kicker">Duplicates</p>
              <p className="font-black text-ink">{result.summary.duplicateCount}</p>
              <p className="text-xs text-secondary">exact re-imports flagged</p>
            </div>
            <div className="border border-rule p-3">
              <p className="np-kicker">Balance check</p>
              <p className="font-black text-ink">{result.summary.balanceOk ? "Balanced" : `${result.summary.balanceMismatches.length} break(s)`}</p>
              <p className="text-xs text-secondary">
                {result.summary.openingBalance !== null
                  ? `${formatMoney(result.summary.openingBalance, currency)} → ${formatMoney(result.summary.closingBalance ?? 0, currency)}`
                  : "no balances in file"}
              </p>
            </div>
          </div>

          {matchSummary && (
            <p className="border border-rule bg-ground p-3 font-display text-sm text-secondary" role="status">
              Matched <span className="font-black text-ink">{matchSummary.matchedCount}</span> of{" "}
              {matchSummary.creditCount} credits ({formatMoney(matchSummary.matchedTotal, currency)}) against
              your {matchSummary.matchedCount + matchSummary.unusedCandidateCount} most recent sales
              (exact amount, within 3 days). {matchSummary.unmatchedCreditCount} credit(s) still unmatched —
              check the category column and the rows marked “No match”.
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full font-display text-sm">
              <thead>
                <tr className="border-b border-rule text-left text-xs uppercase tracking-wider text-secondary">
                  <th className="p-2">Date</th>
                  <th className="p-2">Description</th>
                  <th className="p-2 text-right">In</th>
                  <th className="p-2 text-right">Out</th>
                  <th className="p-2">Category</th>
                  <th className="p-2">Match</th>
                </tr>
              </thead>
              <tbody>
                {displayRows.map((row) => (
                  <tr key={row.index} className="border-b border-rule/50">
                    <td className="p-2 whitespace-nowrap text-ink">{row.date}</td>
                    <td className="p-2 text-ink">
                      {row.description}
                      {row.reference ? <span className="text-secondary"> · {row.reference}</span> : null}
                    </td>
                    <td className="p-2 text-right font-mono text-ink">{row.amountIn ? formatMoney(row.amountIn, currency) : ""}</td>
                    <td className="p-2 text-right font-mono text-ink">{row.amountOut ? formatMoney(row.amountOut, currency) : ""}</td>
                    <td className="p-2 text-secondary">{row.categoryLabel}</td>
                    <td className="p-2 text-secondary">
                      {row.amountIn > 0
                        ? (row.match ? <span className="font-black text-success">Matched</span> : reconciled ? "No match" : "—")
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.summary.byCategory.length > 0 && (
            <div>
              <h3 className="np-kicker mb-2">Auto-categorised totals</h3>
              <div className="flex flex-wrap gap-2">
                {result.summary.byCategory.map((c) => (
                  <span key={c.key} className="dash-status-pill">
                    {c.label}: {formatMoney(c.net, currency)} ({c.count})
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-secondary">
                Categories are suggestions from the narration (salary, KRA, utilities, bank charges…) —
                review before posting anything to your ledger.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
