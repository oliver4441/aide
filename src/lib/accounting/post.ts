import { Prisma, JournalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  CORE_ACCOUNT_CODES,
  assertBalanced,
  buildSalePostingLines,
  nairobiPeriod,
  postingKeys,
} from "./postingCore.mjs";

/**
 * Raised when a business transaction cannot be recorded in the ledger. Callers
 * that post inside their own transaction let this propagate so the business
 * record rolls back with it: a completed transaction never exists without its
 * accounting entries.
 */
export class AccountingPostingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountingPostingError";
  }
}

/**
 * AIDE-05: Central posting engine for double-entry accounting.
 *
 * Design rules:
 * 1. Debits must equal credits — unbalanced entries are rejected.
 * 2. Each line is either a debit or a credit (never both on the same line).
 * 3. Journal entries are immutable once POSTED.
 * 4. All monetary values use Decimal(19,4) — no floats.
 * 5. Closed/locked accounting periods reject new postings.
 */

export interface Posting {
  /** Account code or ID */
  account: string;
  /** Amount on this side */
  amount: number | string | Prisma.Decimal;
  /** Which side of the entry */
  side: "debit" | "credit";
  /** Optional description for the line */
  description?: string;
}

export interface PostEntryInput {
  businessId: string;
  description: string;
  sourceType: string;
  sourceId?: string;
  postings: Posting[];
  date?: Date;
  tx?: Prisma.TransactionClient;
  /**
   * Unique key for this posting (e.g. "sale:<id>"). A replay with the same key
   * returns the original entry instead of creating a duplicate.
   */
  idempotencyKey?: string;
  /** Business date when it differs from the posting date (closed-period routing). */
  eventDate?: Date;
  /** Why the entry is outside its event period, e.g. OFFLINE_SALE_CLOSED_PERIOD. */
  reasonCode?: string;
}

async function generateEntryNumber(
  db: Prisma.TransactionClient | typeof prisma,
  businessId: string
): Promise<string> {
  const latest = await db.journalEntry.findFirst({
    where: { businessId },
    orderBy: { entryNumber: "desc" },
    select: { entryNumber: true },
  });
  const match = latest?.entryNumber.match(/JE-(\d+)/);
  const nextSeq = match ? parseInt(match[1], 10) + 1 : 1;
  return `JE-${String(nextSeq).padStart(6, "0")}`;
}

/**
 * Post a balanced journal entry. Throws if debits !== credits or period is closed/locked.
 */
export async function postEntry(input: PostEntryInput): Promise<{
  entryId: string;
  entryNumber: string;
}> {
  const { businessId, description, sourceType, sourceId, postings, date, tx, idempotencyKey, eventDate, reasonCode } = input;

  if (postings.length === 0) {
    throw new Error("At least one posting is required");
  }

  const entryDate = date || new Date();

  const run = async (db: Prisma.TransactionClient | typeof prisma) => {
    // Serialise postings per business: entry numbers stay gap-free and unique,
    // and idempotency checks cannot race. Released automatically at commit.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${businessId}))`;

    if (idempotencyKey) {
      const existing = await db.journalEntry.findUnique({
        where: { idempotencyKey },
        select: { id: true, entryNumber: true, businessId: true },
      });
      if (existing) {
        if (existing.businessId !== businessId) {
          throw new Error("Posting idempotency key conflict");
        }
        return { entryId: existing.id, entryNumber: existing.entryNumber };
      }
    }

    // Reject posting into closed or locked accounting periods. Periods are keyed
    // on the Nairobi calendar, not UTC (see nairobiPeriod).
    const { year, month } = nairobiPeriod(entryDate);
    const period = await db.accountingPeriod.findUnique({
      where: {
        businessId_year_month: { businessId, year, month },
      },
      select: { status: true, label: true },
    });
    if (period && period.status !== "OPEN") {
      throw new Error(`Cannot post to ${period.status.toLowerCase()} accounting period (${period.label})`);
    }

    const accountRefs = postings.map((p) => p.account);
    const accounts = await db.account.findMany({
      where: {
        businessId,
        OR: [{ code: { in: accountRefs } }, { id: { in: accountRefs } }],
        isActive: true,
      },
    });

    const accountMap = new Map<string, string>();
    for (const acc of accounts) {
      accountMap.set(acc.code, acc.id);
      accountMap.set(acc.id, acc.id);
    }

    for (const p of postings) {
      if (!accountMap.has(p.account)) {
        throw new Error(`Account not found: ${p.account}`);
      }
    }

    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);

    const lines = postings.map((p, idx) => {
      const amount = new Prisma.Decimal(p.amount);
      if (amount.lte(0)) {
        throw new Error(`Posting amount must be positive for account ${p.account}`);
      }
      if (p.side === "debit") {
        totalDebit = totalDebit.add(amount);
      } else {
        totalCredit = totalCredit.add(amount);
      }
      return {
        lineOrder: idx + 1,
        description: p.description,
        debit: p.side === "debit" ? amount : new Prisma.Decimal(0),
        credit: p.side === "credit" ? amount : new Prisma.Decimal(0),
        debitAccountId: p.side === "debit" ? accountMap.get(p.account) || null : null,
        creditAccountId: p.side === "credit" ? accountMap.get(p.account) || null : null,
      };
    });

    if (!totalDebit.eq(totalCredit)) {
      throw new Error(
        `Unbalanced entry: debits ${totalDebit.toString()} !== credits ${totalCredit.toString()}`
      );
    }
    // Independent exact-decimal check on the same postings.
    assertBalanced(postings.map((p) => ({ account: p.account, side: p.side, amount: String(p.amount) })));

    const entryNumber = await generateEntryNumber(db, businessId);

    const entry = await db.journalEntry.create({
      data: {
        businessId,
        entryNumber,
        description,
        sourceType,
        sourceId,
        idempotencyKey: idempotencyKey ?? null,
        date: entryDate,
        eventDate: eventDate ?? null,
        reasonCode: reasonCode ?? null,
        status: JournalStatus.POSTED,
        lines: {
          create: lines,
        },
      },
    });

    return {
      entryId: entry.id,
      entryNumber: entry.entryNumber,
    };
  };

  if (tx) return run(tx);
  return prisma.$transaction((t) => run(t));
}

