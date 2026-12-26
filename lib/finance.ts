import type { Pool, PoolClient } from "pg";
import { atomic, db } from "./db.ts";

export class FinanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinanceError";
  }
}

export type AccountType = "bank" | "ewallet" | "cash";
export type TargetMode = "amount" | "percent";
export type TransactionType = "IN" | "OUT" | "TRANSFER";

export type AccountInput = {
  name: string;
  type: AccountType;
  openingBalance: number;
  isSavings: boolean;
};

export type PeriodInput = {
  date: string;
  amount: number;
  accountId: number;
  allocations?: { name: string; amount: number }[];
};

export type TransactionInput = {
  id?: number;
  type: TransactionType;
  date: string;
  time?: string;
  amount: number;
  description?: string;
  fromAccountId?: number | null;
  toAccountId?: number | null;
  allocationId?: number | null;
  adminFeeAmount?: number | null;
};

export type Reconciliation = {
  checkedAt: string;
  actual: number;
  recorded: number;
  difference: number;
};

export type Account = AccountInput & {
  id: number;
  balance: number;
  archived: boolean;
  hasTransactions: boolean;
  reconciliation: Reconciliation | null;
};

export type TemplateAllocation = { id: number; name: string; amount: number };
export type Allocation = TemplateAllocation & {
  periodId: number;
  used: number;
  remaining: number;
};

export type Transaction = {
  id: number;
  type: TransactionType;
  date: string;
  time: string | null;
  amount: number;
  description: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  allocationId: number | null;
  periodId: number | null;
  isSalary: boolean;
  adminForId: number | null;
  adminFeeAmount: number | null;
};

export type Period = {
  id: number;
  startDate: string;
  endDate: string | null;
  salaryTransactionId: number;
  salary: number;
  accountId: number;
  targetMode: TargetMode;
  targetValue: number;
  targetAmount: number;
  allocationTotal: number;
  unallocated: number;
  savings: number;
  outsideAllocation: number;
  allocations: Allocation[];
};

export type FinanceSnapshot = {
  accounts: Account[];
  template: TemplateAllocation[];
  periods: Period[];
  transactions: Transaction[];
  currentPeriodId: number | null;
};

async function ownerDb(owner: string): Promise<Pool> {
  const database = await db();
  // The caller must supply the username from a verified session, never from form data.
  if (typeof owner !== "string" || !owner || !(await database.query(
    "SELECT 1 FROM users WHERE id = 1 AND username = $1",
    [owner],
  )).rowCount) {
    throw new FinanceError("Akses keuangan hanya untuk pemilik.");
  }
  return database;
}

function checkRupiah(value: number, min: number, message: string): void {
  if (!Number.isSafeInteger(value) || value < min) throw new FinanceError(message);
}

function checkDate(date: string): void {
  if (typeof date !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new FinanceError("Tanggal tidak valid.");
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new FinanceError("Tanggal tidak valid.");
  }
}

function previousDay(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function checkId(id: number, message: string): void {
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) throw new FinanceError(message);
}

async function readAccountState(client: PoolClient, id: number) {
  const message = "Rekening tidak ditemukan.";
  checkId(id, message);
  const { rows: [account] } = await client.query<{ archived: number; checkedAt: string | null }>(
    'SELECT archived, checked_at AS "checkedAt" FROM finance_accounts WHERE id = $1', [id],
  );
  if (!account) throw new FinanceError(message);
  return account;
}

async function checkActiveAccount(client: PoolClient, id: number): Promise<void> {
  if ((await readAccountState(client, id)).archived === 1) {
    throw new FinanceError("Rekening diarsipkan. Aktifkan kembali rekening untuk melanjutkan.");
  }
}

async function recordedBalance(client: PoolClient, id: number): Promise<number> {
  const { rows: [row] } = await client.query<{ balance: string }>(`
    SELECT a.opening_balance + COALESCE((
      SELECT SUM(CASE WHEN t.to_account_id = a.id THEN t.amount ELSE -t.amount END)
      FROM finance_transactions t WHERE t.from_account_id = a.id OR t.to_account_id = a.id
    ), 0) AS balance FROM finance_accounts a WHERE a.id = $1
  `, [id]);
  return Number(row?.balance);
}

