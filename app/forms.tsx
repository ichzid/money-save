"use client";

import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode, SubmitEventHandler } from "react";
import type { TransactionType } from "../lib/finance";
import { createAllocationAction, createPeriodAction, createTemplateAction, deleteTemplateAction, deleteTransactionAction, saveTransactionAction, updateAllocationAction, updateTemplateAction } from "./actions";

type FormState = { error?: string; success?: string; nextPath?: string };
type FormAction = (state: FormState, data: FormData) => Promise<FormState>;
type Toast = { id: number; message: string };

export function AdminFeeFilter({ checked }: { checked: boolean }) {
  const router = useRouter();
  return <div className="checkbox">
    <input id="show-admin" type="checkbox" checked={checked} onChange={event => {
      const url = new URL(window.location.href);
      if (event.currentTarget.checked) url.searchParams.set("admin", "1");
      else url.searchParams.delete("admin");
      router.replace(url.pathname + url.search, { scroll: false });
    }} aria-labelledby="show-admin-label" />
    <span id="show-admin-label">Tampilkan biaya admin?</span>
  </div>;
}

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

export function ActionForm({ action, children, className, submit, buttonClass = "button", confirm, onSubmit, closeDetailsOnSuccess }: {
  action: FormAction;
  closeDetailsOnSuccess?: boolean;
  children: ReactNode;
  className?: string;
  submit: string | null;
  buttonClass?: string;
  confirm?: string;
  onSubmit?: SubmitEventHandler<HTMLFormElement>;
}) {
  const showSuccess = useContext(SuccessToastContext);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch, pending] = useActionState(async (previous: FormState, data: FormData) => {
    const result = await action(previous, data);
    if (result.success) {
      if (closeDetailsOnSuccess) formRef.current?.closest("details")?.removeAttribute("open");
      showSuccess(result.success);
    }
    if (result.nextPath) router.push(result.nextPath);
    return result;
  }, {});
  return (
    <form ref={formRef} action={dispatch} className={className} onSubmit={(event) => {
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

function groupRupiah(value: string) {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function MoneyInput({ name, defaultValue, value, onValueChange, readOnly, min }: {
  name: string;
  defaultValue?: number;
  value?: string;
  onValueChange?: (amount: string) => void;
  readOnly?: boolean;
  min?: 0 | 1;
}) {
  const [local, setLocal] = useState(String(defaultValue ?? ""));
  const raw = value ?? local;
  const formatted = groupRupiah(raw);
  return <>
    <input type="text" inputMode={min === undefined ? "text" : "numeric"} required readOnly={readOnly}
      value={formatted} maxLength={22} pattern={min === 1 ? "[1-9][0-9.]*" : min === 0 ? "[0-9.]+" : "-?[0-9.]+"}
      title={min === 1 ? "Masukkan nominal minimal Rp1" : "Masukkan rupiah utuh"}
      onChange={event => {
        const input = event.currentTarget;
        const cursor = input.selectionStart ?? input.value.length;
        const before = input.value.slice(0, cursor).replaceAll(".", "");
        let next = input.value.replaceAll(".", "");
        if (!(min === undefined ? /^-?\d*$/ : /^\d*$/).test(next)) return;
        let position = before.length;
        // Saat pemisah terhapus, hapus digit di sebelahnya agar kursor tidak tersangkut.
        if (next === raw && input.value.length < formatted.length) {
          if ((event.nativeEvent as InputEvent).inputType === "deleteContentBackward") position--;
          next = next.slice(0, position) + next.slice(position + 1);
        }
        const normalized = next.replace(/^(-?)0+(?=\d)/, "$1");
        if (!Number.isSafeInteger(Number(normalized)) && normalized !== "-") return;
        position = Math.max(0, position - (next.length - normalized.length));
        input.value = groupRupiah(normalized);
        let caret = 0;
        while (position > 0 && caret < input.value.length) {
          if (input.value[caret++] !== ".") position--;
        }
        input.setSelectionRange(caret, caret);
        (onValueChange ?? setLocal)(normalized);
      }} />
    <input type="hidden" name={name} value={raw} />
  </>;
}

export function TargetFields({ mode, value }: { mode: "amount" | "percent"; value: number }) {
  const [unit, setUnit] = useState(mode);
  return <>
    <label>Satuan<select name="mode" value={unit} onChange={event => setUnit(event.target.value === "percent" ? "percent" : "amount")}>
      <option value="amount">Rupiah</option><option value="percent">Persen dari gaji</option>
    </select></label>
    <label>Nilai target{unit === "amount"
      ? <MoneyInput name="value" min={0} defaultValue={mode === unit ? value : undefined} />
      : <input name="value" type="number" min={0} max={100} step="any" required defaultValue={mode === unit ? value : undefined} />}
    </label>
  </>;
}

type DraftAllocation = { id: number; name: string; amount: number };
const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export function SalaryPeriodForm({ defaultDate, latestStartDate, initialAllocations, children }: {
  initialAllocations: DraftAllocation[];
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

  const [allocations, setAllocations] = useState(initialAllocations);
  const [editor, setEditor] = useState<number | "new" | null>(null);
  const nextId = useRef(-1);
  const total = allocations.reduce((sum, item) => sum + item.amount, 0);
  function saveDraft(name: string, amount: number) {
    if (editor === "new") {
      setAllocations([...allocations, { id: nextId.current--, name, amount }]);
    } else {
      setAllocations(allocations.map(item => item.id === editor ? { ...item, name, amount } : item));
    }
    setEditor(null);
  }

  return <>
    <ActionForm action={createPeriodAction} submit="Mulai periode" className="form-grid" onSubmit={(event) => {
      const date = dateInput.current?.value ?? "";
      const warning = latestStartDate ? shortPeriodWarning(latestStartDate, date) : null;
      if (confirmedDate.current !== date) {
        event.preventDefault();
        setConfirmation({ date, latestStartDate, warning });
      } else {
        setConfirmation(null);
      }
    }}>
      <label>Tanggal gaji masuk (awal periode)<input ref={dateInput} name="date" type="date" defaultValue={defaultDate} onChange={() => setConfirmation(null)} required /></label>
      {children}
      <input type="hidden" name="allocationCount" value={allocations.length} />
      {allocations.map(({ id, name, amount }) => <div hidden key={id}>
        <input type="hidden" name="allocationName" value={name} />
        <input type="hidden" name="allocationAmount" value={amount} />
      </div>)}
      <dialog ref={dialogRef} className="salary-period-dialog" role="alertdialog" aria-labelledby="salary-period-title" aria-describedby="salary-period-message" onCancel={() => setConfirmation(null)}>
        {currentConfirmation && <>
          <h3 id="salary-period-title">{currentConfirmation.warning ? "Periode berjalan belum genap sebulan" : latestStartDate ? "Mulai periode baru?" : "Mulai periode pertama?"}</h3>
          <div id="salary-period-message" className="salary-period-message">
            {currentConfirmation.warning ? <>
              <p>Baru <strong>{currentConfirmation.warning.elapsedDays} hari</strong> sejak awal periode terakhir. Jika dilanjutkan, periode tersebut akan berakhir pada <strong>{currentConfirmation.warning.previousEnd}</strong>.</p>
              <p>Jika uang ini adalah bonus, catat sebagai <strong>Pemasukan</strong> di menu <strong>Transaksi</strong> agar periode berjalan tetap terbuka.</p>
            </> : null}
            <p>Periode dimulai pada <strong>{periodDateFormat.format(new Date(`${currentConfirmation.date}T00:00:00Z`))}</strong> dengan total alokasi <strong>{rupiah.format(total)}</strong>. Gaji akan dicatat sebagai pemasukan di rekening yang dipilih.</p>
            {editor !== null && <p><strong>Perubahan yang belum disimpan tidak akan disertakan.</strong> Pilih Batal untuk kembali dan simpan perubahan alokasi terlebih dahulu.</p>}
          </div>
          <div className="salary-period-warning-actions">
            <button type="button" className="button secondary" autoFocus onClick={() => setConfirmation(null)}>Batal</button>
            <button type="button" className="button" onClick={(event) => {
              confirmedDate.current = currentConfirmation.date;
              event.currentTarget.form?.requestSubmit();
              confirmedDate.current = null;
            }}>{currentConfirmation.warning ? "Tetap mulai periode baru" : "Ya, mulai periode"}</button>
          </div>
        </>}
      </dialog>
    </ActionForm>
    <section className="section-divider">
      <div className="panel-heading">
        <h2>Alokasi periode baru</h2>
        <button className="button" type="button" disabled={editor === "new"} onClick={() => setEditor("new")}>Tambah</button>
      </div>
      <p className="hint">Daftar awal mengikuti {latestStartDate ? "periode berjalan" : "anggaran awal"}. Perubahan hanya disimpan untuk periode baru saat Anda memilih Mulai periode.</p>
      {editor === "new" && <AllocationEditor saveDraft={saveDraft} close={() => setEditor(null)} />}
      <div className="panel-toolbar"><span>Total rencana alokasi</span><strong>{rupiah.format(total)}</strong></div>
      {!allocations.length && <p className="empty">Periode baru akan dimulai tanpa pos alokasi.</p>}
      <div className="allocation-list">{allocations.map(item => (
        <TemplateAllocationCard key={item.id} item={item} formattedAmount={rupiah.format(item.amount)} draft={{
          editing: editor === item.id,
          setEditing: open => setEditor(current => open ? item.id : current === item.id ? null : current),
          save: saveDraft,
          remove: () => {
            if (!window.confirm(`Hapus alokasi "${item.name}" dari rencana periode baru?`)) return;
            setAllocations(allocations.filter(entry => entry.id !== item.id));
            setEditor(null);
          },
        }} />
      ))}</div>
    </section>
  </>;
}

export function PeriodAllocationHeader({ periodId, isPast }: { periodId: number; isPast: boolean }) {
  const [adding, setAdding] = useState(false);
  return <>
    <div className="panel-heading">
      <h2>Alokasi gaji</h2>
      <button type="button" className="button" aria-expanded={adding} disabled={adding} onClick={() => setAdding(true)}>Tambah alokasi baru</button>
    </div>
    {isPast && <p className="hint">Ini periode lama. Perubahan nama dan nominal hanya berlaku untuk periode ini.</p>}
    {adding && <AllocationEditor periodId={periodId} close={() => setAdding(false)} />}
  </>;
}

export function AddTemplateAllocation() {
  const [adding, setAdding] = useState(false);

  return adding
    ? <AllocationEditor close={() => setAdding(false)} />
    : <button type="button" className="button" onClick={() => setAdding(true)}>Tambah alokasi</button>;
}

export function TemplateAllocationCard({ item, formattedAmount, draft }: {
  item: DraftAllocation;
  formattedAmount: string;
  draft?: {
    editing: boolean;
    setEditing: (open: boolean) => void;
    save: (name: string, amount: number) => void;
    remove: () => void;
  };
}) {
  const [localEditing, setLocalEditing] = useState(false);
  const editing = draft?.editing ?? localEditing;
  const setEditing = draft?.setEditing ?? setLocalEditing;

  return (
    <article className="allocation template-card">
      <div className="template-heading">
        <h3>{item.name}</h3>
        <p className="template-amount">{formattedAmount}</p>
      </div>
      <details name="template-allocations" className="inline-details" open={editing} onToggle={event => {
        if (editing !== event.currentTarget.open) setEditing(event.currentTarget.open);
      }}>
        <summary>Ubah atau hapus alokasi</summary>
        {editing && <div className="allocation-edit-layout">
          <AllocationEditor item={item} saveDraft={draft?.save} close={() => setEditing(false)} />
          {draft ? <button type="button" className="delete-form allocation-delete" onClick={draft.remove}>Hapus</button> :
            <ActionForm action={deleteTemplateAction} className="delete-form" submit="Hapus alokasi" buttonClass="button danger" confirm={`Hapus alokasi "${item.name}" dari anggaran awal? Alokasi pada periode yang sudah ada tidak berubah.`}>
              <input type="hidden" name="id" value={item.id} />
            </ActionForm>}
        </div>}
      </details>
    </article>
  );
}

export function PeriodAllocationEditor({ item, periodId, children }: {
  item: DraftAllocation;
  periodId: number;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return <details className="inline-details" name={`ubah-alokasi-${periodId}`} open={editing}
    onToggle={event => setEditing(event.currentTarget.open)}>
    <summary aria-label={`Ubah atau hapus alokasi ${item.name}`}>Ubah atau hapus alokasi</summary>
    {editing && <div className="allocation-edit-layout">
      <AllocationEditor item={item} periodId={periodId} close={() => setEditing(false)} />
      {children}
    </div>}
  </details>;
}

function AllocationEditor({ item, periodId, close, saveDraft }: {
  saveDraft?: (name: string, amount: number) => void;
  periodId?: number;
  item?: DraftAllocation;
  close: () => void;
}) {
  const showSuccess = useContext(SuccessToastContext);
  const editingAllocation = item !== undefined && (periodId !== undefined || saveDraft !== undefined);
  const [name, setName] = useState(item?.name ?? "");
  const [amount, setAmount] = useState(item ? String(item.amount) : "");
  const [state, dispatch, pending] = useActionState(async (previous: FormState, data: FormData) => {
    if (saveDraft) {
      if (!name.trim()) return { error: "Nama alokasi wajib diisi." };
      if (!Number.isSafeInteger(Number(amount)) || Number(amount) < 0) return { error: "Nominal alokasi tidak valid." };
      saveDraft(name.trim(), Number(amount));
      return {};
    }
    const action = periodId !== undefined
      ? (item ? updateAllocationAction : createAllocationAction)
      : (item ? updateTemplateAction : createTemplateAction);
    const result = await action(previous, data);
    if (result.success) {
      showSuccess(result.success);
      close();
    }
    return result;
  }, {});

  return (
    <form action={dispatch} className="allocation-form">
      {periodId !== undefined && <input type="hidden" name="periodId" value={periodId} />}
      {item && <input type="hidden" name="id" value={item.id} />}
      <label>{editingAllocation ? "Nama" : "Nama alokasi"}<input name="name" autoFocus required maxLength={30} value={name} onChange={(event) => setName(event.target.value)} readOnly={pending} /></label>
      <label>{editingAllocation ? "Nominal" : "Nominal (Rp)"}<MoneyInput name="amount" min={0} value={amount} onValueChange={setAmount} readOnly={pending} /></label>
      <div className="allocation-form-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={close}>Batal</button>
        <button type="submit" className="button" disabled={pending}>{pending ? "Menyimpan…" : editingAllocation ? "Simpan perubahan" : "Simpan"}</button>
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
    </form>
  );
}

type TransactionFields = {
  id?: number;
  type?: TransactionType;
  date: string;
  time?: string | null;
  amount?: number;
  fromAccountId?: number | null;
  toAccountId?: number | null;
  allocationId?: number | null;
  description?: string;
  adminFeeAmount?: number | null;
};

type PeriodOptions = { startDate: string; endDate: string | null; allocations: { id: number; name: string }[] };

type TransactionFormProps = {
  initial: TransactionFields;
  accounts: { id: number; name: string }[];
  periods: PeriodOptions[];
};

export function TransactionForm(props: TransactionFormProps) {
  const [revision, setRevision] = useState(0);
  return <TransactionEditor key={revision} {...props} reset={() => setRevision(value => value + 1)} />;
}

const optionNames = new Intl.Collator("id-ID", { sensitivity: "base" });

function byName(a: { name: string }, b: { name: string }) {
  return optionNames.compare(a.name, b.name);
}

function TransactionEditor({ initial, accounts, periods, reset }: TransactionFormProps & { reset: () => void }) {
  const [type, setType] = useState<TransactionType>(initial.type ?? "OUT");
  const [dateTime, setDateTime] = useState(`${initial.date}T${initial.time ?? "00:00"}`);
  const date = dateTime.slice(0, 10);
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
  const formRef = useRef<HTMLFormElement>(null);
  function closeEditor() {
    formRef.current?.closest("details")?.removeAttribute("open");
    reset();
  }
  const showSuccess = useContext(SuccessToastContext);
  const [state, dispatch, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const result = await saveTransactionAction(previous, form);
    if (result.success) {
      showSuccess(result.success);
      if (editing) {
        closeEditor();
      } else {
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
      <form ref={formRef} id={editing ? `edit-transaction-${initial.id}` : undefined} action={dispatch} className={type === "OUT" ? "form-grid expense-form" : "form-grid"}>
        {editing && <input type="hidden" name="id" value={initial.id} />}
        <label>Jenis
          <select name="type" value={type} onChange={(event) => setType(event.target.value as TransactionType)}>
            <option value="OUT">Pengeluaran</option>
            <option value="IN">Pemasukan</option>
            <option value="TRANSFER">Transfer</option>
          </select>
        </label>
        <label>Tanggal dan jam (WIB)
          <input type="datetime-local" name="dateTime" required value={dateTime} onChange={(event) => {
            const nextDate = event.target.value.slice(0, 10);
            if (nextDate && (!period || nextDate < period.startDate || (period.endDate && nextDate > period.endDate))) setAllocationId("");
            setDateTime(event.target.value);
          }} />
        </label>
        <label>Nominal (Rp)<MoneyInput name="amount" min={1} value={amount} onValueChange={setAmount} /></label>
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
            {[...accounts].sort(byName).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>}
        {type !== "OUT" && <label>Rekening tujuan
          <select name="toAccountId" required value={type === "TRANSFER" && from === to ? "" : to} onChange={(event) => setTo(event.target.value)}>
            <option value="">Pilih rekening</option>
            {accounts.filter((account) => type !== "TRANSFER" || String(account.id) !== from).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>}
        {type === "OUT" && <label className="expense-allocation">Alokasi
          <select name="allocationId" disabled={!allocations.length} value={allocations.some((item) => String(item.id) === allocationId) ? allocationId : ""} onChange={(event) => setAllocationId(event.target.value)}>
            <option value="">Di luar alokasi</option>
            {[...allocations].sort(byName).map((allocation) => <option key={allocation.id} value={allocation.id}>{allocation.name}</option>)}
          </select>
          {!allocations.length && <span className="hint">{!date ? "Isi tanggal pengeluaran untuk melihat alokasi."
            : !periods.length ? "Belum ada periode gaji. Buat periode di menu Gaji dan Alokasi agar alokasi tersedia."
            : !period ? "Tanggal ini tidak masuk periode gaji. Pilih tanggal dalam periode gaji untuk memakai alokasi."
            : "Periode gaji ini belum memiliki alokasi."}</span>}
        </label>}
        {type === "TRANSFER" && <p className="hint full">Gunakan transfer antar-rekening sendiri.</p>}
        <div className="checkbox full">
          <input type="checkbox" name="hasAdminFee" aria-label="Ada biaya admin?" checked={hasAdminFee} onChange={(event) => setHasAdminFee(event.target.checked)} />
          Ada biaya admin?
        </div>
        {hasAdminFee && <label>Nominal biaya admin (Rp)
          <MoneyInput name="adminFeeAmount" min={1} value={adminFeeAmount} onValueChange={setAdminFeeAmount} />
          <span className="hint">Dicatat sebagai pengeluaran terpisah dari rekening {type === "IN" ? "tujuan" : "asal"}.</span>
        </label>}
        {!editing && <div className="form-submit"><button className="button" disabled={pending}>{pending ? "Memproses…" : "Tambah transaksi"}</button></div>}
        {!pending && state.error && <p className="notice error" role="alert">{state.error}</p>}
      </form>
      {editing && <div className="transaction-actions">
        <button type="button" className="button secondary" disabled={pending} onClick={closeEditor}>Batal</button>
        <button type="submit" form={`edit-transaction-${initial.id}`} className="button" disabled={pending}>{pending ? "Memproses…" : "Simpan perubahan"}</button>
        <ActionForm action={deleteTransactionAction} closeDetailsOnSuccess className="delete-form" submit="Hapus" buttonClass="button danger" confirm={initial.adminFeeAmount != null ? "Hapus transaksi ini beserta biaya adminnya? Saldo yang tercatat akan dihitung ulang." : "Hapus transaksi ini? Saldo yang tercatat akan dihitung ulang."}>
          <input type="hidden" name="id" value={initial.id} />
        </ActionForm>
      </div>}
    </>
  );
}
