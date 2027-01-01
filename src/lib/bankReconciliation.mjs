// Bank / mobile-money statement import and reconciliation (pure core).
//
// QuickBooks-style "connected accounts" feeds are not available for Kenyan
// bank accounts from Aide, so the intelligent equivalent is: import the CSV
// statement your bank or M-Pesa provides, then let Aide do the tedious
// parts — normalising formats, flagging duplicates, categorising rows,
// verifying the running balance, and matching credits to recorded sales.
//
// Everything here is pure and stateless (no DB writes): the caller decides
// what to persist or export. Money is handled in integer cents internally
// and returned as numbers in major units (KES) rounded to 2dp.

const HEADER_ALIASES = {
  date: ["date", "transactiondate", "valuedate", "postingdate", "transdate"],
  description: [
    "description", "narrative", "particulars", "details", "transactiondetails",
    "narration", "memo", "transactiondescription", "remarks",
  ],
  debit: ["debit", "debitamount", "withdrawal", "withdrawals", "moneyout", "paidout", "out"],
  credit: ["credit", "creditamount", "deposit", "deposits", "moneyin", "paidin", "in"],
  amount: ["amount", "transactionamount", "value", "amt"],
  balance: ["balance", "runningbalance", "balanceafter", "closingbalance", "balamt"],
  reference: [
    "reference", "ref", "referencenumber", "transactionid", "code", "receiptnumber",
    "chequeno", "checkno", "transactioncode", "id",
  ],
};

const ALIAS_TO_KEY = new Map();
for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
  for (const alias of aliases) ALIAS_TO_KEY.set(alias, key);
}