function validateAccountDetails(name: string, type: AccountType): string {
  const trimmedName = name.trim();
  if (!trimmedName) throw new FinanceError("Nama rekening wajib diisi.");
  if (type !== "bank" && type !== "ewallet" && type !== "cash") {
    throw new FinanceError("Jenis rekening tidak valid.");
  }
  return trimmedName;
}

export async function createAccount(owner: string, input: AccountInput): Promise<number> {
  const database = await ownerDb(owner);
  const name = validateAccountDetails(input.name, input.type);
  if (!Number.isSafeInteger(input.openingBalance)) {
    throw new FinanceError("Saldo awal harus berupa bilangan bulat rupiah.");
  }
  return atomic(database, async (client) => {
    const { rows: [{ id }] } = await client.query<{ id: number }>(`
      INSERT INTO finance_accounts (name, type, opening_balance, is_savings) VALUES ($1, $2, $3, $4)
      RETURNING id
    `, [name, input.type, input.openingBalance, Number(input.isSavings)]);
    return id;
  });
}

export async function updateAccount(owner: string, id: number, name: string, type: AccountType): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Rekening tidak ditemukan.");
  const trimmedName = validateAccountDetails(name, type);
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("UPDATE finance_accounts SET name = $1, type = $2 WHERE id = $3",
      [trimmedName, type, id]);
    if (!rowCount) throw new FinanceError("Rekening tidak ditemukan.");
  });
}

export async function archiveAccount(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  await atomic(database, async (client) => {
    await readAccountState(client, id);
    if ((await recordedBalance(client, id)) !== 0) {
      throw new FinanceError("Rekening hanya bisa diarsipkan jika saldo catatan nol.");
    }
    await client.query("UPDATE finance_accounts SET archived = 1 WHERE id = $1", [id]);
  });
}

export async function restoreAccount(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Rekening tidak ditemukan.");
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("UPDATE finance_accounts SET archived = 0 WHERE id = $1", [id]);
    if (!rowCount) throw new FinanceError("Rekening tidak ditemukan.");
  });
}

export async function deleteAccount(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  await atomic(database, async (client) => {
    const account = await readAccountState(client, id);
    if ((await recordedBalance(client, id)) !== 0 || account.checkedAt !== null || (await client.query(`
      SELECT 1 FROM finance_transactions WHERE from_account_id = $1 OR to_account_id = $1 LIMIT 1
    `, [id])).rowCount) {
      throw new FinanceError("Rekening hanya bisa dihapus jika saldo catatan nol dan tidak memiliki transaksi atau riwayat rekonsiliasi.");
    }
    await client.query("DELETE FROM finance_accounts WHERE id = $1", [id]);
  });
}

export async function reconcile(owner: string, id: number, actual: number): Promise<Reconciliation> {
  const database = await ownerDb(owner);
  if (!Number.isSafeInteger(actual)) {
    throw new FinanceError("Saldo aktual harus berupa bilangan bulat rupiah.");
  }
  return atomic(database, async (client) => {
    await checkActiveAccount(client, id);
    const checkedAt = new Date().toISOString();
    const recorded = await recordedBalance(client, id);
    await client.query("UPDATE finance_accounts SET checked_at = $1, actual = $2, recorded = $3 WHERE id = $4",
      [checkedAt, actual, recorded, id]);
    return { checkedAt, actual, recorded, difference: actual - recorded };
  });
}

