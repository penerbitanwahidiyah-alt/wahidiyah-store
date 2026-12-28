import { can, canUseCombined, formatIDR } from '@wahidiyah/shared';
import { Download, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExcelExport } from './excel/ExcelExport';
import { PdfExport } from './pdf/PdfExport';
import { useAuth } from '../../app/auth/AuthContext';
import { Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { downloadCsv, toCsv } from '../../lib/csv';
import type { CsvCell } from '../../lib/csv';
import { formatDateOnly, formatDateTimeWIB, todayWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { reportFinance, reportInventory } from '../../services/reports';
import type { FinanceReport, InventoryReport, SalesReport } from '../../services/reports';
import { FUND_TYPE_LABELS } from '../finance/logic';
import type { FundType } from '../../services/finance';
import { wibRangeToIso } from '../inventory/logic';
import { cn } from '../../lib/cn';
import { loadSales, type ReportFilters } from '../../services/reportFilters';
import { listSalesSessions } from '../../services/salesSessions';
import type { SalesSessionRow } from '../../services/salesSessions';

type Tab = 'penjualan' | 'keuangan' | 'inventori' | 'sesi-penjualan';
const rp = (n: number) => formatIDR(priceToMinor(n));
const daysAgo = (n: number) =>
  new Date(Date.parse(`${todayWIB()}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const STATUS: Record<string, string> = { available: 'Tersedia', low: 'Menipis', out: 'Habis' };
const MOVES: Record<string, string> = {
  stock_in: 'Stok masuk',
  stock_out: 'Stok keluar',
  adjustment: 'Penyesuaian',
  sale: 'Penjualan',
  void_return: 'Pembatalan penjualan',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-h3">{title}</h2>
      {children}
    </section>
  );
}

function Simple({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  if (rows.length === 0) return <p className="text-ink-muted">Tidak ada data.</p>;
  return (
    <Table>
      <thead>
        <tr>
          {head.map((h, i) => (
            <Th key={h} className={i > 0 ? 'text-right' : undefined}>
              {h}
            </Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <Td key={j} className={j > 0 ? 'tabular text-right' : undefined}>
                {c}
              </Td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** Laporan penjualan, keuangan, dan inventori (RPT-1..RPT-9). Gabungan hanya Super Admin; bagian keuangan butuh hak keuangan. */
export function ReportsPage() {
  const { context, selectedOrgId: orgId } = useAuth();

  const combined = !orgId && Boolean(context && canUseCombined(context));

  const allowedSessionOrgIds = useMemo(
    () =>
      !context
        ? []
        : orgId
          ? can(context, orgId, 'report.view')
            ? [orgId]
            : []
          : combined
            ? context.memberships
                .filter((membership) => can(context, membership.organization_id, 'report.view'))
                .map((membership) => membership.organization_id)
            : [],
    [context, orgId, combined],
  );

  const [sessions, setSessions] = useState<SalesSessionRow[]>([]);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionError, setSessionError] = useState<string>();

  const isSuper = context?.profile.role === 'super_admin';
  const org = context?.memberships.find((m) => m.organization_id === orgId);
  const canFinance = Boolean(
    context &&
    (isSuper ||
      (orgId && (can(context, orgId, 'finance.view') || can(context, orgId, 'finance.record')))),
  );

  const [tab, setTab] = useState<Tab>('penjualan');
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(todayWIB());
  const [status, setStatus] = useState<ReportFilters['status']>('');
  const [gender, setGender] = useState<ReportFilters['gender']>('');
  const [receipt, setReceipt] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);
  /** Filter yang sudah diterapkan per tab; ekspor hanya membaca dari sini. */
  const [applied, setApplied] = useState<Partial<Record<Tab, ReportFilters>>>({});

  const orgs = (context?.memberships ?? [])
    .filter((m) => context && can(context, m.organization_id, 'report.view'))
    .map((m) => ({ id: m.organization_id, code: m.code, name: m.name }));
  const onSales = tab === 'penjualan';
  const included = orgs.filter((o) =>
    orgId ? o.id === orgId : combined && !(onSales && excluded.includes(o.id)),
  );
  const current: ReportFilters = {
    orgId,
    orgIds: included.map((o) => o.id),
    allOrgs: Boolean(orgId) || !onSales || included.length === orgs.length,
    from,
    to,
    status: onSales ? status : '',
    gender: onSales && isSuper ? gender : '',
    receipt: onSales ? receipt : '',
  };
  const fresh = JSON.stringify(applied[tab]) === JSON.stringify(current);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sales, setSales] = useState<SalesReport | null>(null);
  const [fin, setFin] = useState<FinanceReport | null>(null);
  const [inv, setInv] = useState<InventoryReport | null>(null);

  useEffect(() => {
    if (tab !== 'sesi-penjualan') return;

    let active = true;

    async function loadSessions() {
      setSessionBusy(true);
      setSessionError(undefined);

      if (allowedSessionOrgIds.length === 0) {
        setSessions([]);
        setSessionBusy(false);
        return;
      }

      const result = await listSalesSessions(allowedSessionOrgIds);

      if (!active) return;

      if (result.ok) {
        setSessions(result.sessions);
      } else {
        setSessionError(result.message);
      }

      setSessionBusy(false);
    }

    void loadSessions();

    return () => {
      active = false;
    };
  }, [tab, allowedSessionOrgIds]);

  async function run() {
    const snapshot = current;
    setBusy(true);
    setError(undefined);
    const range = wibRangeToIso(from, to);
    if (!range.fromIso || !range.toIso) {
      setBusy(false);
      return setError('Isi tanggal dari dan sampai.');
    }
    const r =
      tab === 'penjualan'
        ? await loadSales(snapshot)
        : tab === 'keuangan'
          ? await reportFinance(orgId, from, to)
          : await reportInventory(orgId, range.fromIso, range.toIso);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    if (tab === 'penjualan') setSales(r.report as SalesReport);
    else if (tab === 'keuangan') setFin(r.report as FinanceReport);
    else setInv(r.report as InventoryReport);
    setApplied((a) => ({ ...a, [tab]: snapshot }));
  }

  function exportCsv() {
    const rows: CsvCell[][] = [];
    if (tab === 'penjualan' && sales) {
      rows.push(
        ['Ringkasan'],
        ['Total', sales.summary.total],
        ['Transaksi', sales.summary.tx_count],
        ['Produk terjual', sales.summary.items_sold],
        [],
        ['Tanggal', 'Penjualan', 'Transaksi'],
      );
      sales.daily.forEach((d) => rows.push([d.day, d.total, d.count]));
      rows.push([], ['Produk', 'Jumlah', 'Pendapatan']);
      sales.best_sellers.forEach((b) => rows.push([b.product_name, b.qty, b.revenue]));
    } else if (tab === 'keuangan' && fin) {
      rows.push(
        ['Penjualan bersih', fin.sales_net],
        ['Pengeluaran bersih', fin.expenses_net],
        ['Hasil operasional', fin.operating_result],
        ['Selisih kas', fin.cash_variance],
        [],
        ['Pemasukan (bukan pendapatan)', 'Bersih'],
      );
      fin.income_by_type.forEach((i) =>
        rows.push([FUND_TYPE_LABELS[i.source_type as FundType] ?? i.source_type, i.net]),
      );
      rows.push([], ['Kategori pengeluaran', 'Bersih']);
      fin.expenses_by_category.forEach((e) => rows.push([e.category, e.net]));
      rows.push([], ['Tanggal', 'Kategori', 'Keterangan', 'Nominal', 'Dibalik']);
      fin.expenses.forEach((e) =>
        rows.push([
          e.occurred_on,
          e.category,
          e.description,
          e.amount,
          e.reversed ? 'Ya' : 'Tidak',
        ]),
      );
    } else if (tab === 'inventori' && inv) {
      rows.push(['Produk', 'Organisasi', 'Stok', 'Status']);
      inv.items.forEach((i) =>
        rows.push([i.product_name, i.organization, i.stock_qty, STATUS[i.status]]),
      );
    } else return;
    downloadCsv(`laporan-${tab}-${from}_${to}.csv`, toCsv(rows));
  }

  const tabs: Array<[Tab, string]> = [
    ['penjualan', 'Penjualan'],
    ...(canFinance ? ([['keuangan', 'Keuangan']] as Array<[Tab, string]>) : []),
    ['inventori', 'Inventori'],
    ...(allowedSessionOrgIds.length > 0
      ? ([['sesi-penjualan', 'Sesi Penjualan']] as Array<[Tab, string]>)
      : []),
  ];
  const hasData =
    (tab === 'penjualan' && sales) || (tab === 'keuangan' && fin) || (tab === 'inventori' && inv);

  return (
    <div>
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-h2">Laporan</h1>
        <span className="rounded-full border border-border bg-surface px-3 py-1 text-caption font-medium text-ink-muted">
          {org ? org.code : 'Gabungan'}
        </span>
      </header>
      <div
        role="tablist"
        aria-label="Jenis laporan"
        className="tabs-scroll mb-5 flex gap-2 border-b border-border"
      >
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'h-11 border-b-2 px-4 text-body transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
              tab === id
                ? 'border-primary font-semibold text-ink'
                : 'border-transparent text-ink-muted hover:border-border-strong hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab !== 'sesi-penjualan' ? (
        <section
          aria-labelledby="report-filter-title"
          className="mb-4 rounded-xl border border-border bg-surface p-4"
        >
          <h2 id="report-filter-title" className="mb-3 text-h3">
            Filter Laporan
          </h2>
          {onSales && !orgId && combined ? (
            <fieldset className="mb-3 flex flex-wrap gap-x-5 gap-y-2">
              <legend className="mb-1.5 text-caption font-medium text-ink-muted">Organisasi</legend>
              {orgs.map((o) => (
                <label key={o.id} className="flex min-h-8 items-center gap-2 text-body">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={!excluded.includes(o.id)}
                    onChange={(e) =>
                      setExcluded((x) =>
                        e.target.checked ? x.filter((id) => id !== o.id) : [...x, o.id],
                      )
                    }
                  />
                  {o.name}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
              <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted">
                Dari tanggal
                <input
                  type="date"
                  className="h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted">
                Sampai tanggal
                <input
                  type="date"
                  className="h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              {onSales ? (
                <>
                  <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted sm:w-40">
                    Status transaksi
                    <select
                      className="h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ReportFilters['status'])}
                    >
                      <option value="">Semua</option>
                      <option value="completed">Selesai</option>
                      <option value="voided">Void</option>
                    </select>
                  </label>
                  {isSuper ? (
                    <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted sm:w-40">
                      Gender kasir
                      <select
                        className="h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink"
                        value={gender}
                        onChange={(e) => setGender(e.target.value as ReportFilters['gender'])}
                      >
                        <option value="">Semua</option>
                        <option value="male">Laki-laki</option>
                        <option value="female">Perempuan</option>
                        <option value="unset">Belum diisi</option>
                      </select>
                    </label>
                  ) : null}
                  <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted col-span-2 sm:min-w-44 sm:max-w-xs sm:flex-1">
                    Nomor struk
                    <input
                      className="h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink"
                      placeholder="Semua struk"
                      value={receipt}
                      onChange={(e) => setReceipt(e.target.value)}
                    />
                  </label>
                </>
              ) : null}
              <Button
                className="col-span-2 sm:col-span-1"
                loading={busy}
                disabled={!included.length && onSales}
                onClick={() => void run()}
              >
                Tampilkan
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-2 border-t border-border pt-4 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap">
              <Button variant="secondary" disabled={!hasData || !fresh} onClick={exportCsv}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Ekspor CSV
              </Button>
              <Button
                variant="secondary"
                disabled={!hasData || !fresh}
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Cetak / PDF
              </Button>
              <PdfExport
                filters={applied[tab] ?? current}
                orgs={orgs}
                canFinance={canFinance}
                disabled={!fresh || busy}
              />
              {onSales ? (
                <ExcelExport
                  filters={applied[tab] ?? current}
                  orgs={orgs}
                  disabled={!fresh || busy}
                />
              ) : null}
            </div>
          </div>
          {!fresh ? (
            <p role="status" className="mt-3 text-caption text-ink-muted">
              Tekan Tampilkan untuk menerapkan filter dan mengaktifkan ekspor.
            </p>
          ) : null}
        </section>
      ) : null}
      {error ? (
        <p role="alert" className="mb-4 rounded-md bg-danger-soft px-4 py-2 text-danger">
          {error}
        </p>
      ) : null}
      {busy ? <Skeleton className="h-40" /> : null}

      {tab === 'sesi-penjualan' ? (
        sessionBusy ? (
          <Skeleton className="h-40" />
        ) : sessionError ? (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
          >
            {sessionError}
            <Button variant="secondary" onClick={() => setTab('penjualan')}>
              Kembali
            </Button>
          </div>
        ) : sessions.length === 0 ? (
          <p className="text-ink-muted">Belum ada sesi penjualan.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dibuka</Th>
                <Th>Ditutup</Th>
                <Th>Laporan</Th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(session.opened_at)}</Td>
                  <Td className="whitespace-nowrap">
                    {session.closed_at ? formatDateTimeWIB(session.closed_at) : 'Masih terbuka'}
                  </Td>
                  <Td>
                    <Link to={`/laporan/sesi-penjualan/${session.id}`} className="underline">
                      Lihat laporan
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      ) : null}

      {!busy && tab === 'penjualan' && sales ? (
        <div className="print-area">
          <Section title="Ringkasan">
            <Simple
              head={['Ukuran', 'Nilai']}
              rows={[
                ['Penjualan', rp(sales.summary.total)],
                ['Transaksi selesai', sales.summary.tx_count],
                ['Produk terjual', sales.summary.items_sold],
                ['Rata-rata per transaksi', rp(sales.summary.avg_per_tx)],
                ['Dibatalkan', `${sales.summary.voided_count} (${rp(sales.summary.voided_total)})`],
              ]}
            />
          </Section>
          <Section title="Per hari">
            <Simple
              head={['Tanggal', 'Penjualan', 'Transaksi']}
              rows={sales.daily.map((d) => [formatDateOnly(d.day), rp(d.total), d.count])}
            />
          </Section>
          <Section title="Produk terlaris">
            <Simple
              head={['Produk', 'Jumlah', 'Pendapatan']}
              rows={sales.best_sellers.map((b) => [b.product_name, b.qty, rp(b.revenue)])}
            />
          </Section>
          <Section title="Per kategori">
            <Simple
              head={['Kategori', 'Jumlah', 'Pendapatan']}
              rows={sales.by_category.map((c) => [c.category, c.qty, rp(c.revenue)])}
            />
          </Section>
          <Section title="Transaksi dibatalkan">
            <Simple
              head={['No.', 'Total', 'Alasan']}
              rows={sales.voided.map((v) => [v.receipt_no, rp(v.total_amount), v.void_reason])}
            />
          </Section>
        </div>
      ) : null}

      {!busy && tab === 'keuangan' && fin ? (
        <div className="print-area">
          <Section title="Hasil operasional">
            <Simple
              head={['Ukuran', 'Nilai']}
              rows={[
                ['Penjualan bersih', rp(fin.sales_net)],
                ['Pengeluaran bersih', rp(fin.expenses_net)],
                ['Hasil operasional', rp(fin.operating_result)],
                ['Selisih kas (terpisah)', rp(fin.cash_variance)],
              ]}
            />
            <p className="mt-2 text-caption text-ink-muted">
              Hasil operasional tidak memuat modal awal, dana tambahan, pemasukan lain, dan selisih
              kas.
            </p>
          </Section>
          <Section title="Pemasukan non-penjualan (bukan pendapatan)">
            <Simple
              head={['Jenis', 'Bersih']}
              rows={fin.income_by_type.map((i) => [
                FUND_TYPE_LABELS[i.source_type as FundType] ?? i.source_type,
                rp(i.net),
              ])}
            />
          </Section>
          <Section title="Pengeluaran per kategori">
            <Simple
              head={['Kategori', 'Bersih']}
              rows={fin.expenses_by_category.map((e) => [e.category, rp(e.net)])}
            />
          </Section>
          <Section title="Pengeluaran per sumber dana">
            <Simple
              head={['Sumber dana', 'Bersih']}
              rows={fin.expenses_by_fund.map((e) => [e.fund, rp(e.net)])}
            />
          </Section>
          <Section title="Daftar pengeluaran">
            <Simple
              head={['Tanggal', 'Kategori', 'Keterangan', 'Nominal']}
              rows={fin.expenses.map((e) => [
                formatDateOnly(e.occurred_on),
                e.category ?? '—',
                `${e.description}${e.reversed ? ' (dibalik)' : ''}`,
                rp(e.amount),
              ])}
            />
          </Section>
          <Section title="Saldo sumber dana saat ini">
            <Simple
              head={['Sumber dana', 'Saldo']}
              rows={fin.fund_balances.map((f) => [
                `${f.name}${f.shared ? ' (bersama)' : ''}`,
                rp(f.balance),
              ])}
            />
          </Section>
          <Section title="Sesi kas">
            <Simple
              head={['Dibuka', 'Saldo awal', 'Saldo sistem', 'Uang fisik', 'Selisih']}
              rows={fin.sessions.map((s) => [
                formatDateOnly(s.opened_at.slice(0, 10)),
                rp(s.opening_balance),
                rp(s.system_balance),
                s.counted_cash != null ? rp(s.counted_cash) : '—',
                s.difference != null ? rp(s.difference) : '—',
              ])}
            />
          </Section>
        </div>
      ) : null}

      {!busy && tab === 'inventori' && inv ? (
        <div className="print-area">
          <Section title="Stok saat ini">
            <Simple
              head={['Produk', 'Stok', 'Status']}
              rows={inv.items.map((i) => [
                `${i.product_name} (${i.organization})${i.is_active ? '' : ' - nonaktif'}`,
                i.stock_qty,
                STATUS[i.status] ?? i.status,
              ])}
            />
          </Section>
          <Section title="Pergerakan pada periode">
            <Simple
              head={['Jenis', 'Jumlah', 'Kejadian']}
              rows={inv.movement_totals.map((m) => [
                MOVES[m.movement_type] ?? m.movement_type,
                m.qty,
                m.count,
              ])}
            />
          </Section>
          <Section title="Selisih stok (negatif akibat oversell)">
            <Simple
              head={['Produk', 'Stok']}
              rows={inv.deficits.map((d) => [d.product_name, d.stock_qty])}
            />
          </Section>
        </div>
      ) : null}
    </div>
  );
}