export function parseCsvText(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = String(text ?? "").replace(/^\uFEFF/, "");

  const pushField = () => { row.push(field); field = ""; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\n") {
      pushRow();
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

function headerKey(cell) {
  const norm = String(cell ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALIAS_TO_KEY.get(norm) ?? null;
}

/** Parse "1,234.56", "KES 500", "(300.00)", "500 DR" style amounts to cents. */
export function parseAmountToCents(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  const drCr = s.match(/\b(DR|CR)\s*$/i);
  let drCrKind = null;
  if (drCr) { drCrKind = drCr[1].toUpperCase(); s = s.slice(0, drCr.index); }
  s = s.replace(/KES|KSH|KSh/gi, "").replace(/[, ]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("-")) { negative = true; s = s.slice(1); }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return { cents: negative ? -cents : cents, drCrKind };
}

/**
 * Parse a statement date to YYYY-MM-DD.
 * Accepts ISO (YYYY-MM-DD), DD/MM/YYYY (Kenyan bank format, tried first),
 * DD-MM-YYYY, and YYYY/MM/DD. Returns null when unparseable/impossible.
 */
export function parseStatementDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim().split(" ")[0];
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y, m, d;
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
  else {
    const slash = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (!slash) return null;
    let a = +slash[1], b = +slash[2];
    y = +slash[3];
    // Kenya writes dates day-first. Only fall back to month-first when
    // day-first is impossible (a > 12 cannot be a month anyway).
    if (a > 12 && b <= 12) { d = a; m = b; }
    else if (b > 12 && a <= 12) { m = a; d = b; }
    else { d = a; m = b; }
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const CATEGORY_RULES = [
  { key: "SALARIES", label: "Salaries & wages", test: /\b(salary|salaries|wages|payroll|net pay|staff pay)\b/i },
  { key: "TAX_STATUTORY", label: "Tax & statutory (KRA/PAYE/VAT/NSSF/SHA)", test: /\b(paye|k r a|kenya revenue|vat\b.*(pay|remit)|tax|nssf|nhif|sha\b|housing levy)\b/i },
  { key: "BANK_CHARGES", label: "Bank charges & fees", test: /\b(bank charge|ledger fee|account maintenance|withdrawal charge|excise duty|annual fee|card fee)\b/i },
  { key: "UTILITIES", label: "Utilities", test: /\b(kplc|kenya power|electricity|water bill|nairobi water|astrol|petrol|fuel)\b/i },
  { key: "RENT", label: "Rent", test: /\brent\b/i },
  { key: "COMMUNICATIONS", label: "Communications (airtime/data)", test: /\b(airtime|data bundle|safaricom.*(airtime|data)|telkom|airtel.*(airtime|data))\b/i },
  { key: "LOAN", label: "Loans & financing", test: /\b(loan|financing|mortgage|fuliza|overdraft)\b/i },
  { key: "SUPPLIER_PAYMENT", label: "Supplier payments", test: /\b(supplier|wholesale|distributor)\b/i },
  { key: "TRANSFER", label: "Transfer (own account)", test: /\b(own account|internal transfer|transfer to self|standing order to self)\b/i },
  { key: "INTEREST_INCOME", label: "Interest income", test: /\binterest (received|earned|credit)\b/i },
];

export function categorizeStatementRow({ description = "", reference = "", amountIn = 0 } = {}) {
  const text = `${description} ${reference}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.test.test(text)) return { key: rule.key, label: rule.label };
  }
  if (amountIn > 0) {
    if (/\b(sale|sales|invoice payment|payment received|received from|sales revenue)\b/i.test(text)) {
      return { key: "SALES_INCOME", label: "Sales income" };
    }
    return { key: "OTHER_INCOME", label: "Other income (uncategorised)" };
  }
  return { key: "OTHER_EXPENSE", label: "Other expense (uncategorised)" };
}

function toCents(n) { return Math.round(Number(n || 0) * 100); }
function fromCents(c) { return Math.round(c) / 100; }

function normText(s) {
  return String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function statementRowKey(row) {
  return [
    row.date ?? "",
    row.amountInCents ?? toCents(row.amountIn),
    row.amountOutCents ?? toCents(row.amountOut),
    normText(row.reference),
    normText(row.description),
  ].join("|");
}

/**
 * Parse a bank / M-Pesa CSV statement.
 * Returns { rows, errors, summary } — rows keep file order (chronological
 * statements are expected in order; balance continuity relies on it).
 * Row shape: { index, date, description, reference, amountIn, amountOut,
 *              balance|null, categoryKey, categoryLabel }
 */
export function parseBankStatementCsv(text) {
  const errors = [];
  const table = parseCsvText(text);
  if (table.length === 0) return { rows: [], errors: ["The file is empty."], summary: null };

  let headerIdx = -1;
  let columns = null;
  for (let i = 0; i < table.length; i++) {
    const map = {};
    table[i].forEach((cell, col) => {
      const key = headerKey(cell);
      if (key && !(key in map)) map[key] = col;
    });
    const recognised = Object.keys(map).length;
    if (recognised >= 2 && map.date !== undefined && (map.amount !== undefined || map.debit !== undefined || map.credit !== undefined)) {
      headerIdx = i;
      columns = map;
      break;
    }
  }
  if (headerIdx === -1) {
    return {
      rows: [],
      errors: ["Could not find a header row. Expected columns like Date, Description, Debit/Credit or Amount, Balance."],
      summary: null,
    };
  }

  const rows = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const cells = table[i];
    const get = (key) => (columns[key] !== undefined ? String(cells[columns[key]] ?? "") : "");
    const date = parseStatementDate(get("date"));
    const description = get("description").trim() || "(no description)";
    const reference = get("reference").trim();

    let amountInCents = 0;
    let amountOutCents = 0;
    const debit = parseAmountToCents(get("debit"));
    const credit = parseAmountToCents(get("credit"));
    const amount = parseAmountToCents(get("amount"));

    if (debit && debit.cents > 0) amountOutCents = Math.abs(debit.cents);
    if (credit && credit.cents > 0) amountInCents = Math.abs(credit.cents);
    if (amount) {
      if (amount.drCrKind === "DR") amountOutCents = Math.abs(amount.cents);
      else if (amount.drCrKind === "CR") amountInCents = Math.abs(amount.cents);
      else if (amount.cents < 0) amountOutCents = Math.abs(amount.cents);
      else if (amount.cents > 0) amountInCents = Math.abs(amount.cents);
    }
    if (amountInCents === 0 && amountOutCents === 0) {
      if (date === null) continue; // blank/footer line, not a transaction
      errors.push(`Row ${i + 1}: no recognisable amount — skipped.`);
      continue;
    }
    if (date === null) {
      errors.push(`Row ${i + 1}: could not parse date "${get("date")}" — skipped.`);
      continue;
    }

    let balance = null;
    const bal = parseAmountToCents(get("balance"));
    if (bal) balance = fromCents(bal.cents);

    const amountIn = fromCents(amountInCents);
    const category = categorizeStatementRow({ description, reference, amountIn });
    rows.push({
      index: rows.length,
      date,
      description,
      reference,
      amountIn,
      amountOut: fromCents(amountOutCents),
      balance,
      categoryKey: category.key,
      categoryLabel: category.label,
    });
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push("No transactions were recognised in this statement.");
  }
  return { rows, errors, summary: summarizeRows(rows) };
}

export function summarizeRows(rows = []) {
  let totalInCents = 0;
  let totalOutCents = 0;
  const seen = new Map();
  const byCategory = new Map();
  const duplicates = [];

  rows.forEach((row, idx) => {
    const inC = toCents(row.amountIn);
    const outC = toCents(row.amountOut);
    totalInCents += inC;
    totalOutCents += outC;

    const key = statementRowKey(row);
    if (seen.has(key)) duplicates.push({ index: idx, duplicateOf: seen.get(key) });
    else seen.set(key, idx);

    const catKey = row.categoryKey || "OTHER";
    const entry = byCategory.get(catKey) || {
      key: catKey,
      label: row.categoryLabel || catKey,
      count: 0, inCents: 0, outCents: 0,
    };
    entry.count += 1;
    entry.inCents += inC;
    entry.outCents += outC;
    byCategory.set(catKey, entry);
  });

  // Running-balance continuity: each stated balance should equal the
  // previous stated balance plus this row's in-minus-out.
  let openingBalance = null;
  let closingBalance = null;
  const balanceMismatches = [];
  let prevBalanceCents = null;
  for (const row of rows) {
    if (row.balance === null || row.balance === undefined) continue;
    const balCents = toCents(row.balance);
    if (prevBalanceCents === null) {
      openingBalance = fromCents(balCents - toCents(row.amountIn) + toCents(row.amountOut));
    } else {
      const expected = prevBalanceCents + toCents(row.amountIn) - toCents(row.amountOut);
      if (expected !== balCents) {
        balanceMismatches.push({
          index: row.index,
          expected: fromCents(expected),
          actual: fromCents(balCents),
        });
      }
    }
    prevBalanceCents = balCents;
    closingBalance = fromCents(balCents);
  }
  return {
    count: rows.length,
    totalIn: fromCents(totalInCents),
    totalOut: fromCents(totalOutCents),
    net: fromCents(totalInCents - totalOutCents),
    duplicateCount: duplicates.length,
    duplicates,
    openingBalance,
    closingBalance,
    balanceOk: balanceMismatches.length === 0,
    balanceMismatches,
    byCategory: [...byCategory.values()]
      .map((e) => ({
        key: e.key,
        label: e.label,
        count: e.count,
        totalIn: fromCents(e.inCents),
        totalOut: fromCents(e.outCents),
        net: fromCents(e.inCents - e.outCents),
      }))
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net)),
  };
}

function dateToDayNumber(iso) {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 86400000) : null;
}

/**
 * Match statement credits to candidate transactions (e.g. Aide sales).
 * A match requires the exact amount (to the cent) within `windowDays`;
 * reference/description overlap then picks the best candidate. Each
 * candidate is used at most once. Returns rows enriched with `match`.
 */
export function reconcileRows(rows = [], candidates = [], { windowDays = 3 } = {}) {
  const pool = candidates
    .map((c) => ({
      id: c.id ?? null,
      date: c.date ? parseStatementDate(c.date) ?? c.date : null,
      amountCents: toCents(c.amount),
      text: normText(`${c.description ?? ""} ${c.reference ?? ""}`),
      used: false,
    }))
    .filter((c) => c.amountCents > 0 && c.date);

  const enriched = rows.map((row) => ({ ...row, match: null }));
  let matchedTotalCents = 0;

  for (const row of enriched) {
    const inCents = toCents(row.amountIn);
    if (inCents <= 0) continue;
    const rowDay = dateToDayNumber(row.date);
    const rowText = normText(`${row.description} ${row.reference}`);
    let best = null;
    let bestScore = -1;

    for (const cand of pool) {
      if (cand.used || cand.amountCents !== inCents) continue;
      const candDay = dateToDayNumber(cand.date);
      const diff = Math.abs(candDay - rowDay);
      if (!Number.isFinite(diff) || diff > windowDays) continue;
      let score = 100 - diff * 10;
      if (cand.text && rowText.includes(cand.text)) score += 50;
      else if (cand.text) {
        const candTokens = cand.text.split(" ").filter((t) => t.length > 2);
        const overlap = candTokens.filter((t) => rowText.includes(t)).length;
        score += overlap * 5;
      }
      if (row.reference && cand.text.includes(normText(row.reference))) score += 50;
      if (score > bestScore) { best = cand; bestScore = score; }
    }

    if (best) {
      best.used = true;
      row.match = {
        candidateId: best.id,
        candidateDate: best.date,
        score: bestScore,
        dateDiffDays: Math.abs(dateToDayNumber(best.date) - rowDay),
      };
      matchedTotalCents += inCents;
    }
  }

  const matched = enriched.filter((r) => r.match).length;
  const creditRows = enriched.filter((r) => toCents(r.amountIn) > 0);
  return {
    rows: enriched,
    summary: {
      matchedCount: matched,
      unmatchedCreditCount: creditRows.length - matched,
      creditCount: creditRows.length,
      matchedTotal: fromCents(matchedTotalCents),
      unusedCandidateCount: pool.filter((c) => !c.used).length,
    },
  };
}

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Export reconciled rows as CSV text (statement order preserved). */
export function rowsToCsv(rows = []) {
  const header = ["Date", "Description", "Reference", "Money in", "Money out", "Balance", "Category", "Matched", "Match date"];
  const lines = rows.map((r) => [
    r.date,
    r.description,
    r.reference,
    r.amountIn ? Number(r.amountIn).toFixed(2) : "",
    r.amountOut ? Number(r.amountOut).toFixed(2) : "",
    r.balance === null || r.balance === undefined ? "" : Number(r.balance).toFixed(2),
    r.categoryLabel ?? r.categoryKey ?? "",
    r.match ? "Yes" : "",
    r.match ? r.match.candidateDate : "",
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\n");
}

export const bankReconciliation = Object.freeze({
  parseCsvText,
  parseAmountToCents,
  parseStatementDate,
  categorizeStatementRow,
  statementRowKey,
  parseBankStatementCsv,
  summarizeRows,
  reconcileRows,
  rowsToCsv,
});