export async function createPeriod(owner: string, input: PeriodInput): Promise<number> {
  const database = await ownerDb(owner);
  checkDate(input.date);
  checkRupiah(input.amount, 1, "Gaji harus berupa bilangan bulat rupiah di atas nol.");
  return atomic(database, async (client) => {
    await checkActiveAccount(client, input.accountId);
    const { rows: [lastPeriod] } = await client.query<{ id: number; start_date: string; target_mode: TargetMode }>(`
      SELECT id, start_date, target_mode FROM finance_periods ORDER BY start_date DESC LIMIT 1
    `);
    if (lastPeriod && input.date <= lastPeriod.start_date) {
      throw new FinanceError("Tanggal gaji harus setelah awal periode terakhir.");
    }
    if ((await client.query(`
      SELECT 1 FROM finance_transactions WHERE type = 'OUT' AND allocation_id IS NOT NULL AND date >= $1 LIMIT 1
    `, [input.date])).rowCount) {
      throw new FinanceError("Ada pengeluaran pada atau setelah tanggal ini yang masih memakai alokasi periode lama.");
    }
    const { rows: [{ id: salaryId }] } = await client.query<{ id: number }>(`
      INSERT INTO finance_transactions (type, date, amount, description, to_account_id)
      VALUES ('IN', $1, $2, 'Gaji', $3) RETURNING id
    `, [input.date, input.amount, input.accountId]);
    const { rows: [{ id }] } = await client.query<{ id: number }>(`
      INSERT INTO finance_periods (start_date, salary_transaction_id, target_mode) VALUES ($1, $2, $3) RETURNING id
    `, [input.date, salaryId, lastPeriod?.target_mode ?? "amount"]);
    if (input.allocations !== undefined) {
      const names = input.allocations.map(({ name, amount }) => validateAllocation(name, amount));
      await client.query(`
        INSERT INTO finance_allocations (period_id, name, amount)
        SELECT $1, name, amount FROM unnest($2::text[], $3::bigint[]) AS draft(name, amount)
      `, [id, names, input.allocations.map(item => item.amount)]);
    } else if (lastPeriod) {
      await client.query(`
        INSERT INTO finance_allocations (period_id, name, amount)
        SELECT $1, name, amount FROM finance_allocations WHERE period_id = $2 ORDER BY id
      `, [id, lastPeriod.id]);
    } else {
      await client.query(`
        INSERT INTO finance_allocations (period_id, name, amount)
        SELECT $1, name, amount FROM finance_template ORDER BY id
      `, [id]);
    }
    return id;
  });
}

export async function setTarget(owner: string, id: number, mode: TargetMode, value: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Periode tidak ditemukan.");
  if (mode === "amount") {
    checkRupiah(value, 0, "Target rupiah harus berupa bilangan bulat nonnegatif.");
  } else if (mode === "percent") {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new FinanceError("Target persen harus antara 0 dan 100.");
    }
  } else {
    throw new FinanceError("Mode target tidak valid.");
  }
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("UPDATE finance_periods SET target_mode = $1, target_value = $2 WHERE id = $3",
      [mode, value, id]);
    if (!rowCount) throw new FinanceError("Periode tidak ditemukan.");
  });
}

function validateAllocation(name: string, amount: number): string {
  const trimmedName = name.trim();
  if (!trimmedName) throw new FinanceError("Nama alokasi wajib diisi.");
  if (trimmedName.length > 30) throw new FinanceError("Nama alokasi maksimal 30 karakter.");
  checkRupiah(amount, 0, "Nominal alokasi harus berupa bilangan bulat rupiah nonnegatif.");
  return trimmedName;
}

export async function createTemplate(owner: string, name: string, amount: number): Promise<void> {
  const database = await ownerDb(owner);
  const trimmedName = validateAllocation(name, amount);
  await atomic(database, async (client) => {
    await client.query("INSERT INTO finance_template (name, amount) VALUES ($1, $2)", [trimmedName, amount]);
  });
}

export async function updateTemplate(owner: string, id: number, name: string, amount: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Alokasi template tidak ditemukan.");
  const trimmedName = validateAllocation(name, amount);
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("UPDATE finance_template SET name = $1, amount = $2 WHERE id = $3",
      [trimmedName, amount, id]);
    if (!rowCount) throw new FinanceError("Alokasi template tidak ditemukan.");
  });
}

