import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "./db.ts";
import * as finance from "./finance.ts";

const testDatabaseUrl = process.env.MONEY_SAVE_TEST_DATABASE_URL;
const owner = "pemilik";
let database: Awaited<ReturnType<typeof db>>;
let cleanup: (() => Promise<void>) | undefined;

beforeEach(async () => {
  if (!testDatabaseUrl) throw new Error("MONEY_SAVE_TEST_DATABASE_URL is required for PostgreSQL tests.");
  const schema = `moneysave${randomBytes(16).toString("hex")}`;
  const connectionString = new URL(testDatabaseUrl);
  connectionString.searchParams.set("options", `-c search_path=${schema}`);
  const admin = new Client({ connectionString: testDatabaseUrl });
  let created = false;
  cleanup = async () => {
    try {
      await closeDb();
    } finally {
      try {
        if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    }
  };
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  vi.stubEnv("MONEY_SAVE_DATABASE_URL", connectionString.toString());
  vi.stubEnv("MONEY_SAVE_DB_SCHEMA", schema);
  database = await db();
  const { rows: [path] } = await database.query<{ isolated: boolean }>(
    "SELECT current_schemas(false) = ARRAY[$1]::name[] AS isolated", [schema],
  );
  expect(path.isolated).toBe(true);
  await database.query("INSERT INTO users (id, username, password_hash) VALUES (1, $1, 'fixture')", [owner]);
});

afterEach(async () => {
  try {
    await cleanup?.();
  } finally {
    cleanup = undefined;
    vi.unstubAllEnvs();
  }
});

function account(name: string, openingBalance = 0, isSavings = false): Promise<number> {
  return finance.createAccount(owner, { name, type: "bank", openingBalance, isSavings });
}

describe.skipIf(!testDatabaseUrl)("siklus hidup rekening", () => {
  it("membuat rekening aktif secara default pada skema baru tanpa mengubah saldo awal", async () => {
    const { rows: [{ id }] } = await database.query<{ id: number }>(`
      INSERT INTO finance_accounts (name, type, opening_balance, is_savings)
      VALUES ('Rekening baru', 'bank', 42, 1)
      RETURNING id
    `);
    expect((await finance.getFinance(owner)).accounts).toEqual([{
      id, name: "Rekening baru", type: "bank", balance: 42, openingBalance: 42,
      isSavings: true, archived: false, hasTransactions: false, reconciliation: null,
    }]);
  });

  it("hanya menghapus rekening bersaldo nol tanpa transaksi atau rekonsiliasi", async () => {
    const empty = await account("Kosong");
    const positive = await account("Positif", 1);
    const negative = await account("Negatif", -1);
    const checked = await account("Pernah diperiksa");
    const salary = await account("Gaji", -10);
    const spent = await account("Sudah dibelanjakan", 1);
    await finance.reconcile(owner, checked, 0);
    await finance.createPeriod(owner, { date: "2025-01-25", amount: 10, accountId: salary });
    await finance.saveTransaction(owner, { type: "OUT", date: "2025-01-25", amount: 1, fromAccountId: spent });

    for (const id of [positive, negative]) {
      await expect(finance.archiveAccount(owner, id)).rejects.toThrow("saldo catatan nol");
      await expect(finance.deleteAccount(owner, id)).rejects.toThrow("saldo catatan nol");
    }
    expect((await finance.getFinance(owner)).accounts.find((row) => row.id === salary))
      .toMatchObject({ balance: 0, hasTransactions: true });
    await expect(finance.deleteAccount(owner, salary)).rejects.toThrow(finance.FinanceError);
    await expect(finance.deleteAccount(owner, spent)).rejects.toThrow(finance.FinanceError);
    await expect(finance.deleteAccount(owner, checked)).rejects.toThrow(finance.FinanceError);
    await finance.deleteAccount(owner, empty);
    expect((await finance.getFinance(owner)).accounts.map((row) => row.id)).toEqual([positive, negative, checked, salary, spent]);
  });

  it("mempertahankan riwayat dan memblokir mutasi terkait sampai rekening diaktifkan kembali", async () => {
    const main = await account("Utama");
    const savings = await account("Tabungan", 10, true);
    const date = "2025-01-25";
    await finance.createPeriod(owner, { date, amount: 100, accountId: savings });
    const income = { type: "IN" as const, date, amount: 20, description: "Bonus", toAccountId: savings };
    const incomeId = await finance.saveTransaction(owner, income);
    const transfer = { type: "TRANSFER" as const, date, amount: 130, fromAccountId: savings, toAccountId: main };
    const transferId = await finance.saveTransaction(owner, transfer);
    const activeIncomeId = await finance.saveTransaction(owner, { ...income, toAccountId: main });
    const reconciliation = await finance.reconcile(owner, savings, 2);
    const before = await finance.getFinance(owner);
    expect(before.periods[0].savings).toBe(-30);
    expect(reconciliation).toMatchObject({ recorded: 0, actual: 2 });

    await finance.updateAccount(owner, savings, "  Dompet  ", "ewallet");
    await finance.archiveAccount(owner, savings);
    const archived = await finance.getFinance(owner);
    expect(archived.accounts).toEqual([
      before.accounts[0],
      { ...before.accounts[1], name: "Dompet", type: "ewallet", archived: true },
    ]);
    expect(archived.accounts[1]).toMatchObject({ openingBalance: 10, isSavings: true, balance: 0, hasTransactions: true });
    expect(archived.periods).toEqual(before.periods);
    expect(archived.transactions).toEqual(before.transactions);

    const guarded = [
      () => finance.saveTransaction(owner, income),
      () => finance.saveTransaction(owner, transfer),
      () => finance.createPeriod(owner, { date: "2025-02-25", amount: 1, accountId: savings }),
      () => finance.reconcile(owner, savings, 0),
      () => finance.saveTransaction(owner, { ...income, id: activeIncomeId }),
      () => finance.saveTransaction(owner, { ...income, id: incomeId, toAccountId: main }),
      () => finance.deleteTransaction(owner, transferId),
    ];
    for (const mutate of guarded) await expect(mutate()).rejects.toThrow("Rekening diarsipkan.");
    expect(await finance.getFinance(owner)).toEqual(archived);

    await finance.restoreAccount(owner, savings);
    expect((await finance.getFinance(owner)).accounts[1]).toEqual({ ...archived.accounts[1], archived: false });
    await finance.saveTransaction(owner, { ...income, id: incomeId, toAccountId: main });
    await finance.deleteTransaction(owner, transferId);
    expect((await finance.reconcile(owner, savings, 110)).recorded).toBe(110);
  });
});

describe.skipIf(!testDatabaseUrl)("keuangan pribadi", () => {
  it("memeriksa akses pemilik dan mewarisi rencana dari periode terakhir setelah periode pertama", async () => {
    await expect(finance.getFinance("")).rejects.toThrow(finance.FinanceError);
    await expect(finance.createAccount("lain", {
      name: "Akun lain", type: "cash", openingBalance: 0, isSavings: false,
    })).rejects.toThrow(finance.FinanceError);
    const main = await account("Bank");
    const { template } = await finance.getFinance(owner);
    expect(template).toHaveLength(9);
    expect(template.reduce((sum, row) => sum + row.amount, 0)).toBe(4_355_000);
    const first = await finance.createPeriod(owner, { date: "2024-02-27", amount: 6_000_000, accountId: main });
    const { allocations: firstAllocations } = (await finance.getFinance(owner)).periods[0];
    expect(firstAllocations.map(({ name, amount }) => ({ name, amount })))
      .toEqual(template.map(({ name, amount }) => ({ name, amount })));
    const [firstAllocation] = firstAllocations;
    await finance.updateAllocation(owner, firstAllocation.id, firstAllocation.name, 1_300_000);
    await finance.saveTransaction(owner, {
      type: "OUT", date: "2024-02-29", amount: 100, fromAccountId: main, allocationId: firstAllocation.id,
    });
    await finance.updateTemplate(owner, template[0].id, template[0].name, 1_250_000);
    const familyTemplate = template.find((row) => row.name === "Kirim orang tua")!;
    await expect(finance.updateTemplate(owner, familyTemplate.id, "   ", familyTemplate.amount))
      .rejects.toThrow("Nama alokasi wajib diisi.");
    await finance.updateTemplate(owner, familyTemplate.id, "  Kirim orang tua  ", familyTemplate.amount);
    await finance.setTarget(owner, first, "percent", 12.5);
    const second = await finance.createPeriod(owner, { date: "2024-03-01", amount: 6_500_000, accountId: main });
    await finance.setTarget(owner, second, "amount", 1_000_000);
    const snapshot = await finance.getFinance(owner);
    expect(snapshot.currentPeriodId).toBe(second);
    expect(snapshot.periods[0]).toMatchObject({ id: second, endDate: null, targetAmount: 1_000_000 });
    const [secondAllocation] = snapshot.periods[0].allocations;
    expect(secondAllocation).toMatchObject({ name: firstAllocation.name, amount: 1_300_000, used: 0 });
    expect(secondAllocation.id).not.toBe(firstAllocation.id);
    expect(snapshot.periods[1]).toMatchObject({
      id: first, endDate: "2024-02-29", targetAmount: 750_000, unallocated: 795_000,
    });
    expect(snapshot.periods[1].allocations[0]).toMatchObject({ amount: 1_300_000, used: 100 });
    expect(snapshot.template).toContainEqual({ ...familyTemplate, name: "Kirim orang tua" });
    expect(snapshot.periods[0].allocations.map((row) => row.name)).toContain("Kirim orang tua");
    expect(snapshot.periods[1].allocations.map((row) => row.name)).toContain("Kirim orang tua");
    expect(snapshot.accounts[0].balance).toBe(12_499_900);

    await expect(finance.updateAllocation(owner, secondAllocation.id, "   ", 0)).rejects.toThrow("Nama alokasi wajib diisi.");
    await finance.updateAllocation(owner, secondAllocation.id, "  Belanja bulanan  ", 0);
    await finance.updateAllocation(owner, firstAllocation.id, "Belanja lama", 1_400_000);
    await finance.createAllocation(owner, second, "  Dana liburan  ", 250_000);
    const third = await finance.createPeriod(owner, { date: "2024-04-01", amount: 6_500_000, accountId: main });
    const { periods } = await finance.getFinance(owner);
    expect(periods[0]).toMatchObject({ id: third, targetAmount: 0 });
    expect(periods.map((period) => period.allocations[0].amount)).toEqual([0, 0, 1_400_000]);
    expect(periods.map((period) => period.allocations[0].name)).toEqual(["Belanja bulanan", "Belanja bulanan", "Belanja lama"]);
    expect(periods[2].allocations[0].used).toBe(100);
    const vacation = { name: "Dana liburan", amount: 250_000, used: 0 };
    expect(periods[1].allocations.at(-1)).toMatchObject(vacation);
    expect(periods[0].allocations.at(-1)).toMatchObject(vacation);
    expect(periods[2].allocations).toHaveLength(firstAllocations.length);
  });

  it("hanya menghapus alokasi dengan terpakai nol", async () => {
    const main = await account("Bank");
    const date = "2025-01-25";
    await finance.createPeriod(owner, { date, amount: 5_000_000, accountId: main });
    const [period] = (await finance.getFinance(owner)).periods;
    const [used, unused] = period.allocations;
    await finance.saveTransaction(owner, { type: "OUT", date, amount: 1, fromAccountId: main, allocationId: used.id });
    await expect(finance.deleteAllocation(owner, used.id)).rejects.toThrow("sudah terpakai");
    await finance.deleteAllocation(owner, unused.id);
    const [updated] = (await finance.getFinance(owner)).periods;
    expect(updated.allocations.find((row) => row.id === used.id)?.used).toBe(1);
    expect(updated.allocations.some((row) => row.id === unused.id)).toBe(false);
    expect(updated.allocationTotal).toBe(period.allocationTotal - unused.amount);
  });

  it("menghitung saldo, penggunaan alokasi, arus tabungan, dan selisih rekonsiliasi", async () => {
    const main = await account("Bank", 100);
    const savings = await account("Tabungan", 15, true);
    const otherSavings = await account("Tabungan 2", 0, true);
    const before = await finance.saveTransaction(owner, {
      type: "IN", date: "2025-01-24", amount: 9, description: "Hadiah", toAccountId: main,
    });
    const periodId = await finance.createPeriod(owner, { date: "2025-01-25", amount: 5_000_000, accountId: main });
    const gold = (await finance.getFinance(owner)).periods[0].allocations.find((row) => row.name === "Cicilan emas")!;
    await finance.updateAllocation(owner, gold.id, gold.name, 200);
    const date = "2025-01-25";
    const transfer = (fromAccountId: number, toAccountId: number, amount: number) =>
      finance.saveTransaction(owner, { type: "TRANSFER", date, amount, fromAccountId, toAccountId });
    await transfer(main, savings, 100);
    await transfer(savings, otherSavings, 20);
    await transfer(otherSavings, main, 5);
    await finance.saveTransaction(owner, { type: "IN", date, amount: 20, toAccountId: savings, description: "Bonus" });
    const expense = await finance.saveTransaction(owner, { type: "OUT", date, amount: 10, fromAccountId: savings });
    await finance.saveTransaction(owner, { type: "OUT", date, amount: 210, fromAccountId: main, allocationId: gold.id });

    const snapshot = await finance.getFinance(owner);
    expect(snapshot.transactions.find((row) => row.id === before)?.periodId).toBeNull();
    expect(snapshot.periods[0]).toMatchObject({ id: periodId, savings: 85, outsideAllocation: 10 });
    expect(snapshot.periods[0].allocations.find((row) => row.id === gold.id)).toMatchObject({ used: 210, remaining: -10 });
    expect(snapshot.accounts.map((row) => row.balance)).toEqual([4_999_804, 105, 15]);
    const reconciliation = await finance.reconcile(owner, savings, 107);
    expect(reconciliation).toMatchObject({ recorded: 105, actual: 107, difference: 2 });
    expect(reconciliation.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await finance.saveTransaction(owner, { id: expense, type: "OUT", date, amount: 12, fromAccountId: savings });
    expect((await finance.getFinance(owner)).periods[0].savings).toBe(83);
    await finance.deleteTransaction(owner, expense);
    const final = await finance.getFinance(owner);
    expect(final.accounts[1]).toMatchObject({ balance: 115, reconciliation });
    expect(final.periods[0]).toMatchObject({ savings: 95, outsideAllocation: 0 });
  });

  it("mencatat, memperbarui, dan menghapus biaya admin bersama transaksi utama", async () => {
    const main = await account("Bank", 100_000);
    const destination = await account("Dompet");
    const transfer = { type: "TRANSFER" as const, date: "2025-01-25", amount: 20_000,
      fromAccountId: main, toAccountId: destination, description: "Top up", adminFeeAmount: 2_500 };
    await expect(finance.saveTransaction(owner, { ...transfer, adminFeeAmount: 0 })).rejects.toThrow(finance.FinanceError);
    expect((await finance.getFinance(owner)).transactions).toHaveLength(0);

    const id = await finance.saveTransaction(owner, transfer);
    const snapshot = await finance.getFinance(owner);
    const fee = snapshot.transactions.find((row) => row.adminForId === id)!;
    expect(snapshot.accounts.map((row) => row.balance)).toEqual([77_500, 20_000]);
    expect(snapshot.transactions.find((row) => row.id === id)).toMatchObject({ amount: 20_000, adminFeeAmount: 2_500 });
    expect(fee).toMatchObject({ type: "OUT", amount: 2_500, allocationId: null, description: `Biaya admin dari transaksi #${id} — Top up` });
    await expect(finance.deleteTransaction(owner, fee.id)).rejects.toThrow(finance.FinanceError);

    await finance.saveTransaction(owner, { ...transfer, id, date: "2025-01-26", description: "Top up ulang", adminFeeAmount: 3_000 });
    expect((await finance.getFinance(owner)).transactions.find((row) => row.id === fee.id)).toMatchObject({
      date: "2025-01-26", amount: 3_000, description: `Biaya admin dari transaksi #${id} — Top up ulang`,
    });
    await finance.saveTransaction(owner, { ...transfer, id, adminFeeAmount: null });
    expect((await finance.getFinance(owner)).transactions).toHaveLength(1);
    expect((await finance.getFinance(owner)).accounts.map((row) => row.balance)).toEqual([80_000, 20_000]);
    await finance.saveTransaction(owner, { ...transfer, id });
    await finance.deleteTransaction(owner, id);
    expect((await finance.getFinance(owner)).transactions).toHaveLength(0);
    expect((await finance.getFinance(owner)).accounts.map((row) => row.balance)).toEqual([100_000, 0]);
  });

  it("menolak tanggal dan alokasi yang tidak cocok serta melindungi transaksi gaji", async () => {
    const main = await account("Bank");
    const date = "2025-01-25";
    await finance.createPeriod(owner, { date, amount: 5_000_000, accountId: main });
    const period = (await finance.getFinance(owner)).periods[0];
    await expect(finance.createPeriod(owner, { date, amount: 1, accountId: main })).rejects.toThrow(finance.FinanceError);
    await expect(finance.deleteTransaction(owner, period.salaryTransactionId)).rejects.toThrow(finance.FinanceError);
    await expect(finance.saveTransaction(owner, {
      id: period.salaryTransactionId, type: "IN", date, amount: 1, toAccountId: main, description: "Gaji lain",
    })).rejects.toThrow(finance.FinanceError);
    await expect(finance.saveTransaction(owner, {
      type: "IN", date, amount: 1, toAccountId: main, description: "  ",
    })).rejects.toThrow(finance.FinanceError);
    await expect(finance.saveTransaction(owner, {
      type: "OUT", date: "2025-02-29", amount: 1, fromAccountId: main,
    })).rejects.toThrow(finance.FinanceError);
    const allocationId = period.allocations[0].id;
    const out = { type: "OUT" as const, date: "2025-02-26", amount: 15, fromAccountId: main, allocationId };
    const expense = await finance.saveTransaction(owner, out);
    await expect(finance.saveTransaction(owner, { ...out, id: expense, date: "2025-01-24" })).rejects.toThrow(finance.FinanceError);
    await expect(finance.createPeriod(owner, { date: "2025-02-25", amount: 5_000_000, accountId: main }))
      .rejects.toThrow(finance.FinanceError);
    expect((await finance.getFinance(owner)).transactions).toHaveLength(2);
    await finance.saveTransaction(owner, { ...out, id: expense, allocationId: null });
    const next = await finance.createPeriod(owner, { date: "2025-02-25", amount: 5_000_000, accountId: main });
    await expect(finance.saveTransaction(owner, out)).rejects.toThrow(finance.FinanceError);
    expect((await finance.getFinance(owner)).periods[0]).toMatchObject({ id: next, outsideAllocation: 15 });
  });
});
