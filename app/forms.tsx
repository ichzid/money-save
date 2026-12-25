"use client";

import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode, SubmitEventHandler } from "react";
import type { TransactionType } from "../lib/finance";
import { createPeriodAction, createTemplateAction, deleteTemplateAction, deleteTransactionAction, saveTransactionAction, updateTemplateAction } from "./actions";

type FormState = { error?: string; success?: string; nextPath?: string };
type FormAction = (state: FormState, data: FormData) => Promise<FormState>;
type Toast = { id: number; message: string };

const toastDuration = 5000;
const SuccessToastContext = createContext<(message: string) => void>(() => {});
let nextToastId = 0;

function SuccessToast({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(toast.id), toastDuration);
    return () => window.clearTimeout(timer);
  }, [dismiss, toast.id]);

  return (
    <div className="success-toast">
      <svg className="success-toast-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" />
      </svg>
      <p className="success-toast-copy" role="status">{toast.message}</p>
      <button type="button" className="success-toast-close" aria-label="Tutup notifikasi" onClick={() => dismiss(toast.id)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

export function SuccessToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  const show = useCallback((message: string) => {
    const toast = { id: nextToastId++, message };
    setToasts((current) => [...current, toast]);
  }, []);

  return (
    <SuccessToastContext.Provider value={show}>
      {children}
      <div className="success-toast-stack" aria-label="Notifikasi sukses">
        {toasts.map((toast) => <SuccessToast key={toast.id} toast={toast} dismiss={dismiss} />)}
      </div>
    </SuccessToastContext.Provider>
  );
}

export function ActionForm({ action, children, className, submit, buttonClass = "button", confirm, onSubmit }: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  submit: string | null;
  buttonClass?: string;
  confirm?: string;
  onSubmit?: SubmitEventHandler<HTMLFormElement>;
}) {
  const showSuccess = useContext(SuccessToastContext);
  const router = useRouter();
  const [state, dispatch, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result.success) showSuccess(result.success);
    if (result.nextPath) router.push(result.nextPath);
    return result;
  }, {});
  return (
    <form action={dispatch} className={className} onSubmit={(event) => {
      if (pending || (confirm && !window.confirm(confirm))) event.preventDefault();
      else onSubmit?.(event);
    }}>
      {children}
      {(pending || submit !== null) && <div className="form-submit"><button type="submit" className={buttonClass} disabled={pending}>{pending ? "Memproses…" : submit}</button></div>}
      {!pending && state.error && <p className="notice error" role="alert">{state.error}</p>}
    </form>
  );
}

const dayInMilliseconds = 86_400_000;
const periodDateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" });

function shortPeriodWarning(startDate: string, date: string) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const proposed = new Date(`${date}T00:00:00Z`);
  const nextMonth = new Date(start);
  // Day zero of the month after next is the last day of next month.
  nextMonth.setUTCMonth(start.getUTCMonth() + 2, 0);
  nextMonth.setUTCDate(Math.min(start.getUTCDate(), nextMonth.getUTCDate()));

  if (!(proposed > start && proposed < nextMonth)) return null;
  return {
    date,
    startDate,
    elapsedDays: (proposed.getTime() - start.getTime()) / dayInMilliseconds,
    previousEnd: periodDateFormat.format(new Date(proposed.getTime() - dayInMilliseconds)),
  };
}

export function SalaryPeriodForm({ defaultDate, latestStartDate, children }: {
  defaultDate: string;
  latestStartDate?: string;
  children: ReactNode;
}) {
  const [confirmation, setConfirmation] = useState<{ date: string; latestStartDate?: string; warning: ReturnType<typeof shortPeriodWarning> } | null>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmedDate = useRef<string | null>(null);
  const currentConfirmation = confirmation?.latestStartDate === latestStartDate ? confirmation : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (currentConfirmation && !dialog.open) dialog.showModal();
    else if (!currentConfirmation && dialog.open) dialog.close();
  }, [currentConfirmation]);

  return (
    <ActionForm action={createPeriodAction} submit="Mulai periode" className="form-grid" onSubmit={(event) => {
      const date = dateInput.current?.value ?? "";
      const warning = latestStartDate ? shortPeriodWarning(latestStartDate, date) : null;
      if ((!latestStartDate || warning) && confirmedDate.current !== date) {
        event.preventDefault();
        setConfirmation({ date, latestStartDate, warning });
      } else {
        setConfirmation(null);
      }
    }}>
      <label>Tanggal gaji masuk (awal periode)<input ref={dateInput} name="date" type="date" defaultValue={defaultDate} onChange={() => setConfirmation(null)} required /></label>
      {children}
      <dialog ref={dialogRef} className="salary-period-dialog" role="alertdialog" aria-labelledby="salary-period-title" aria-describedby="salary-period-message" onCancel={() => setConfirmation(null)}>
        {currentConfirmation && <>
          <h3 id="salary-period-title">{currentConfirmation.warning ? "Periode berjalan belum genap sebulan" : "Mulai periode pertama?"}</h3>
          <div id="salary-period-message" className="salary-period-message">
            {currentConfirmation.warning ? <>
              <p>Baru <strong>{currentConfirmation.warning.elapsedDays} hari</strong> sejak awal periode terakhir. Jika dilanjutkan, periode tersebut akan berakhir pada <strong>{currentConfirmation.warning.previousEnd}</strong>.</p>
              <p>Jika uang ini adalah bonus, catat sebagai <strong>Pemasukan</strong> di menu <strong>Transaksi</strong> agar periode berjalan tetap terbuka.</p>
            </> : <p>Periode pertama akan dimulai pada <strong>{periodDateFormat.format(new Date(`${currentConfirmation.date}T00:00:00Z`))}</strong>. Gaji akan dicatat sebagai pemasukan di rekening yang dipilih.</p>}
          </div>
          <div className="salary-period-warning-actions">
            <button type="button" className="button secondary" autoFocus onClick={() => setConfirmation(null)}>Batal</button>
            <button type="button" className="button" onClick={(event) => {
              confirmedDate.current = currentConfirmation.date;
              event.currentTarget.form?.requestSubmit();
              confirmedDate.current = null;
            }}>{currentConfirmation.warning ? "Tetap mulai periode baru" : "Mulai periode pertama"}</button>
          </div>
        </>}
      </dialog>
    </ActionForm>
  );
}