export async function deleteTemplate(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Alokasi template tidak ditemukan.");
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("DELETE FROM finance_template WHERE id = $1", [id]);
    if (!rowCount) throw new FinanceError("Alokasi template tidak ditemukan.");
  });
}

export async function createAllocation(owner: string, periodId: number, name: string, amount: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(periodId, "Periode tidak ditemukan.");
  const trimmedName = validateAllocation(name, amount);
  await atomic(database, async (client) => {
    const { rowCount } = await client.query(`
      INSERT INTO finance_allocations (period_id, name, amount)
      SELECT id, $2, $3 FROM finance_periods WHERE id = $1
    `, [periodId, trimmedName, amount]);
    if (!rowCount) throw new FinanceError("Periode tidak ditemukan.");
  });
}

export async function updateAllocation(owner: string, id: number, name: string, amount: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Alokasi periode tidak ditemukan.");
  const trimmedName = validateAllocation(name, amount);
  await atomic(database, async (client) => {
    const { rowCount } = await client.query("UPDATE finance_allocations SET name = $1, amount = $2 WHERE id = $3",
      [trimmedName, amount, id]);
    if (!rowCount) throw new FinanceError("Alokasi periode tidak ditemukan.");
  });
}

export async function deleteAllocation(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  checkId(id, "Alokasi periode tidak ditemukan.");
  await atomic(database, async (client) => {
    const { rowCount } = await client.query(`
      DELETE FROM finance_allocations WHERE id = $1
        AND NOT EXISTS (SELECT 1 FROM finance_transactions WHERE allocation_id = $1)
    `, [id]);
    if (!rowCount) throw new FinanceError("Alokasi sudah terpakai atau tidak ditemukan.");
  });
}

async function checkEditableTransaction(client: PoolClient, id: number): Promise<void> {
  const message = "Transaksi tidak ditemukan.";
  checkId(id, message);
  const { rows: [transaction] } = await client.query<Pick<Transaction, "fromAccountId" | "toAccountId" | "adminForId">>(`
    SELECT from_account_id AS "fromAccountId", to_account_id AS "toAccountId", admin_for_id AS "adminForId"
    FROM finance_transactions WHERE id = $1
  `, [id]);
  if (!transaction) throw new FinanceError(message);
  if (transaction.adminForId !== null) throw new FinanceError("Ubah atau hapus biaya admin dari transaksi utamanya.");
  if ((await client.query("SELECT 1 FROM finance_periods WHERE salary_transaction_id = $1", [id])).rowCount) {
    throw new FinanceError("Transaksi gaji tidak bisa diubah atau dihapus dari riwayat transaksi.");
  }
  if (transaction.fromAccountId !== null) await checkActiveAccount(client, transaction.fromAccountId);
  if (transaction.toAccountId !== null) await checkActiveAccount(client, transaction.toAccountId);
}