/**
 * Ensure the accounts that sale postings depend on exist. Seeds the standard
 * chart when any are missing (this also covers older tenants whose chart
 * predates a code). Safe to call on every sale.
 */
export async function ensureCoreAccounts(businessId: string): Promise<void> {
  const found = await prisma.account.findMany({
    where: { businessId, code: { in: [...CORE_ACCOUNT_CODES] } },
    select: { code: true },
  });
  if (new Set(found.map((a) => a.code)).size < CORE_ACCOUNT_CODES.length) {
    await seedChartOfAccounts(businessId);
  }
}

/**
 * Post a sale to the general ledger. Pass `tx` to post inside the caller's
 * transaction so the sale and its journal entry commit or roll back together.
 * Replays for the same sale are no-ops (idempotent on `sale:<saleId>`).
 */
export async function postSale(input: {
  businessId: string;
  saleId: string;
  total: number | string | Prisma.Decimal;
  cost: number | string | Prisma.Decimal;
  tax: number | string | Prisma.Decimal;
  paymentMethod: string;
  date?: Date;
  eventDate?: Date;
  reasonCode?: string;
  tx?: Prisma.TransactionClient;
}): Promise<{ entryId: string; entryNumber: string }> {
  const db = input.tx ?? prisma;

  try {
    const accounts = await db.account.findMany({
      where: {
        businessId: input.businessId,
        code: { in: [...CORE_ACCOUNT_CODES] },
        isActive: true,
      },
      select: { code: true },
    });
    const availableCodes = new Set(accounts.map((a) => a.code));

    const lines = buildSalePostingLines({
      total: String(input.total),
      cost: String(input.cost),
      tax: String(input.tax),
      paymentMethod: input.paymentMethod,
      availableCodes,
    });

    return await postEntry({
      businessId: input.businessId,
      description: `Sale — ${input.saleId}`,
      sourceType: "sale",
      sourceId: input.saleId,
      idempotencyKey: postingKeys.sale(input.saleId),
      postings: lines.map((l) => ({
        account: l.account,
        amount: l.amount,
        side: l.side as "debit" | "credit",
        description: l.description,
      })),
      date: input.date,
      eventDate: input.eventDate,
      reasonCode: input.reasonCode,
      tx: input.tx,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new AccountingPostingError(`Sale ${input.saleId} could not be posted: ${message}`);
  }
}

/**
 * Atomically reverse a previously posted journal entry by creating a mirror entry.
 */
export async function reverseEntry(entryId: string): Promise<{
  entryId: string;
  entryNumber: string;
}> {
  return prisma.$transaction((tx) => reverseEntryInTx(tx, entryId));
}

/** Reverse inside the caller's transaction, so a reversal and its side effects commit together. */
export async function reverseEntryInTx(
  tx: Prisma.TransactionClient,
  entryId: string
): Promise<{ entryId: string; entryNumber: string }> {
  {
    const original = await tx.journalEntry.findUnique({
      where: { id: entryId },
      include: { lines: { orderBy: { lineOrder: "asc" } } },
    });

    if (!original) {
      throw new Error(`Journal entry not found: ${entryId}`);
    }

    if (original.status !== JournalStatus.POSTED) {
      throw new Error("Only POSTED entries can be reversed");
    }

    const claim = await tx.journalEntry.updateMany({
      where: { id: entryId, status: JournalStatus.POSTED },
      data: { status: JournalStatus.REVERSED },
    });
    if (claim.count === 0) {
      throw new Error("Entry is already reversed");
    }

    const reversedPostings: Posting[] = original.lines.map((line) => {
      const accountId = line.debitAccountId || line.creditAccountId;
      if (line.debit.gt(0)) {
        return {
          account: accountId!,
          amount: line.debit,
          side: "credit" as const,
          description: `Reversal: ${line.description || ""}`,
        };
      }
      return {
        account: accountId!,
        amount: line.credit,
        side: "debit" as const,
        description: `Reversal: ${line.description || ""}`,
      };
    });

    return postEntry({
      businessId: original.businessId,
      description: `Reversal of ${original.entryNumber}: ${original.description}`,
      sourceType: original.sourceType,
      sourceId: original.sourceId ?? undefined,
      postings: reversedPostings,
      tx,
      idempotencyKey: postingKeys.reversal(original.id),
    });
  }
}

/**
 * Get the current balance of an account (sum of debits - sum of credits)
 * across POSTED and REVERSED entries (excluding DRAFT).
 */
export async function getAccountBalance(businessId: string, account: string): Promise<{
  accountId: string;
  code: string;
  name: string;
  type: string;
  totalDebit: string;
  totalCredit: string;
  balance: string;
}> {
  const accountRecord = await prisma.account.findFirst({
    where: {
      businessId,
      OR: [{ code: account }, { id: account }],
    },
  });

  if (!accountRecord) {
    throw new Error(`Account not found: ${account}`);
  }

  const result = await prisma.journalLine.groupBy({
    by: ["debitAccountId", "creditAccountId"],
    _sum: {
      debit: true,
      credit: true,
    },
    where: {
      OR: [{ debitAccountId: accountRecord.id }, { creditAccountId: accountRecord.id }],
      entry: {
        businessId,
        status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
      },
    },
  });

  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);

  for (const row of result) {
    if (row._sum.debit) totalDebit = totalDebit.add(row._sum.debit);
    if (row._sum.credit) totalCredit = totalCredit.add(row._sum.credit);
  }

  return {
    accountId: accountRecord.id,
    code: accountRecord.code,
    name: accountRecord.name,
    type: accountRecord.type,
    totalDebit: totalDebit.toString(),
    totalCredit: totalCredit.toString(),
    balance: totalDebit.sub(totalCredit).toString(),
  };
}

/**
 * Seed the standard chart of accounts for a new business.
 */
export async function seedChartOfAccounts(businessId: string): Promise<number> {
  type StandardAccount = {
    code: string;
    name: string;
    type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
    subType: "CURRENT_ASSET" | "FIXED_ASSET" | "ACCOUNTS_RECEIVABLE" |
      "CURRENT_LIABILITY" | "LONG_TERM_LIABILITY" | "ACCOUNTS_PAYABLE" |
      "OWNER_EQUITY" | "RETAINED_EARNINGS" |
      "SALES_REVENUE" | "SERVICE_REVENUE" | "OTHER_INCOME" |
      "COST_OF_GOODS_SOLD" | "OPERATING_EXPENSE" | "SALARIES_EXPENSE" |
      "UTILITIES_EXPENSE" | "RENT_EXPENSE" | "DEPRECIATION_EXPENSE" | "OTHER_EXPENSE";
    isSystem: boolean;
    description: string;
  };
  const standardAccounts: StandardAccount[] = [
    { code: "1000", name: "Cash", type: "ASSET", subType: "CURRENT_ASSET", isSystem: true, description: "Cash on hand and in bank" },
    { code: "1010", name: "Mobile Money", type: "ASSET", subType: "CURRENT_ASSET", isSystem: true, description: "M-Pesa and mobile money balances" },
    { code: "1100", name: "Inventory", type: "ASSET", subType: "CURRENT_ASSET", isSystem: true, description: "Stock on hand at cost" },
    { code: "1200", name: "Accounts Receivable", type: "ASSET", subType: "ACCOUNTS_RECEIVABLE", isSystem: true, description: "Amounts owed by customers" },
    { code: "1500", name: "Fixed Assets", type: "ASSET", subType: "FIXED_ASSET", isSystem: true, description: "Equipment, furniture, vehicles" },
    { code: "1510", name: "Accumulated Depreciation", type: "ASSET", subType: "FIXED_ASSET", isSystem: true, description: "Contra-asset: accumulated depreciation" },

    { code: "2000", name: "Accounts Payable", type: "LIABILITY", subType: "ACCOUNTS_PAYABLE", isSystem: true, description: "Amounts owed to suppliers" },
    { code: "2010", name: "VAT Payable", type: "LIABILITY", subType: "CURRENT_LIABILITY", isSystem: true, description: "VAT owed to KRA" },
    { code: "2200", name: "Customer Deposits", type: "LIABILITY", subType: "CURRENT_LIABILITY", isSystem: true, description: "Customer receipts not yet applied to an invoice" },
    { code: "2100", name: "Short-term Loan", type: "LIABILITY", subType: "CURRENT_LIABILITY", isSystem: true, description: "Loans due within 12 months" },
    { code: "2500", name: "Long-term Loan", type: "LIABILITY", subType: "LONG_TERM_LIABILITY", isSystem: true, description: "Loans due after 12 months" },

    { code: "3000", name: "Owner's Equity", type: "EQUITY", subType: "OWNER_EQUITY", isSystem: true, description: "Owner's capital contribution" },
    { code: "3100", name: "Retained Earnings", type: "EQUITY", subType: "RETAINED_EARNINGS", isSystem: true, description: "Accumulated profits" },

    { code: "4001", name: "Sales Revenue", type: "INCOME", subType: "SALES_REVENUE", isSystem: true, description: "Revenue from product sales" },
    { code: "4002", name: "Service Revenue", type: "INCOME", subType: "SERVICE_REVENUE", isSystem: true, description: "Revenue from services" },
    { code: "4100", name: "Other Income", type: "INCOME", subType: "OTHER_INCOME", isSystem: true, description: "Miscellaneous income" },

    { code: "5001", name: "Cost of Goods Sold", type: "EXPENSE", subType: "COST_OF_GOODS_SOLD", isSystem: true, description: "Direct cost of products sold" },
    { code: "5100", name: "Salaries & Wages", type: "EXPENSE", subType: "SALARIES_EXPENSE", isSystem: true, description: "Employee compensation" },
    { code: "5200", name: "Rent", type: "EXPENSE", subType: "RENT_EXPENSE", isSystem: true, description: "Shop/office rent" },
    { code: "5300", name: "Utilities", type: "EXPENSE", subType: "UTILITIES_EXPENSE", isSystem: true, description: "Electricity, water, internet" },
    { code: "5400", name: "Operating Expenses", type: "EXPENSE", subType: "OPERATING_EXPENSE", isSystem: true, description: "General operating costs" },
    { code: "5500", name: "Depreciation", type: "EXPENSE", subType: "DEPRECIATION_EXPENSE", isSystem: true, description: "Fixed asset depreciation" },
    { code: "5900", name: "Other Expenses", type: "EXPENSE", subType: "OTHER_EXPENSE", isSystem: true, description: "Miscellaneous expenses" },
  ];

  let created = 0;
  for (const acc of standardAccounts) {
    const existing = await prisma.account.findUnique({
      where: {
        businessId_code: { businessId, code: acc.code },
      },
    });

    if (!existing) {
      await prisma.account.create({
        data: {
          ...acc,
          businessId,
        },
      });
      created++;
    }
  }

  const now = new Date();
  const months = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

  for (let i = 0; i < 13; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const label = `${months[month - 1]} ${year}`;

    await prisma.accountingPeriod.upsert({
      where: {
        businessId_year_month: { businessId, year, month },
      },
      create: {
        businessId,
        year,
        month,
        label,
        status: i === 0 ? "OPEN" : "CLOSED",
      },
      update: {},
    });
  }

  return created;
}

/**
 * Months (YYYY-MM, Nairobi calendar) that are not OPEN for this business. Used to
 * decide routing before writing. Reads inside the caller's transaction when given.
 */
export async function closedMonthsFor(
  businessId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma
): Promise<Set<string>> {
  const rows = await db.accountingPeriod.findMany({
    where: { businessId, status: { not: "OPEN" } },
    select: { year: true, month: true },
  });
  return new Set(rows.map((r) => `${r.year}-${String(r.month).padStart(2, "0")}`));
}

