// Pure report math over journal lines. Used by tests to check that the GL,
// trial balance, P&L and balance sheet agree. It does not read the database.
// Account class comes from the standard chart's numbering (1xxx asset,
// 2xxx liability, 3xxx equity, 4xxx income, 5xxx+ expense).
import { toMinor, fromMinor } from "./postingCore.mjs";

export function accountClass(code) {
  const first = String(code)[0];
  return { "1": "ASSET", "2": "LIABILITY", "3": "EQUITY", "4": "INCOME" }[first] ?? "EXPENSE";
}

/** Sum signed minor units per account. Debit-positive. */
export function balances(lines) {
  const byAccount = new Map();
  for (const l of lines) {
    const minor = toMinor(l.amount, `amount for ${l.account}`);
    const signed = l.side === "debit" ? minor : -minor;
    byAccount.set(l.account, (byAccount.get(l.account) ?? 0n) + signed);
  }
  return byAccount;
}

/** Trial balance: debit and credit totals must be equal. */
export function trialBalance(lines) {
  let debit = 0n;
  let credit = 0n;
  const rows = [];
  for (const [account, net] of [...balances(lines).entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (net === 0n) continue;
    rows.push({ account, debit: fromMinor(net > 0n ? net : 0n), credit: fromMinor(net < 0n ? -net : 0n) });
    if (net > 0n) debit += net;
    else credit += -net;
  }
  return { rows, debitTotal: fromMinor(debit), creditTotal: fromMinor(credit), balanced: debit === credit };
}

/** Profit and loss: income minus expenses. Positive = profit. */
export function profitAndLoss(lines) {
  let income = 0n;
  let expense = 0n;
  for (const [account, net] of balances(lines).entries()) {
    const cls = accountClass(account);
    if (cls === "INCOME") income += -net;
    if (cls === "EXPENSE") expense += net;
  }
  return { income: fromMinor(income), expense: fromMinor(expense), netIncome: fromMinor(income - expense) };
}

/** Balance sheet: assets = liabilities + equity + current-period net income. */
export function balanceSheet(lines) {
  let assets = 0n;
  let liabilities = 0n;
  let equity = 0n;
  for (const [account, net] of balances(lines).entries()) {
    const cls = accountClass(account);
    if (cls === "ASSET") assets += net;
    if (cls === "LIABILITY") liabilities += -net;
    if (cls === "EQUITY") equity += -net;
  }
  const pl = profitAndLoss(lines);
  const netIncome = toMinor(pl.netIncome);
  return {
    assets: fromMinor(assets),
    liabilities: fromMinor(liabilities),
    equity: fromMinor(equity),
    netIncome: pl.netIncome,
    balances: assets === liabilities + equity + netIncome,
  };
}
