import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "../lib/auth";
import { getFinance } from "../lib/finance";
import type { Account, FinanceSnapshot, Period, TransactionType } from "../lib/finance";
import {
  archiveAccountAction, createAccountAction, deleteAccountAction, deleteAllocationAction, logoutAction, reconcileAction,
  restoreAccountAction, setTargetAction, updateAccountAction, updateUsernameAction,
} from "./actions";
import { ActionForm, AddTemplateAllocation, AdminFeeFilter, MoneyInput, PeriodAllocationEditor, PeriodAllocationHeader, SalaryPeriodForm, TargetFields, TemplateAllocationCard, TransactionForm } from "./forms";

type Query = Record<string, string | string[] | undefined>;
const views = {
  ringkasan: { title: "Ringkasan", subtitle: "Pantau pengeluaran, pemakaian alokasi, dan saldo rekening." },
  "gaji-dan-alokasi": { title: "Gaji dan Alokasi", subtitle: "Catat gaji, atur target tabungan, dan kelola alokasi tiap periode." },
  transaksi: { title: "Transaksi", subtitle: "Catat dan telusuri arus uang di semua rekening." },
  rekening: { title: "Rekening", subtitle: "Kelola rekening dan bandingkan saldo catatan dengan saldo aktual." },
  pengaturan: { title: "Pengaturan pengguna", subtitle: "Ubah nama pengguna yang Anda pakai untuk masuk." },
} as const;
const navigation = ["ringkasan", "gaji-dan-alokasi", "transaksi", "rekening"] as const;
const navigationIcons: Record<(typeof navigation)[number], string> = {
  ringkasan: "M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z",
  "gaji-dan-alokasi": "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M16 3v4 M8 3v4 M3 10h18",
  transaksi: "M4 8h16m-4-4 4 4-4 4 M20 16H4m4-4-4 4 4 4",
  rekening: "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6 M22 12h-5a2 2 0 0 0 0 4h5",
};
const types: Record<TransactionType, string> = { IN: "Pemasukan", OUT: "Pengeluaran", TRANSFER: "Transfer" };
const accountTypes = { bank: "Bank", ewallet: "Dompet digital", cash: "Tunai" };
const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" });
const checkFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });

