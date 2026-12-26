"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, signIn, signOut } from "../lib/auth";
import { updateUsername } from "../lib/auth-store";
import {
  FinanceError,
  archiveAccount,
  createAccount,
  createAllocation,
  createPeriod,
  createTemplate,
  deleteAccount,
  deleteAllocation,
  deleteTemplate,
  deleteTransaction,
  reconcile,
  restoreAccount,
  saveTransaction,
  setTarget,
  updateAccount,
  updateAllocation,
  updateTemplate,
} from "../lib/finance";
import type { AccountType, TargetMode, TransactionType } from "../lib/finance";

type FormState = { error?: string; success?: string; nextPath?: string };

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function number(form: FormData, name: string): number {
  const value = text(form, name).trim();
  return value === "" ? NaN : Number(value);
}

function optionalNumber(form: FormData, name: string): number | null {
  return text(form, name) === "" ? null : number(form, name);
}

function failure(error: unknown): FormState {
  return {
    error: error instanceof FinanceError
      ? error.message
      : "Perubahan belum dapat disimpan. Muat ulang halaman dan periksa data sebelum mencoba lagi.",
  };
}

async function mutate(work: (user: string) => Promise<unknown>, success: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await work(user);
  } catch (error) {
    return failure(error);
  }
  revalidatePath("/");
  return { success };
}

export async function loginAction(_state: FormState, form: FormData): Promise<FormState> {
  const username = text(form, "username").trim();
  const password = text(form, "password");
  if (!username || !password) return { error: "Isi nama pengguna dan kata sandi." };
  try {
    if (!(await signIn(username, password))) {
      return { error: "Nama pengguna atau kata sandi salah. Periksa kembali lalu coba lagi." };
    }
  } catch {
    return { error: "Belum bisa masuk. Coba lagi nanti. Jika ini penggunaan pertama, pastikan akun pemilik sudah disiapkan." };
  }
  redirect("/");
}

export async function updateUsernameAction(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = text(form, "username").trim();
  const password = text(form, "password");
  if (!name || name.length > 128) return { error: "Nama pengguna harus berisi 1–128 karakter." };
  if (!password) return { error: "Masukkan kata sandi saat ini." };
  try {
    if (!(await updateUsername(user, password, name))) {
      return { error: "Nama pengguna belum diubah. Periksa kata sandi Anda." };
    }
  } catch {
    return { error: "Nama pengguna belum bisa disimpan. Coba lagi nanti." };
  }
  revalidatePath("/");
  return { success: "Nama pengguna berhasil disimpan." };
}

export async function logoutAction(): Promise<void> {
  await requireUser();
  await signOut();
  redirect("/login");
}

export async function createAccountAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => createAccount(user, {
    name: text(form, "name"),
    type: text(form, "type") as AccountType,
    openingBalance: number(form, "openingBalance"),
    isSavings: text(form, "isSavings") === "on",
  }), "Rekening ditambahkan.");
}

export async function updateAccountAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => updateAccount(user, number(form, "id"), text(form, "name"), text(form, "type") as AccountType), "Perubahan rekening disimpan.");
}

export async function archiveAccountAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => archiveAccount(user, number(form, "id")), "Rekening diarsipkan.");
}

export async function restoreAccountAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => restoreAccount(user, number(form, "id")), "Rekening diaktifkan kembali.");
}

export async function deleteAccountAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => deleteAccount(user, number(form, "id")), "Rekening dihapus.");
}

export async function reconcileAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => reconcile(user, number(form, "id"), number(form, "actual")), "Hasil pengecekan disimpan tanpa mengubah saldo catatan.");
}

export async function createTemplateAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => createTemplate(user, text(form, "name"), number(form, "amount")), "Alokasi ditambahkan ke template.");
}

export async function createPeriodAction(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  let id: number;
  try {
    const names = form.getAll("allocationName");
    const amounts = form.getAll("allocationAmount");
    if (names.length !== number(form, "allocationCount") || names.length !== amounts.length) {
      return { error: "Daftar alokasi tidak lengkap. Muat ulang halaman." };
    }
    const allocations = names.map((name, index) => {
      const amount = amounts[index];
      if (typeof name !== "string" || typeof amount !== "string" || !amount.trim()) throw new FinanceError("Data alokasi tidak valid.");
      return { name, amount: Number(amount) };
    });
    id = await createPeriod(user, {
      allocations,
      date: text(form, "date"),
      amount: number(form, "amount"),
      accountId: number(form, "accountId"),
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath("/");
  return { success: "Periode gaji dibuat.", nextPath: `/?view=gaji-dan-alokasi&periode=${id}#rencana` };
}

export async function setTargetAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => setTarget(user, number(form, "id"), text(form, "mode") as TargetMode, number(form, "value")), "Target tabungan disimpan.");
}

export async function updateTemplateAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => updateTemplate(user, number(form, "id"), text(form, "name"), number(form, "amount")), "Template alokasi disimpan.");
}

export async function deleteTemplateAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => deleteTemplate(user, number(form, "id")), "Alokasi dihapus dari template.");
}

export async function createAllocationAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => createAllocation(user, number(form, "periodId"), text(form, "name"), number(form, "amount")), "Alokasi ditambahkan.");
}

export async function deleteAllocationAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => deleteAllocation(user, number(form, "id")), "Alokasi dihapus.");
}

export async function updateAllocationAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => updateAllocation(user, number(form, "id"), text(form, "name"), number(form, "amount")), "Rencana alokasi disimpan.");
}

export async function saveTransactionAction(_state: FormState, form: FormData): Promise<FormState> {
  const id = optionalNumber(form, "id");
  const dateTime = text(form, "dateTime");
  if (dateTime[10] !== "T") return { error: "Tanggal dan jam wajib diisi." };
  return mutate((user) => saveTransaction(user, {
    id: id ?? undefined,
    type: text(form, "type") as TransactionType,
    date: dateTime.slice(0, 10),
    time: dateTime.slice(11),
    amount: number(form, "amount"),
    description: text(form, "description"),
    fromAccountId: optionalNumber(form, "fromAccountId"),
    toAccountId: optionalNumber(form, "toAccountId"),
    allocationId: optionalNumber(form, "allocationId"),
    adminFeeAmount: text(form, "hasAdminFee") === "on" ? number(form, "adminFeeAmount") : null,
  }), id === null ? "Transaksi ditambahkan." : "Perubahan transaksi disimpan.");
}

export async function deleteTransactionAction(_state: FormState, form: FormData): Promise<FormState> {
  return mutate((user) => deleteTransaction(user, number(form, "id")), "Transaksi dihapus.");
}