export async function saveTransaction(owner: string, input: TransactionInput): Promise<number> {
  const database = await ownerDb(owner);
  checkDate(input.date);
  checkRupiah(input.amount, 1, "Nominal transaksi harus berupa bilangan bulat rupiah di atas nol.");
  const { id, type, date, time, amount, adminFeeAmount } = input;
  if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new FinanceError("Jam transaksi tidak valid.");
  if (adminFeeAmount != null) checkRupiah(adminFeeAmount, 1, "Nominal biaya admin harus berupa bilangan bulat rupiah di atas nol.");
  if (type !== "IN" && type !== "OUT" && type !== "TRANSFER") {
    throw new FinanceError("Jenis transaksi tidak valid.");
  }
  const description = (input.description ?? "").trim();
  const from = type === "IN" ? null : (input.fromAccountId ?? null);
  const to = type === "OUT" ? null : (input.toAccountId ?? null);
  const allocationId = type === "OUT" ? (input.allocationId ?? null) : null;
  if (type === "IN" && !description) throw new FinanceError("Sumber pemasukan wajib diisi.");
  if (type !== "IN" && from === null) throw new FinanceError("Rekening asal wajib dipilih.");
  if (type !== "OUT" && to === null) throw new FinanceError("Rekening tujuan wajib dipilih.");
  if (type === "TRANSFER" && from === to) throw new FinanceError("Rekening transfer harus berbeda.");

  return atomic(database, async (client) => {
    if (id !== undefined) await checkEditableTransaction(client, id);
    if (from !== null) await checkActiveAccount(client, from);
    if (to !== null) await checkActiveAccount(client, to);
    if (allocationId !== null) {
      const message = "Alokasi harus berasal dari periode pada tanggal pengeluaran tersebut.";
      checkId(allocationId, message);
      if (!(await client.query(`
        SELECT 1 FROM finance_allocations WHERE id = $1 AND period_id = (
          SELECT id FROM finance_periods WHERE start_date <= $2 ORDER BY start_date DESC LIMIT 1
        )
      `, [allocationId, date])).rowCount) throw new FinanceError(message);
    }
    let transactionId: number;
    if (id !== undefined) {
      await client.query(`
        UPDATE finance_transactions
        SET type = $1, date = $2, amount = $3, description = $4,
            from_account_id = $5, to_account_id = $6, allocation_id = $7, transaction_time = $8
        WHERE id = $9
      `, [type, date, amount, description, from, to, allocationId, time, id]);
      transactionId = id;
    } else {
      const { rows: [transaction] } = await client.query<{ id: number }>(`
        INSERT INTO finance_transactions (type, date, amount, description, from_account_id, to_account_id, allocation_id, transaction_time)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id
      `, [type, date, amount, description, from, to, allocationId, time]);
      transactionId = transaction.id;
    }
    if (adminFeeAmount != null) {
      const feeDescription = `Biaya admin dari transaksi #${transactionId}${description ? ` — ${description}` : ""}`;
      await client.query(`
        INSERT INTO finance_transactions (type, date, amount, description, from_account_id, admin_for_id, transaction_time)
        VALUES ('OUT', $1, $2, $3, $4, $5, $6)
        ON CONFLICT(admin_for_id) DO UPDATE SET date = excluded.date, amount = excluded.amount,
          description = excluded.description, from_account_id = excluded.from_account_id, transaction_time = excluded.transaction_time
      `, [date, adminFeeAmount, feeDescription, from ?? to, transactionId, time]);
    } else if (id !== undefined) {
      await client.query("DELETE FROM finance_transactions WHERE admin_for_id = $1", [transactionId]);
    }
    return transactionId;
  });
}

export async function deleteTransaction(owner: string, id: number): Promise<void> {
  const database = await ownerDb(owner);
  await atomic(database, async (client) => {
    await checkEditableTransaction(client, id);
    await client.query("DELETE FROM finance_transactions WHERE id = $1", [id]);
  });
}