function dateLabel(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function periodLabel(period: Period) {
  return `${dateLabel(period.startDate)} — ${period.endDate ? dateLabel(period.endDate) : "berjalan"}`;
}

function queryValue(query: Query, key: string) {
  const value = query[key];
  return typeof value === "string" ? value : "";
}

function panelClass(extra?: string) {
  return extra ? `panel ${extra}` : "panel";
}

function Panel({ title, children, className, id, action }: { title: string; children: ReactNode; className?: string; id?: string; action?: ReactNode }) {
  return <section className={panelClass(className)} id={id}>
    {action ? <div className="panel-heading"><h2>{title}</h2>{action}</div> : <h2>{title}</h2>}
    {children}
  </section>;
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

function Metric({ title, value, hint, tone }: { title: string; value: number; hint?: string; tone?: string }) {
  return <div className={`metric${tone ? ` ${tone}` : ""}`}>
    <dt>{title}</dt><dd>{rupiah.format(value)}</dd>{hint && <dd className="hint">{hint}</dd>}
  </div>;
}

function AccountOptions({ accounts }: { accounts: Account[] }) {
  return <>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</>;
}

function PeriodPicker({ view, periods, selected }: { view: "ringkasan" | "gaji-dan-alokasi"; periods: Period[]; selected: Period }) {
  return <form action="/" method="get" className="picker">
    <input type="hidden" name="view" value={view} />
    <label>Periode yang ditampilkan
      <select name="periode" defaultValue={selected.id} key={selected.id}>
        {periods.map((period) => <option key={period.id} value={period.id}>{periodLabel(period)}</option>)}
      </select>
    </label>
    <button className="button secondary">Tampilkan</button>
  </form>;
}

function PeriodMetrics({ period }: { period: Period }) {
  const over = period.allocations.filter((allocation) => allocation.remaining < 0);
  return <dl className="metric-grid">
    <Metric title="Gaji bersih" value={period.salary} tone="featured" />
    <Metric title="Total rencana alokasi" value={period.allocationTotal} />
    <Metric title="Target tabungan" value={period.targetAmount} hint={period.targetMode === "percent" ? `${numberFormat.format(period.targetValue)}% dari gaji` : undefined} />
    <Metric title={period.unallocated < 0 ? "Kekurangan rencana" : "Dana belum dialokasikan"} value={Math.abs(period.unallocated)} tone={period.unallocated < 0 ? "warn" : ""} hint="Gaji − alokasi − target" />
    <Metric title="Tabungan tercatat" value={period.savings} tone={period.savings < 0 ? "warn" : "positive"} hint={period.targetAmount > 0 ? `${numberFormat.format(period.savings / period.targetAmount * 100)}% dari target` : "Belum ada target"} />
    <Metric title="Melebihi anggaran" value={over.reduce((sum, allocation) => sum - allocation.remaining, 0)} tone={over.length ? "warn" : ""} hint={`${over.length} alokasi melebihi anggaran`} />
    <Metric title="Di luar alokasi" value={period.outsideAllocation} hint="Pengeluaran tanpa alokasi pada periode ini" />
  </dl>;
}

function AllocationList({ period, edit = false }: { period: Period; edit?: boolean }) {
  return <div className={edit ? "allocation-list" : "allocation-usage"}>{period.allocations.map((allocation) => (
    <article className="allocation" key={allocation.id}>
      {edit ? <div className="allocation-heading"><h3>{allocation.name}</h3>{allocation.remaining < 0 && <span className="badge warn">Melebihi anggaran</span>}</div> : <>
        <h3 title={allocation.name}>{allocation.name}</h3>
        <progress
          aria-label={`Pemakaian ${allocation.name}`}
          aria-valuetext={`${rupiah.format(allocation.used)} dari ${rupiah.format(allocation.amount)}`}
          className={allocation.remaining < 0 ? "warn" : ""}
          max={allocation.amount || 1}
          value={Math.min(allocation.used, allocation.amount || 1)}
        />
        <strong className={allocation.remaining < 0 ? "warn" : ""}>
          {allocation.amount > 0 ? `${numberFormat.format(allocation.used / allocation.amount * 100)}%` : allocation.used > 0 ? "Lebih" : "0%"}
        </strong>
      </>}
      {edit && <dl className="detail-grid">
        <div><dt>Rencana</dt><dd>{rupiah.format(allocation.amount)}</dd></div>
        <div><dt>Terpakai</dt><dd>{rupiah.format(allocation.used)}</dd></div>
        <div><dt>{allocation.remaining < 0 ? "Kelebihan" : "Sisa"}</dt><dd className={allocation.remaining < 0 ? "warn" : ""}>{rupiah.format(Math.abs(allocation.remaining))}</dd></div>
      </dl>}
      {edit && <PeriodAllocationEditor item={allocation} periodId={period.id}>
        {allocation.used === 0 && <ActionForm action={deleteAllocationAction} className="delete-form" submit="Hapus" buttonClass="allocation-delete" confirm={`Hapus alokasi "${allocation.name}" dari periode ini?`}>
          <input type="hidden" name="id" value={allocation.id} />
        </ActionForm>}
      </PeriodAllocationEditor>}
    </article>
  ))}</div>;
}

function ExpenseList({ data, query }: { data: FinanceSnapshot; query: Query }) {
  const range = queryValue(query, "pengeluaran");
  const showAdmin = queryValue(query, "admin") === "1";
  const tabs = { harian: "Harian", mingguan: "Mingguan", bulanan: "Bulanan" };
  const active = range === "mingguan" || range === "bulanan" ? range : "harian";
  const end = today();
  const startDate = new Date(`${end}T00:00:00Z`);
  if (active === "mingguan") startDate.setUTCDate(startDate.getUTCDate() - (startDate.getUTCDay() + 6) % 7);
  if (active === "bulanan") startDate.setUTCDate(1);
  const start = startDate.toISOString().slice(0, 10);
  const expenses = data.transactions.filter(({ type, date, adminForId }) =>
    type === "OUT" && date >= start && date <= end && (showAdmin || adminForId === null));
  const accounts = new Map(data.accounts.map(({ id, name }) => [id, name]));
  const allocations = new Map(data.periods.flatMap(period => period.allocations.map(({ id, name }) => [id, name] as const)));

  const totals = new Map<string, number>();
  const rows = expenses.map(entry => {
    const allocation = entry.allocationId === null ? "Di luar alokasi" : allocations.get(entry.allocationId) ?? "Di luar alokasi";
    totals.set(allocation, (totals.get(allocation) ?? 0) + entry.amount);
    return { entry, allocation };
  });

  return <Panel title="Daftar pengeluaran" action={<nav className="expense-tabs" aria-label="Rentang pengeluaran">
    {Object.entries(tabs).map(([key, label]) => <Link key={key} href={`/?pengeluaran=${key}${showAdmin ? "&admin=1" : ""}`} scroll={false} aria-current={active === key ? "page" : undefined}>{label}</Link>)}
  </nav>}>
    <div className="panel-toolbar">
      <p className="hint">{start === end ? dateLabel(end) : `${dateLabel(start)} – ${dateLabel(end)}`} · WIB</p>
      <AdminFeeFilter checked={showAdmin} />
    </div>
    {!rows.length ? <Empty>Belum ada pengeluaran pada rentang ini.</Empty> : <div className="expense-columns">
      <table className="expense-list" aria-label="Daftar pengeluaran">
        <thead><tr><th>Alokasi / Waktu</th><th>Nominal</th><th>Keterangan</th><th>Bank</th></tr></thead>
        <tbody>{rows.map(({ entry, allocation }) => <tr key={entry.id}>
          <td><strong>{allocation}</strong>
            <div className="hint">{dateLabel(entry.date)}{entry.time && `, ${entry.time}`}</div>
          </td>
          <td className="warn">-{rupiah.format(entry.amount)}</td>
          <td>{entry.description || "—"}</td>
          <td>{entry.fromAccountId === null ? "—" : accounts.get(entry.fromAccountId)}</td>
        </tr>)}</tbody>
      </table>
      <section className="expense-totals">
        <h3>Pengeluaran per alokasi</h3>
        <dl>{Array.from(totals).sort((a, b) => b[1] - a[1]).map(([name, amount]) => (
          <div key={name}><dt>{name}</dt><dd className="warn">-{rupiah.format(amount)}</dd></div>
        ))}</dl>
      </section>
    </div>}
  </Panel>;
}

function Overview({ data, period, query }: { data: FinanceSnapshot; period?: Period; query: Query }) {
  const accounts = data.accounts.filter((account) => !account.archived).sort((a, b) => b.balance - a.balance);
  return <div className="overview">
    <ExpenseList data={data} query={query} />
    {!period && <Panel title="Mulai dari gaji pertama">
      <Empty><p>Belum ada periode gaji. {accounts.length ? "Catat gaji untuk mulai melihat rencana dan realisasinya." : "Siapkan rekening aktif sebelum mencatat gaji."}</p>
        <Link className="button" href={accounts.length ? "/?view=gaji-dan-alokasi" : "/?view=rekening"}>{accounts.length ? "Catat gaji" : "Siapkan rekening"}</Link>
      </Empty>
    </Panel>}
    <div className="overview-columns">
      {period && <Panel title="Alokasi bulan ini" action={<Link className="text-link" href={`/?view=gaji-dan-alokasi&periode=${period.id}#alokasi`}>Lihat alokasi</Link>}>
        {period.allocations.length ? <AllocationList period={period} /> : <Empty>Belum ada alokasi.</Empty>}
      </Panel>}
      <Panel title="Sisa saldo" action={<Link className="text-link" href="/?view=rekening#daftar-rekening">Kelola rekening</Link>}>
        {!accounts.length ? <Empty>Belum ada rekening aktif.</Empty> : <div className="overview-balances">{accounts.map((account) => <article key={account.id}>
          <div><h3>{account.name}</h3><span className="muted">{accountTypes[account.type]}{account.isSavings && " · Tabungan"}</span></div>
          <strong>{rupiah.format(account.balance)}</strong>
        </article>)}</div>}
      </Panel>
    </div>
  </div>;
}

function NewPeriod({ data }: { data: FinanceSnapshot }) {
  const activeAccounts = data.accounts.filter((account) => !account.archived);
  const latestPeriod = data.periods[0];
  const allocations = latestPeriod?.allocations ?? data.template;
  const draft = allocations.map(({ id, name, amount }) => ({ id, name, amount }));
  return <>
    <Panel title="Catat gaji dan mulai periode" action={<Link className="button secondary" href="/?view=gaji-dan-alokasi">Kembali</Link>}>
      <p className="muted">Tanggal gaji masuk menjadi awal periode. Saat gaji berikutnya dicatat, periode ini berakhir sehari sebelum tanggal masuk gaji berikutnya. Gaji otomatis dicatat sebagai pemasukan.</p>
      {activeAccounts.length ? <SalaryPeriodForm key={latestPeriod?.id} defaultDate={today()} latestStartDate={latestPeriod?.startDate} initialAllocations={draft}>
        <label>Gaji bersih (Rp)<MoneyInput name="amount" min={1} /></label>
        <label>Rekening penerima<select name="accountId" defaultValue="" required><option value="">Pilih rekening</option><AccountOptions accounts={activeAccounts} /></select></label>
      </SalaryPeriodForm> : <Empty><p>Belum ada rekening penerima aktif.</p><Link className="button" href="/?view=rekening">Siapkan rekening</Link></Empty>}
    </Panel>

  </>;
}

function Periods({ data, period }: { data: FinanceSnapshot; period?: Period }) {
  const latestPeriod = data.periods[0];
  return <>
    <Panel title="Rencana dan riwayat periode" id="rencana" action={<Link className="button" href="/?view=gaji-dan-alokasi&baru=1">Mulai periode baru</Link>}>
      {!period ? <Empty>Belum ada periode gaji.</Empty> : <>
      <div className="panel-toolbar"><PeriodPicker view="gaji-dan-alokasi" periods={data.periods} selected={period} />
        <Link className="text-link" href={`/?view=transaksi&periode=${period.id}`}>Lihat transaksi periode</Link></div>
      <PeriodMetrics period={period} />
      </>}
    </Panel>
    {period && <Panel title="Target tabungan">
      <p className="hint">Masukkan nominal rupiah utuh atau persentase 0–100 dari gaji.</p>
      <ActionForm action={setTargetAction} key={period.id} submit="Simpan target" className="inline-form">
        <input type="hidden" name="id" value={period.id} />
        <TargetFields key={`${period.targetMode}:${period.targetValue}`} mode={period.targetMode} value={period.targetValue} />
      </ActionForm>
    </Panel>}
    {period && <section className="panel" id="alokasi" key={period.id}>
      <PeriodAllocationHeader periodId={period.id}
        isPast={period.id !== latestPeriod?.id} />
      {period.allocations.length ? <AllocationList period={period} edit /> : <Empty>Belum ada pos alokasi pada periode ini.</Empty>}
    </section>}
    {!latestPeriod && <Panel title="Anggaran awal periode pertama">
      <p className="muted">Daftar ini hanya dipakai saat membuat periode pertama. Setelah itu, periode baru mengikuti alokasi dari periode terakhir.</p>
      <AddTemplateAllocation />
      <div className="allocation-list">{data.template.map(({ id, name, amount }) => (
        <TemplateAllocationCard key={id} item={{ id, name, amount }} formattedAmount={rupiah.format(amount)} />
      ))}</div>
    </Panel>}
  </>;
}

function Accounts({ accounts }: { accounts: Account[] }) {
  return <>
    <Panel title="Tambah rekening">
      <p className="muted">Gunakan saldo awal sebelum transaksi pertama yang dicatat untuk rekening ini.</p>
      <ActionForm action={createAccountAction} submit="Tambah rekening" className="form-grid">
        <label>Nama rekening<input name="name" required /></label>
        <label>Jenis rekening<select name="type" defaultValue="bank">{Object.entries(accountTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Saldo awal (Rp)<MoneyInput name="openingBalance" defaultValue={0} /></label>
        <label className="checkbox"><input name="isSavings" type="checkbox" /> Rekening khusus tabungan</label>
      </ActionForm>
    </Panel>
    <Panel title="Daftar rekening" id="daftar-rekening">
      {!accounts.length ? <Empty>Belum ada rekening.</Empty> : <div className="account-list">{accounts.map((account) => <article className="account" key={account.id}>
        <div className="allocation-heading"><h3>{account.name}</h3><span className="badge">{accountTypes[account.type]}</span>{account.isSavings && <span className="badge positive">Tabungan</span>}{account.archived && <span className="badge">Arsip</span>}</div>
        <dl className="detail-grid">
          <div><dt>Saldo sekarang</dt><dd>{rupiah.format(account.balance)}</dd></div>
          <div><dt>Saldo awal</dt><dd>{rupiah.format(account.openingBalance)}</dd></div>
        </dl>
        <details className="inline-details">
          <summary>Kelola rekening {account.name}</summary>
          <ActionForm action={updateAccountAction} className="inline-form" submit="Simpan perubahan">
            <input type="hidden" name="id" value={account.id} />
            <label>Nama rekening<input name="name" defaultValue={account.name} required /></label>
            <label>Jenis rekening<select name="type" defaultValue={account.type}>{Object.entries(accountTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </ActionForm>
          <div className="section-divider">
            {account.archived ? <ActionForm action={restoreAccountAction} submit="Aktifkan kembali" buttonClass="button secondary">
              <input type="hidden" name="id" value={account.id} />
            </ActionForm> : account.balance === 0 ? <ActionForm action={archiveAccountAction} submit="Arsipkan" buttonClass="button secondary" confirm="Arsipkan rekening ini? Riwayat tetap tersimpan.">
              <input type="hidden" name="id" value={account.id} />
            </ActionForm> : <p className="hint">Rekening hanya bisa diarsipkan saat saldo catatan Rp 0. Catat perpindahan dana atau koreksi transaksi sesuai kondisi sebenarnya.</p>}
            {account.balance === 0 && !account.hasTransactions && !account.reconciliation ? <ActionForm action={deleteAccountAction} submit="Hapus permanen" buttonClass="button danger" confirm={`Hapus rekening ${account.name} secara permanen?`}>
              <input type="hidden" name="id" value={account.id} />
            </ActionForm> : <p className="hint">Hapus hanya tersedia untuk rekening bersaldo Rp 0 tanpa transaksi dan tanpa pengecekan saldo.</p>}
          </div>
        </details>
        <details className="inline-details balance-check">
          <summary>Pengecekan saldo terakhir</summary>
          {account.reconciliation ? <>
            <p className="hint">{checkFormat.format(new Date(account.reconciliation.checkedAt))} WIB</p>
            <dl className="detail-grid">
              <div><dt>Catatan saat dicek</dt><dd>{rupiah.format(account.reconciliation.recorded)}</dd></div>
              <div><dt>Saldo aktual</dt><dd>{rupiah.format(account.reconciliation.actual)}</dd></div>
              <div><dt>Selisih (aktual − catatan)</dt><dd className={account.reconciliation.difference === 0 ? "positive" : "warn"}>{rupiah.format(account.reconciliation.difference)}</dd></div>
            </dl>
          </> : <p className="hint">Belum pernah dicek.</p>}
          {!account.archived && <>
            <ActionForm action={reconcileAction} className="inline-form" submit="Simpan pengecekan">
              <input type="hidden" name="id" value={account.id} />
              <label>Saldo aktual (Rp)<MoneyInput name="actual" /></label>
            </ActionForm>
            <p className="hint">Pengecekan ini tidak mengubah saldo atau menambah transaksi.</p>
          </>}
        </details>
      </article>)}</div>}
    </Panel>
  </>;
}

function Transactions({ data, query }: { data: FinanceSnapshot; query: Query }) {
  const periodParam = queryValue(query, "periode");
  const typeParam = queryValue(query, "jenis");
  const accountParam = queryValue(query, "rekening");
  const period = periodParam === "tanpa" || data.periods.some((item) => String(item.id) === periodParam) ? periodParam : "";
  const type = typeParam === "IN" || typeParam === "OUT" || typeParam === "TRANSFER" ? typeParam : "";
  const account = data.accounts.some((item) => String(item.id) === accountParam) ? accountParam : "";
  const periods = data.periods.map(({ startDate, endDate, allocations }) => ({ startDate, endDate, allocations: allocations.map(({ id, name }) => ({ id, name })) }));
  const allocationNames = new Map(periods.flatMap(({ allocations }) => allocations.map(({ id, name }) => [id, name] as const)));
  const allocationOptions = [...new Set(allocationNames.values())].sort((a, b) => a.localeCompare(b, "id", { sensitivity: "base" }));
  const allocationParam = queryValue(query, "alokasi");
  const allocationFilter = allocationParam === "tanpa" || allocationOptions.some(name => `nama:${name}` === allocationParam) ? allocationParam : "";
  const hasFilters = period || type || account || allocationFilter;
  const entries = data.transactions.filter((item) =>
    (!allocationFilter || (item.type === "OUT" && (item.allocationId === null ? "tanpa" : `nama:${allocationNames.get(item.allocationId)}`) === allocationFilter)) &&
    (!period || (period === "tanpa" ? item.periodId === null : String(item.periodId) === period)) &&
    (!type || item.type === type) &&
    (!account || String(item.fromAccountId) === account || String(item.toAccountId) === account));
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const pageParam = queryValue(query, "halaman");
  const requestedPage = /^[1-9]\d*$/.test(pageParam) ? Number(pageParam) : 1;
  const page = Math.min(totalPages, requestedPage);
  const visibleEntries = entries.slice(0, page * pageSize);
  const transactionPages = new Map(data.transactions.map(({ id }, index) => [id, Math.floor(index / pageSize) + 1]));

  function loadMoreHref() {
    const params = new URLSearchParams({ view: "transaksi", halaman: String(page + 1) });
    if (period) params.set("periode", period);
    if (type) params.set("jenis", type);
    if (account) params.set("rekening", account);
    if (allocationFilter) params.set("alokasi", allocationFilter);
    return `/?${params}`;
  }

  const accounts = data.accounts.filter((item) => !item.archived).map(({ id, name }) => ({ id, name }));
  const archivedIds = new Set(data.accounts.filter((item) => item.archived).map((item) => item.id));
  const accountNames = new Map(data.accounts.map(({ id, name }) => [id, name]));
  const selectedPeriod = data.periods.find((item) => String(item.id) === period);
  const currentDate = today();
  const currentTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const defaultDate = selectedPeriod && (currentDate < selectedPeriod.startDate || (selectedPeriod.endDate && currentDate > selectedPeriod.endDate)) ? selectedPeriod.startDate : currentDate;

  return <>
    <Panel title="Tambah transaksi">
      <p className="muted">Untuk mencatat gaji utama, gunakan <Link className="text-link" href="/?view=gaji-dan-alokasi">Gaji dan Alokasi</Link>.</p>
      {accounts.length ? <TransactionForm key={period} initial={{ date: defaultDate, time: currentTime }} accounts={accounts} periods={periods} /> : <Empty><p>Tambahkan rekening sebelum mencatat transaksi.</p><Link className="button" href="/?view=rekening">Tambah rekening</Link></Empty>}
    </Panel>
    <Panel title="Riwayat transaksi" id="riwayat-transaksi">
      <form method="get" action="/" className="filter-form" key={`${period}/${type}/${account}/${allocationFilter}`}>
        <input type="hidden" name="view" value="transaksi" />
        <label>Periode<select name="periode" defaultValue={period}><option value="">Semua periode</option><option value="tanpa">Sebelum periode pertama</option>{data.periods.map((item) => <option key={item.id} value={item.id}>{periodLabel(item)}</option>)}</select></label>
        <label>Jenis<select name="jenis" defaultValue={type}><option value="">Semua jenis</option>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Rekening<select name="rekening" defaultValue={account}><option value="">Semua rekening</option><AccountOptions accounts={data.accounts} /></select></label>
        <label>Alokasi
          <select name="alokasi" defaultValue={allocationFilter}>
            <option value="">Semua alokasi</option>
            <option value="tanpa">Di luar alokasi</option>
            {allocationOptions.map(name => <option key={name} value={`nama:${name}`}>{name}</option>)}
          </select>
        </label>
        <button className="button secondary">Terapkan filter</button>
        {hasFilters && <Link className="text-link" href="/?view=transaksi">Hapus filter</Link>}
      </form>
      <p className="hint" aria-live="polite">{entries.length ? `Menampilkan ${visibleEntries.length} dari ${entries.length} transaksi` : "0 transaksi"}</p>
      {!entries.length ? <Empty>{hasFilters ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi yang dicatat."}</Empty> : <div className="transaction-list">
        {visibleEntries.map((entry) => {
          const from = entry.fromAccountId === null ? "" : accountNames.get(entry.fromAccountId);
          const to = entry.toAccountId === null ? "" : accountNames.get(entry.toAccountId);
          const allocation = entry.allocationId === null ? "Di luar alokasi" : allocationNames.get(entry.allocationId);
          const usesArchive = [entry.fromAccountId, entry.toAccountId].some((id) => id !== null && archivedIds.has(id));
          const parentPage = entry.adminForId === null ? 1 : (transactionPages.get(entry.adminForId) ?? 1);
          return <article className="transaction" id={`transaksi-${entry.id}`} key={entry.id}>
            <div className="transaction-heading">
              <div><div className="allocation-heading"><h3>{entry.description || types[entry.type]}</h3><span className={`badge${entry.isSalary ? " positive" : ""}`}>{entry.isSalary ? "Gaji · sistem" : types[entry.type]}</span></div>
                <p className="hint">{dateLabel(entry.date)}{entry.time && `, ${entry.time} WIB`} · {from && to ? `${from} → ${to}` : from || to}{entry.type === "OUT" && ` · ${allocation}`}</p>
              </div>
              <strong className={`transaction-amount${entry.type === "IN" ? " positive" : entry.type === "OUT" ? " warn" : ""}`}>{entry.type === "IN" ? "+" : entry.type === "OUT" ? "−" : ""}{rupiah.format(entry.amount)}</strong>
            </div>
            {entry.adminForId !== null ? <p className="hint">Ubah atau hapus biaya ini dari <Link className="text-link" href={`/?view=transaksi${parentPage > 1 ? `&halaman=${parentPage}` : ""}#transaksi-${entry.adminForId}`}>transaksi utama</Link>.</p> : entry.isSalary ? <p className="hint">Dibuat saat periode gaji dimulai; tidak dapat diedit atau dihapus dari riwayat.</p> : usesArchive ? <p className="hint">Aktifkan kembali rekening yang diarsipkan untuk mengubah atau menghapus transaksi ini.</p> : <details className="inline-details" name="ubah-transaksi">
              <summary>Ubah atau hapus transaksi</summary><TransactionForm initial={entry} accounts={accounts} periods={periods} />
            </details>}
          </article>;
        })}
      </div>}
      {page < totalPages && <div className="transaction-load-more">
        <Link className="button" href={loadMoreHref()} scroll={false} replace prefetch={false}>Muat lebih banyak</Link>
      </div>}
    </Panel>
  </>;
}

function currentView(query: Query) {
  const requested = queryValue(query, "view");
  return [...navigation, "pengaturan" as const].find((item) => item === requested) ?? "ringkasan";
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<Query> }) {
  const view = currentView(await searchParams);
  return { title: `${views[view].title} | Money Save` };
}

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await requireUser();
  const query = await searchParams;
  const view = currentView(query);
  let data: FinanceSnapshot | undefined;
  try {
    if (view !== "pengaturan") data = await getFinance(user);
  } catch {
    // Render a recovery message without exposing database details.
  }
  const periodId = queryValue(query, "periode");
  const currentPeriodId = data?.currentPeriodId;
  const period = data?.periods.find((item) => String(item.id) === periodId) ?? data?.periods.find((item) => item.id === currentPeriodId);
  const section = views[view];

  return <div className="app-shell">
    <a className="skip-link" href="#konten">Lewati ke konten</a>
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" /> Money Save</Link>
        <nav className="navigation" aria-label="Menu utama">
          <p className="nav-caption eyebrow" aria-hidden="true">Menu utama</p>
          {navigation.map((item) => (
            <Link key={item} href={item === "ringkasan" ? "/" : `/?view=${item}`} aria-current={view === item ? "page" : undefined}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d={navigationIcons[item]} />
              </svg>
              {views[item].title}
            </Link>
          ))}
        </nav>
      </div>
    </header>
    <main className="workspace" id="konten">
      <div className="page-intro">
        <div className="page-title-row">
          <h1>{section.title}</h1>
          <button type="button" className="profile-trigger" popoverTarget="profile-actions" title={user}>
            <span className="profile-avatar" aria-hidden="true">{Array.from(user)[0]?.toUpperCase()}</span>
            <span className="profile-name">{user}</span>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <div id="profile-actions" popover="auto">
            <a href="/?view=pengaturan">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <circle cx="12" cy="7" r="4" /><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" />
              </svg>
              Pengaturan pengguna
            </a>
            <form action={logoutAction}>
              <button type="submit">
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 17l5-5-5-5m5 5H3m9-8h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7" />
                </svg>
                Keluar
              </button>
            </form>
          </div>
        </div>
        <p>{section.subtitle}</p>
      </div>
      {view === "pengaturan" ? (
        <Panel title="Informasi akun">
          <ActionForm action={updateUsernameAction} submit="Simpan perubahan" className="form-grid">
            <label>Nama pengguna<input key={user} name="username" defaultValue={user} autoComplete="username" maxLength={128} required /></label>
            <label>Kata sandi saat ini<input name="password" type="password" autoComplete="current-password" required /></label>
          </ActionForm>
        </Panel>
      ) : !data ? <div className="panel"><p className="notice error" role="alert">Data keuangan belum bisa dimuat. Muat ulang halaman dan coba lagi.</p></div> : <>
        {view === "ringkasan" && <Overview data={data} period={period} query={query} />}
        {view === "gaji-dan-alokasi" && (queryValue(query, "baru") === "1" ? <NewPeriod data={data} /> : <Periods data={data} period={period} />)}
        {view === "transaksi" && <Transactions data={data} query={query} />}
        {view === "rekening" && <Accounts accounts={data.accounts} />}
      </>}
    </main>
  </div>;
}