export function AddTemplateAllocation() {
  const [adding, setAdding] = useState(false);

  return adding
    ? <TemplateAllocationEditor close={() => setAdding(false)} />
    : <button type="button" className="button" onClick={() => setAdding(true)}>Tambah alokasi</button>;
}

export function TemplateAllocationCard({ item, formattedAmount }: {
  item: { id: number; name: string; amount: number };
  formattedAmount: string;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <article className="allocation template-card">
      <div className="template-heading">
        <h3>{item.name}</h3>
        <p className="template-amount">{formattedAmount}</p>
      </div>
      <details name="template-allocations" className="inline-details" open={editing} onToggle={(event) => setEditing(event.currentTarget.open)}>
        <summary>Ubah atau hapus alokasi</summary>
        {editing && <div className="allocation-edit-layout">
          <TemplateAllocationEditor item={item} close={() => setEditing(false)} />
          <ActionForm action={deleteTemplateAction} className="delete-form" submit="Hapus alokasi" buttonClass="button danger" confirm={`Hapus alokasi "${item.name}" dari anggaran awal? Alokasi pada periode yang sudah ada tidak berubah.`}>
            <input type="hidden" name="id" value={item.id} />
          </ActionForm>
        </div>}
      </details>
    </article>
  );
}

function TemplateAllocationEditor({ item, close }: {
  item?: { id: number; name: string; amount: number };
  close: () => void;
}) {
  const showSuccess = useContext(SuccessToastContext);
  const [name, setName] = useState(item?.name ?? "");
  const [amount, setAmount] = useState(item ? String(item.amount) : "");
  const [state, dispatch, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const action = item ? updateTemplateAction : createTemplateAction;
    const result = await action(previous, data);
    if (result.success) {
      showSuccess(result.success);
      close();
    }
    return result;
  }, {});

  return (
    <form action={dispatch} className="allocation-form">
      {item && <input type="hidden" name="id" value={item.id} />}
      <label>Nama alokasi<input name="name" autoFocus required value={name} onChange={(event) => setName(event.target.value)} readOnly={pending} /></label>
      <label>Nominal (Rp)<input name="amount" type="number" min={0} step={1} required value={amount} onChange={(event) => setAmount(event.target.value)} readOnly={pending} /></label>
      <div className="allocation-form-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={() => close()}>Batal</button>
        <button type="submit" className="button" disabled={pending}>{pending ? "Menyimpan…" : "Simpan"}</button>
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
    </form>
  );
}

type TransactionFields = {
  id?: number;
  type?: TransactionType;
  date: string;
  amount?: number;
  fromAccountId?: number | null;
  toAccountId?: number | null;
  allocationId?: number | null;
  description?: string;
  adminFeeAmount?: number | null;
};

type PeriodOptions = { startDate: string; endDate: string | null; allocations: { id: number; name: string }[] };