export async function getFinance(owner: string): Promise<FinanceSnapshot> {
  const database = await ownerDb(owner);
  return atomic(database, async (client) => {
    const { rows: template } = await client.query<TemplateAllocation>("SELECT id, name, amount FROM finance_template ORDER BY id");
    const { rows: accountRows } = await client.query<Omit<AccountInput, "isSavings"> & {
      id: number; isSavings: number; archived: number;
    } & ({ checkedAt: string; actual: number; recorded: number } | { checkedAt: null; actual: null; recorded: null })>(`
      SELECT id, name, type, opening_balance AS "openingBalance", is_savings AS "isSavings",
             archived, checked_at AS "checkedAt", actual, recorded FROM finance_accounts ORDER BY id
    `);
    const accounts: Account[] = accountRows.map(({ checkedAt, actual, recorded, isSavings, archived, ...account }) => ({
      ...account,
      isSavings: isSavings === 1,
      archived: archived === 1,
      hasTransactions: false,
      balance: account.openingBalance,
      reconciliation: checkedAt === null ? null : { checkedAt, actual, recorded, difference: actual - recorded },
    }));
    const accountById = new Map(accounts.map((account) => [account.id, account]));

    const { rows: periodRows } = await client.query<Pick<Period, "id" | "startDate" | "salaryTransactionId" | "salary" |
      "accountId" | "targetMode" | "targetValue">>(`
      SELECT p.id, p.start_date AS "startDate", p.salary_transaction_id AS "salaryTransactionId",
             t.amount AS salary, t.to_account_id AS "accountId", p.target_mode AS "targetMode", p.target_value AS "targetValue"
      FROM finance_periods p JOIN finance_transactions t ON p.salary_transaction_id = t.id
      ORDER BY p.start_date DESC
    `);
    const periods: Period[] = periodRows.map((period, index) => ({
      ...period,
      endDate: index === 0 ? null : previousDay(periodRows[index - 1].startDate),
      targetAmount: period.targetMode === "amount" ? period.targetValue : Math.round(period.salary * (period.targetValue / 100)),
      allocationTotal: 0,
      unallocated: 0,
      savings: 0,
      outsideAllocation: 0,
      allocations: [],
    }));
    const periodById = new Map(periods.map((period) => [period.id, period]));
    const { rows: allocationRows } = await client.query<Omit<Allocation, "used" | "remaining">>(`
      SELECT id, period_id AS "periodId", name, amount FROM finance_allocations ORDER BY id
    `);
    const allocationById = new Map<number, Allocation>();
    for (const row of allocationRows) {
      const allocation = { ...row, used: 0, remaining: row.amount };
      const period = periodById.get(row.periodId)!;
      period.allocations.push(allocation);
      period.allocationTotal += row.amount;
      allocationById.set(row.id, allocation);
    }
    for (const period of periods) {
      period.unallocated = period.salary - period.allocationTotal - period.targetAmount;
    }

    const { rows: transactionRows } = await client.query<Omit<Transaction, "periodId" | "isSalary">>(`
      SELECT id, type, date, to_char(transaction_time, 'HH24:MI') AS "time", amount, description, from_account_id AS "fromAccountId",
             to_account_id AS "toAccountId", allocation_id AS "allocationId", admin_for_id AS "adminForId",
             (SELECT fee.amount FROM finance_transactions fee WHERE fee.admin_for_id = t.id) AS "adminFeeAmount"
      FROM finance_transactions t ORDER BY date DESC, transaction_time DESC NULLS LAST, id DESC
    `);
    let periodIndex = 0;
    const transactions = transactionRows.map((transaction): Transaction => {
      while (periodIndex < periods.length && transaction.date < periods[periodIndex].startDate) periodIndex++;
      const period = periods[periodIndex];
      const isSalary = period?.salaryTransactionId === transaction.id;
      const from = transaction.fromAccountId === null ? undefined : accountById.get(transaction.fromAccountId);
      const to = transaction.toAccountId === null ? undefined : accountById.get(transaction.toAccountId);
      if (from) {
        from.balance -= transaction.amount;
        from.hasTransactions = true;
      }
      if (to) {
        to.balance += transaction.amount;
        to.hasTransactions = true;
      }
      if (period) {
        if (transaction.type === "OUT") {
          if (transaction.allocationId === null) {
            period.outsideAllocation += transaction.amount;
          } else {
            const allocation = allocationById.get(transaction.allocationId)!;
            allocation.used += transaction.amount;
            allocation.remaining = allocation.amount - allocation.used;
          }
          if (from?.isSavings) period.savings -= transaction.amount;
        } else if (transaction.type === "TRANSFER") {
          period.savings += (Number(to?.isSavings ?? false) - Number(from?.isSavings ?? false)) * transaction.amount;
        } else if (isSalary && to?.isSavings) {
          period.savings += transaction.amount;
        }
      }
      return { ...transaction, periodId: period?.id ?? null, isSalary };
    });
    return { accounts, template, periods, transactions, currentPeriodId: periods[0]?.id ?? null };
  }, false);
}
