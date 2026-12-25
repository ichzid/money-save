import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "../lib/auth";
import { getFinance } from "../lib/finance";
import type { Account, FinanceSnapshot, Period, TransactionType } from "../lib/finance";
import {
  archiveAccountAction, createAccountAction, deleteAccountAction, logoutAction, reconcileAction,
  restoreAccountAction, setTargetAction, updateAccountAction, updateAllocationAction,
} from "./actions";
import { ActionForm, AddTemplateAllocation, SalaryPeriodForm, TemplateAllocationCard, TransactionForm } from "./forms";

type Query = Record<string, string | string[] | undefined>;
const views = {
  ringkasan: { title: "Ringkasan", subtitle: "Lihat rencana gaji dan realisasinya dalam satu tempat." },
  periode: { title: "Periode Gaji", subtitle: "Catat gaji, atur target tabungan, dan kelola alokasi tiap periode." },
  transaksi: { title: "Transaksi", subtitle: "Catat dan telusuri arus uang di semua rekening." },
  rekening: { title: "Rekening", subtitle: "Kelola rekening dan bandingkan saldo catatan dengan saldo aktual." },
} as const;
type View = keyof typeof views;
const navigation = ["ringkasan", "periode", "transaksi", "rekening"] as const;
const navigationIcons: Record<View, string> = {
  ringkasan: "M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z",
  periode: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M16 3v4 M8 3v4 M3 10h18",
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

function PeriodPicker({ view, periods, selected }: { view: "ringkasan" | "periode"; periods: Period[]; selected: Period }) {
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
    <Metric title={period.unallocated < 0 ? "Kekurangan rencana" : "Dana belum dialokasikan"} value={Math.abs(period.unallocated)} tone={period.unallocated < 0 ? "warn" : ""} hint="Gaji − alokasi − target" />
    <Metric title="Target tabungan" value={period.targetAmount} hint={period.targetMode === "percent" ? `${numberFormat.format(period.targetValue)}% dari gaji` : undefined} />
    <Metric title="Tabungan tercatat" value={period.savings} tone={period.savings < 0 ? "warn" : "positive"} hint={period.targetAmount > 0 ? `${numberFormat.format(period.savings / period.targetAmount * 100)}% dari target` : "Belum ada target"} />
    <Metric title="Melebihi anggaran" value={over.reduce((sum, allocation) => sum - allocation.remaining, 0)} tone={over.length ? "warn" : ""} hint={`${over.length} alokasi melebihi anggaran`} />
    <Metric title="Di luar alokasi" value={period.outsideAllocation} hint="Pengeluaran tanpa alokasi pada periode ini" />
  </dl>;
}

function AllocationList({ period, edit = false }: { period: Period; edit?: boolean }) {
  return <div className="allocation-list">{period.allocations.map((allocation) => (
    <article className="allocation" key={allocation.id}>
      <div className="allocation-heading"><h3>{allocation.name}</h3>{allocation.remaining < 0 && <span className="badge warn">Melebihi anggaran</span>}</div>
      <dl className="detail-grid">
        <div><dt>Rencana</dt><dd>{rupiah.format(allocation.amount)}</dd></div>
        <div><dt>Terpakai</dt><dd>{rupiah.format(allocation.used)}</dd></div>
        <div><dt>{allocation.remaining < 0 ? "Kelebihan" : "Sisa"}</dt><dd className={allocation.remaining < 0 ? "warn" : ""}>{rupiah.format(Math.abs(allocation.remaining))}</dd></div>
      </dl>
      {edit && <details className="inline-details">
        <summary>Ubah rencana {allocation.name}</summary>
        <ActionForm action={updateAllocationAction} className="inline-form" submit="Simpan alokasi">
          <input type="hidden" name="id" value={allocation.id} />
          <label>Nominal rencana (Rp)<input type="number" name="amount" min={0} step={1} defaultValue={allocation.amount} required /></label>
        </ActionForm>
      </details>}
    </article>
  ))}</div>;
}

function Overview({ data, period }: { data: FinanceSnapshot; period?: Period }) {
  const accounts = data.accounts.filter((account) => !account.archived);
  return <>
    {!period ? <Panel title="Mulai dari gaji pertama">
      <Empty><p>Belum ada periode gaji. {accounts.length ? "Catat gaji untuk mulai melihat rencana dan realisasinya." : "Siapkan rekening aktif sebelum mencatat gaji."}</p>
        <Link className="button" href={accounts.length ? "/?view=periode" : "/?view=rekening"}>{accounts.length ? "Catat gaji" : "Siapkan rekening"}</Link>
      </Empty>
    </Panel> : <>
      <Panel title="Kondisi periode gaji">
        <div className="panel-toolbar"><PeriodPicker view="ringkasan" periods={data.periods} selected={period} />
          <Link className="button secondary" href={`/?view=periode&periode=${period.id}#rencana`}>Lihat rencana periode<span aria-hidden="true">&nbsp;↗</span></Link></div>
        <PeriodMetrics period={period} />
      </Panel>
      <Panel title="Pemakaian alokasi" action={<Link className="button secondary" href={`/?view=periode&periode=${period.id}#alokasi`}>Lihat alokasi periode<span aria-hidden="true">&nbsp;↗</span></Link>}>
        <AllocationList period={period} />
      </Panel>
    </>}
    <Panel title="Saldo rekening" action={<Link className="button secondary" href="/?view=rekening#daftar-rekening">Kelola rekening<span aria-hidden="true">&nbsp;↗</span></Link>}>
      {!accounts.length ? <Empty>Belum ada rekening aktif.</Empty> : <div className="account-list">{accounts.map((account) => <article className="account" key={account.id}>
        <div className="allocation-heading"><h3>{account.name}</h3><span className="badge">{accountTypes[account.type]}</span>{account.isSavings && <span className="badge positive">Tabungan</span>}</div>
        <p><strong>{rupiah.format(account.balance)}</strong></p>
      </article>)}</div>}
    </Panel>
  </>;
}

function Periods({ data, period }: { data: FinanceSnapshot; period?: Period }) {
  const activeAccounts = data.accounts.filter((account) => !account.archived);
  const latestPeriod = data.periods[0];
  return <>
    <Panel title="Catat gaji dan mulai periode">
      <p className="muted">Tanggal gaji masuk menjadi awal periode. Saat gaji berikutnya dicatat, periode ini berakhir sehari sebelum tanggal masuk gaji berikutnya. Gaji otomatis dicatat sebagai pemasukan.</p>
      {latestPeriod && <p className="muted"><strong>Periode terakhir:</strong> {dateLabel(latestPeriod.startDate)} — belum ada tanggal akhir</p>}
      {activeAccounts.length ? <SalaryPeriodForm defaultDate={today()} latestStartDate={latestPeriod?.startDate}>
        <label>Gaji bersih (Rp)<input name="amount" type="number" min={1} step={1} required /></label>
        <label>Rekening penerima<select name="accountId" defaultValue="" required><option value="">Pilih rekening</option><AccountOptions accounts={activeAccounts} /></select></label>
      </SalaryPeriodForm> : <Empty><p>Belum ada rekening penerima aktif.</p><Link className="button" href="/?view=rekening">Siapkan rekening</Link></Empty>}
    </Panel>
    {period && <Panel title="Rencana dan riwayat periode" id="rencana">
      <div className="panel-toolbar"><PeriodPicker view="periode" periods={data.periods} selected={period} />
        <Link className="text-link" href={`/?view=transaksi&periode=${period.id}`}>Lihat transaksi periode</Link></div>
      <p className="muted">Rekening penerima: {data.accounts.find((account) => account.id === period.accountId)?.name}</p>
      <PeriodMetrics period={period} />
      <div className="section-divider">
        <h3>Target tabungan</h3>
        <p className="hint">Masukkan nominal rupiah utuh atau persentase 0–100 dari gaji.</p>
        <ActionForm action={setTargetAction} key={period.id} submit="Simpan target" className="inline-form">
          <input type="hidden" name="id" value={period.id} />
          <label>Satuan<select name="mode" defaultValue={period.targetMode}><option value="amount">Rupiah</option><option value="percent">Persen dari gaji</option></select></label>
          <label>Nilai target<input name="value" type="number" min={0} step="any" required defaultValue={period.targetValue} /></label>
        </ActionForm>
      </div>
      <div className="section-divider" id="alokasi"><h3>Alokasi periode</h3><p className="hint">Mengubah rencana di sini tidak mengubah template atau periode lain.</p><AllocationList key={period.id} period={period} edit /></div>
    </Panel>}
    <Panel title="Anggaran awal untuk periode baru">
      <p className="muted">Saat Anda membuat periode baru, nama pos dan jumlah anggarannya otomatis terisi dari daftar ini. Perubahan hanya berlaku untuk periode baru.</p>
      <AddTemplateAllocation />
      <div className="allocation-list">{data.template.map(({ id, name, amount }) => (
        <TemplateAllocationCard key={id} item={{ id, name, amount }} formattedAmount={rupiah.format(amount)} />
      ))}</div>
    </Panel>
  </>;
}

function Accounts({ accounts }: { accounts: Account[] }) {
  return <>
    <Panel title="Tambah rekening">
      <p className="muted">Gunakan saldo awal sebelum transaksi pertama yang dicatat untuk rekening ini.</p>
      <ActionForm action={createAccountAction} submit="Tambah rekening" className="form-grid">
        <label>Nama rekening<input name="name" required /></label>
        <label>Jenis rekening<select name="type" defaultValue="bank">{Object.entries(accountTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Saldo awal (Rp)<input name="openingBalance" type="number" step={1} defaultValue={0} required /></label>
        <label className="checkbox"><input name="isSavings" type="checkbox" /> Rekening khusus tabungan</label>
      </ActionForm>
    </Panel>
    <Panel title="Daftar rekening" id="daftar-rekening">
      {!accounts.length ? <Empty>Belum ada rekening.</Empty> : <div className="account-list">{accounts.map((account) => <article className="account" key={account.id}>
        <div className="allocation-heading"><h3>{account.name}</h3><span className="badge">{accountTypes[account.type]}</span>{account.isSavings && <span className="badge positive">Tabungan</span>}{account.archived && <span className="badge">Arsip</span>}</div>
        <dl className="detail-grid">
          <div><dt>Saldo catatan sekarang</dt><dd>{rupiah.format(account.balance)}</dd></div>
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
        <div className="section-divider">
          <h4>Pengecekan saldo terakhir</h4>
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
              <label>Saldo aktual (Rp)<input name="actual" type="number" step={1} required /></label>
            </ActionForm>
            <p className="hint">Pengecekan ini tidak mengubah saldo atau menambah transaksi.</p>
          </>}
        </div>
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
  const entries = data.transactions.filter((item) =>
    (!period || (period === "tanpa" ? item.periodId === null : String(item.periodId) === period)) &&
    (!type || item.type === type) &&
    (!account || String(item.fromAccountId) === account || String(item.toAccountId) === account));
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const pageParam = queryValue(query, "halaman");
  const requestedPage = /^[1-9]\d*$/.test(pageParam) ? Number(pageParam) : 1;
  const page = Math.min(totalPages, requestedPage);
  const start = (page - 1) * pageSize;
  const pageEntries = entries.slice(start, start + pageSize);
  const transactionPages = new Map(data.transactions.map(({ id }, index) => [id, Math.floor(index / pageSize) + 1]));

  function pageHref(pageNumber: number) {
    const params = new URLSearchParams({ view: "transaksi" });
    if (period) params.set("periode", period);
    if (type) params.set("jenis", type);
    if (account) params.set("rekening", account);
    if (pageNumber > 1) params.set("halaman", String(pageNumber));
    return `/?${params}#riwayat-transaksi`;
  }

  const accounts = data.accounts.filter((item) => !item.archived).map(({ id, name }) => ({ id, name }));
  const archivedIds = new Set(data.accounts.filter((item) => item.archived).map((item) => item.id));
  const periods = data.periods.map(({ startDate, endDate, allocations }) => ({ startDate, endDate, allocations: allocations.map(({ id, name }) => ({ id, name })) }));
  const accountNames = new Map(data.accounts.map(({ id, name }) => [id, name]));
  const allocationNames = new Map(periods.flatMap(({ allocations }) => allocations.map(({ id, name }) => [id, name] as const)));
  const selectedPeriod = data.periods.find((item) => String(item.id) === period);
  const currentDate = today();
  const defaultDate = selectedPeriod && (currentDate < selectedPeriod.startDate || (selectedPeriod.endDate && currentDate > selectedPeriod.endDate)) ? selectedPeriod.startDate : currentDate;

  return <>
    <Panel title="Tambah transaksi">
      <p className="muted">Untuk mencatat gaji utama, gunakan <Link className="text-link" href="/?view=periode">Periode Gaji</Link>.</p>
      {accounts.length ? <TransactionForm key={period} initial={{ date: defaultDate }} accounts={accounts} periods={periods} /> : <Empty><p>Tambahkan rekening sebelum mencatat transaksi.</p><Link className="button" href="/?view=rekening">Tambah rekening</Link></Empty>}
    </Panel>
    <Panel title="Riwayat transaksi" id="riwayat-transaksi">
      <form method="get" action="/" className="filter-form" key={`${period}/${type}/${account}`}>
        <input type="hidden" name="view" value="transaksi" />
        <label>Periode<select name="periode" defaultValue={period}><option value="">Semua periode</option><option value="tanpa">Sebelum periode pertama</option>{data.periods.map((item) => <option key={item.id} value={item.id}>{periodLabel(item)}</option>)}</select></label>
        <label>Jenis<select name="jenis" defaultValue={type}><option value="">Semua jenis</option>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Rekening<select name="rekening" defaultValue={account}><option value="">Semua rekening</option><AccountOptions accounts={data.accounts} /></select></label>
        <button className="button secondary">Terapkan filter</button>
        {(period || type || account) && <Link className="text-link" href="/?view=transaksi">Hapus filter</Link>}
      </form>
      <p className="hint">{entries.length ? `Menampilkan ${start + 1}–${start + pageEntries.length} dari ${entries.length} transaksi` : "0 transaksi"}</p>
      {!entries.length ? <Empty>{period || type || account ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi yang dicatat."}</Empty> : <div className="transaction-list">
        {pageEntries.map((entry) => {
          const from = entry.fromAccountId === null ? "" : accountNames.get(entry.fromAccountId);
          const to = entry.toAccountId === null ? "" : accountNames.get(entry.toAccountId);
          const allocation = entry.allocationId === null ? "Di luar alokasi" : allocationNames.get(entry.allocationId);
          const usesArchive = [entry.fromAccountId, entry.toAccountId].some((id) => id !== null && archivedIds.has(id));
          const parentPage = entry.adminForId === null ? 1 : (transactionPages.get(entry.adminForId) ?? 1);
          return <article className="transaction" id={`transaksi-${entry.id}`} key={entry.id}>
            <div className="transaction-heading">
              <div><div className="allocation-heading"><h3>{entry.description || types[entry.type]}</h3><span className={`badge${entry.isSalary ? " positive" : ""}`}>{entry.isSalary ? "Gaji · sistem" : types[entry.type]}</span></div>
                <p className="hint">{dateLabel(entry.date)} · {from && to ? `${from} → ${to}` : from || to}{entry.type === "OUT" && ` · ${allocation}`}</p>
              </div>
              <strong className={`transaction-amount${entry.type === "IN" ? " positive" : ""}`}>{entry.type === "IN" ? "+" : entry.type === "OUT" ? "−" : ""}{rupiah.format(entry.amount)}</strong>
            </div>
            {entry.adminForId !== null ? <p className="hint">Ubah atau hapus biaya ini dari <Link className="text-link" href={`/?view=transaksi${parentPage > 1 ? `&halaman=${parentPage}` : ""}#transaksi-${entry.adminForId}`}>transaksi utama</Link>.</p> : entry.isSalary ? <p className="hint">Dibuat saat periode gaji dimulai; tidak dapat diedit atau dihapus dari riwayat.</p> : usesArchive ? <p className="hint">Aktifkan kembali rekening yang diarsipkan untuk mengubah atau menghapus transaksi ini.</p> : <details className="inline-details">
              <summary>Ubah atau hapus transaksi</summary><TransactionForm initial={entry} accounts={accounts} periods={periods} />
            </details>}
          </article>;
        })}
      </div>}
      {totalPages > 1 && <nav className="panel-toolbar" aria-label="Halaman riwayat transaksi">
        <span className="hint">Halaman {page} dari {totalPages}</span>
        <div className="inline-form">
          {page > 1 && <Link className="button secondary" href={pageHref(page - 1)}>Sebelumnya</Link>}
          {page < totalPages && <Link className="button secondary" href={pageHref(page + 1)}>Berikutnya</Link>}
        </div>
      </nav>}
    </Panel>
  </>;
}

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await requireUser();
  const query = await searchParams;
  const view = navigation.find((item) => item === queryValue(query, "view")) ?? "ringkasan";
  let data: FinanceSnapshot | undefined;
  try {
    data = await getFinance(user);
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
        <form action={logoutAction} className="logout-form">
          <button className="button secondary" type="submit">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 17l5-5-5-5m5 5H3m9-8h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7" />
            </svg>
            Keluar
          </button>
        </form>
      </div>
    </header>
    <main className="workspace" id="konten">
      <div className="page-intro">
        <p className="breadcrumb">Keuangan pribadi <span aria-hidden="true">›</span> <span>{section.title}</span></p>
        <h1>{section.title}</h1>
        <p>{section.subtitle}</p>
      </div>
      {!data ? <div className="panel"><p className="notice error" role="alert">Data keuangan belum bisa dimuat. Muat ulang halaman dan coba lagi.</p></div> : <>
        {view === "ringkasan" && <Overview data={data} period={period} />}
        {view === "periode" && <Periods data={data} period={period} />}
        {view === "transaksi" && <Transactions data={data} query={query} />}
        {view === "rekening" && <Accounts accounts={data.accounts} />}
      </>}
    </main>
  </div>;
}
