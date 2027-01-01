// Type declarations for the framework-free JS module src/lib/bankReconciliation.mjs

export interface StatementRow {
  index: number;
  date: string;
  description: string;
  reference: string;
  amountIn: number;
  amountOut: number;
  balance: number | null;
  categoryKey: string;
  categoryLabel: string;
}

export interface RowMatch {
  candidateId: string | null;
  candidateDate: string;
  score: number;
  dateDiffDays: number;
}

export type ReconciledRow = StatementRow & { match: RowMatch | null };

export interface CategoryTotal {
  key: string;
  label: string;
  count: number;
  totalIn: number;
  totalOut: number;
  net: number;
}

export interface StatementSummary {
  count: number;
  totalIn: number;
  totalOut: number;
  net: number;
  duplicateCount: number;
  duplicates: { index: number; duplicateOf: number }[];
  openingBalance: number | null;
  closingBalance: number | null;
  balanceOk: boolean;
  balanceMismatches: { index: number; expected: number; actual: number }[];
  byCategory: CategoryTotal[];
}

export interface ReconcileCandidate {
  id?: string | null;
  date?: string | null;
  description?: string | null;
  reference?: string | null;
  amount: number;
}

export function parseCsvText(text: string): string[][];

export function parseAmountToCents(
  raw: string | number | null | undefined
): { cents: number; drCrKind: "DR" | "CR" | null } | null;

export function parseStatementDate(raw: string | null | undefined): string | null;

export function categorizeStatementRow(input: {
  description?: string;
  reference?: string;
  amountIn?: number;
}): { key: string; label: string };

export function statementRowKey(row: StatementRow): string;

export function parseBankStatementCsv(text: string): {
  rows: StatementRow[];
  errors: string[];
  summary: StatementSummary | null;
};

export function summarizeRows(rows: StatementRow[]): StatementSummary;

export function reconcileRows(
  rows: StatementRow[],
  candidates?: ReconcileCandidate[],
  options?: { windowDays?: number }
): {
  rows: ReconciledRow[];
  summary: {
    matchedCount: number;
    unmatchedCreditCount: number;
    creditCount: number;
    matchedTotal: number;
    unusedCandidateCount: number;
  };
};

export function rowsToCsv(rows: ReconciledRow[]): string;

export const bankReconciliation: Readonly<{
  parseCsvText: typeof parseCsvText;
  parseAmountToCents: typeof parseAmountToCents;
  parseStatementDate: typeof parseStatementDate;
  categorizeStatementRow: typeof categorizeStatementRow;
  statementRowKey: typeof statementRowKey;
  parseBankStatementCsv: typeof parseBankStatementCsv;
  summarizeRows: typeof summarizeRows;
  reconcileRows: typeof reconcileRows;
  rowsToCsv: typeof rowsToCsv;
}>;