export function TransactionForm({ initial, accounts, periods }: {
  initial: TransactionFields;
  accounts: { id: number; name: string }[];
  periods: PeriodOptions[];
}) {
  const [type, setType] = useState<TransactionType>(initial.type ?? "OUT");
  const [date, setDate] = useState(initial.date);
  const [allocationId, setAllocationId] = useState(initial.allocationId?.toString() ?? "");
  const [amount, setAmount] = useState(initial.amount?.toString() ?? "");
  const [hasAdminFee, setHasAdminFee] = useState(initial.adminFeeAmount != null);
  const [adminFeeAmount, setAdminFeeAmount] = useState(initial.adminFeeAmount?.toString() ?? "");
  const [description, setDescription] = useState(initial.description ?? "");
  const [from, setFrom] = useState(initial.fromAccountId?.toString() ?? "");
  const [to, setTo] = useState(initial.toAccountId?.toString() ?? "");
  const period = periods.find((item) => date >= item.startDate && (!item.endDate || date <= item.endDate));
  const allocations = period?.allocations ?? [];
  const editing = initial.id !== undefined;
  const showSuccess = useContext(SuccessToastContext);
  const [state, dispatch, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const result = await saveTransactionAction(previous, form);
    if (result.success) {
      showSuccess(result.success);
      if (!editing) {
        setAmount("");
        setDescription("");
        setHasAdminFee(false);
        setAdminFeeAmount("");
      }
    }
    return result;
  }, {});

  return (
    <>
      <form action={dispatch} className="form-grid">
        {editing && <input type="hidden" name="id" value={initial.id} />}
        <label>Jenis
          <select name="type" value={type} onChange={(event) => setType(event.target.value as TransactionType)}>
            <option value="OUT">Pengeluaran</option>
            <option value="IN">Pemasukan</option>
            <option value="TRANSFER">Transfer</option>
          </select>
        </label>
        <label>Tanggal
          <input type="date" name="date" required value={date} onChange={(event) => {
            const nextDate = event.target.value;
            if (!period || nextDate < period.startDate || (period.endDate && nextDate > period.endDate)) setAllocationId("");
            setDate(nextDate);
          }} />
        </label>
        <label>Nominal (Rp)<input name="amount" type="number" min={1} step={1} required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <label>{type === "IN" ? "Sumber pemasukan" : "Catatan (opsional)"}
          <input name="description" required={type === "IN"} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        {type !== "IN" && <label>Rekening asal
          <select name="fromAccountId" required value={from} onChange={(event) => {
            const next = event.target.value;
            setFrom(next);
            if (type === "TRANSFER" && next === to) setTo("");
          }}>
            <option value="">Pilih rekening</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>}
        {type !== "OUT" && <label>Rekening tujuan
          <select name="toAccountId" required value={type === "TRANSFER" && from === to ? "" : to} onChange={(event) => setTo(event.target.value)}>
            <option value="">Pilih rekening</option>
            {accounts.filter((account) => type !== "TRANSFER" || String(account.id) !== from).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>}
        {type === "OUT" && <label>Alokasi
          <select name="allocationId" disabled={!allocations.length} value={allocations.some((item) => String(item.id) === allocationId) ? allocationId : ""} onChange={(event) => setAllocationId(event.target.value)}>
            <option value="">Di luar alokasi</option>
            {allocations.map((allocation) => <option key={allocation.id} value={allocation.id}>{allocation.name}</option>)}
          </select>
          <span className="hint">{allocations.length ? "Pilihan alokasi mengikuti tanggal pengeluaran."
            : !date ? "Isi tanggal pengeluaran untuk melihat alokasi."
            : !periods.length ? "Belum ada periode gaji. Buat periode di menu Periode Gaji agar alokasi tersedia."
            : !period ? "Tanggal ini tidak masuk periode gaji. Pilih tanggal dalam periode gaji untuk memakai alokasi."
            : "Periode gaji ini belum memiliki alokasi."}</span>
        </label>}
        {type === "TRANSFER" && <p className="hint full">Gunakan transfer antar-rekening sendiri.</p>}
        <label className="checkbox full">
          <input type="checkbox" name="hasAdminFee" checked={hasAdminFee} onChange={(event) => setHasAdminFee(event.target.checked)} />
          Ada biaya admin?
        </label>
        {hasAdminFee && <label>Nominal biaya admin (Rp)
          <input name="adminFeeAmount" type="number" min={1} step={1} required value={adminFeeAmount} onChange={(event) => setAdminFeeAmount(event.target.value)} />
          <span className="hint">Dicatat sebagai pengeluaran terpisah dari rekening {type === "IN" ? "tujuan" : "asal"}.</span>
        </label>}
        <div className="form-submit"><button className="button" disabled={pending}>{pending ? "Memproses…" : editing ? "Simpan perubahan" : "Tambah transaksi"}</button></div>
        {!pending && state.error && <p className="notice error" role="alert">{state.error}</p>}
      </form>
      {editing && <ActionForm action={deleteTransactionAction} className="delete-form" submit="Hapus transaksi" buttonClass="button danger" confirm={initial.adminFeeAmount != null ? "Hapus transaksi ini beserta biaya adminnya? Saldo yang tercatat akan dihitung ulang." : "Hapus transaksi ini? Saldo yang tercatat akan dihitung ulang."}>
        <input type="hidden" name="id" value={initial.id} />
      </ActionForm>}
    </>
  );
}
