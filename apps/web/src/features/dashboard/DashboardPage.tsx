import { formatIDR, visibleMenus } from '@wahidiyah/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Package, ReceiptText, ShoppingBag, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { MENU } from '../../app/menu';
import { Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateOnly, formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { dashboardSummary } from '../../services/finance';
import type { DashboardData } from '../../services/finance';
import { RANGE_LABELS, rangeFor } from './range';
import type { RangeKind } from './range';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: DashboardData };

type Formatter = (value: number) => string;

/** Angka bergerak singkat; menghormati preferensi reduced motion perangkat. */
function CountUp({ value, formatter, duration = 560 }: {
  value: number;
  formatter: Formatter;
  duration?: number;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      return;
    }
    const started = performance.now();
    let frame = 0;
    const tick = () => {
      const progress = Math.min(1, (performance.now() - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) frame = window.setTimeout(tick, 16);
    };
    frame = window.setTimeout(tick, 16);
    return () => window.clearTimeout(frame);
  }, [value, duration]);

  return <>{formatter(display)}</>;
}

function MetricTile({
  label, value, formatter, note, icon: Icon, featured = false, delay = 0,
}: {
  label: string;
  value: number;
  formatter: Formatter;
  note?: string;
  icon: typeof ShoppingBag;
  featured?: boolean;
  delay?: number;
}) {
  return (
    <article
      className={`motion-rise-in rounded-2xl border p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-md ${
        featured
          ? 'border-neutral-800 bg-neutral-950 text-white'
          : 'border-border bg-surface text-ink'
      }`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className={`text-caption font-medium ${featured ? 'text-neutral-300' : 'text-ink-muted'}`}>
          {label}
        </p>
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${
          featured ? 'bg-white/10 text-white' : 'bg-surface-2 text-ink'
        }`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      <p className="tabular mt-4 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
        <CountUp value={value} formatter={formatter} />
      </p>
      {note ? (
        <p className={`mt-2 text-caption ${featured ? 'text-neutral-400' : 'text-ink-muted'}`}>
          {note}
        </p>
      ) : null}
    </article>
  );
}

/** Grafik batang SVG dengan tabel alternatif untuk keterbacaan (UI/UX 4.6). */
function SalesChart({ daily }: { daily: DashboardData['daily'] }) {
  const max = Math.max(1, ...daily.map((d) => d.total));
  const width = 100 / Math.max(1, daily.length);
  return (
    <div>
      <svg
        role="img"
        aria-label="Grafik penjualan harian"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-40 w-full overflow-visible"
      >
        <line x1="0" y1="39.5" x2="100" y2="39.5" stroke="currentColor" opacity=".15" />
        {daily.map((d, i) => {
          const h = (d.total / max) * 36;
          return (
            <rect
              key={d.day}
              x={i * width + width * 0.15}
              y={40 - h}
              width={width * 0.7}
              height={h}
              fill={d.total === max ? '#111111' : '#a3a3a3'}
              rx="1"
            />
          );
        })}
      </svg>
      <details className="mt-3">
        <summary className="cursor-pointer text-caption font-medium text-ink-muted hover:text-ink">
          Lihat data penjualan sebagai tabel
        </summary>
        <div className="mt-3 overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th className="text-right">Penjualan</Th>
                <Th className="text-right">Transaksi</Th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.day}>
                  <Td>{formatDateOnly(d.day)}</Td>
                  <Td className="tabular text-right">{formatIDR(priceToMinor(d.total))}</Td>
                  <Td className="tabular text-right">{d.count}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </details>
    </div>
  );
}

/** W-02. Penjualan terpisah dari saldo kas; modal tidak tampil sebagai pendapatan. */
export function DashboardPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const org = context?.memberships.find((m) => m.organization_id === orgId);
  const quickMenus = context
    ? visibleMenus(context, orgId)
        .map((id) => MENU[id])
        .filter((m) => m.path !== '/dashboard')
    : [];
  const [range, setRange] = useState<RangeKind>('today');
  const [state, setState] = useState<State>({ phase: 'loading' });

  const load = useCallback(async () => {
    setState({ phase: 'loading' });
    const { fromIso, toIso } = rangeFor(range);
    const res = await dashboardSummary(orgId, fromIso, toIso);
    setState(
      res.ok ? { phase: 'ready', data: res.data } : { phase: 'error', message: res.message },
    );
  }, [orgId, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const d = state.phase === 'ready' ? state.data : null;
  const best = useMemo(() => Math.max(1, ...(d?.best_sellers.map((b) => b.qty) ?? [1])), [d]);

  return (
    <div className="space-y-6">
      <section
        aria-label="Sambutan dashboard"
        className="motion-rise-in relative isolate overflow-hidden rounded-3xl bg-neutral-950 px-6 py-7 text-white shadow-lg sm:px-8 sm:py-9"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(135deg, transparent 48%, rgba(255,255,255,.12) 49%, transparent 50%), radial-gradient(circle at 82% 18%, rgba(255,255,255,.22), transparent 28%)',
            backgroundSize: '34px 34px, auto',
          }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-24 -z-10 h-64 w-64 rounded-full border border-white/15" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-2 -top-14 -z-10 h-44 w-44 rounded-full border border-white/10" />
        <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium uppercase tracking-[.18em] text-neutral-200">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              Sistem kasir digital
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Selamat datang, {context?.profile.full_name || 'Admin'}.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-neutral-300 sm:text-base">
              Pantau aktivitas toko, penjualan, dan persediaan dalam satu tampilan.
              {org ? ` Organisasi aktif: ${org.code}.` : ' Mode Gabungan.'}
            </p>
          </div>
          <label className="flex min-w-48 flex-col gap-2 text-xs font-medium uppercase tracking-wider text-neutral-300">
            Periode laporan
            <select
              className="h-11 w-full rounded-xl border border-white/20 bg-white/10 px-3 text-sm font-medium normal-case tracking-normal text-white outline-none transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
              value={range}
              onChange={(e) => setRange(e.target.value as RangeKind)}
            >
              {(Object.keys(RANGE_LABELS) as RangeKind[]).map((k) => (
                <option key={k} value={k} className="bg-white text-neutral-950">
                  {RANGE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {state.phase === 'loading' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : state.phase === 'error' || !d ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger/40 bg-danger-soft p-5 text-danger"
        >
          <p className="mb-3">{state.phase === 'error' ? state.message : 'Data dashboard belum tersedia.'}</p>
          <Button variant="secondary" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <>
          <section aria-label="Statistik toko">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-h3">Ringkasan toko</h2>
                <p className="mt-1 text-caption text-ink-muted">{RANGE_LABELS[range]}</p>
              </div>
              <span className="hidden rounded-full border border-border bg-surface px-3 py-1 text-xs text-ink-muted sm:inline-flex">
                Data diperbarui saat periode dibuka
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricTile
                featured
                label="Penjualan"
                value={priceToMinor(d.sales.total)}
                formatter={formatIDR}
                note="Transaksi selesai"
                icon={ShoppingBag}
              />
              <MetricTile
                label="Transaksi"
                value={d.sales.tx_count}
                formatter={(v) => String(v)}
                note={d.sales.voided_count > 0 ? `${d.sales.voided_count} dibatalkan` : 'Jumlah transaksi'}
                icon={ReceiptText}
                delay={50}
              />
              <MetricTile
                label="Produk terjual"
                value={d.sales.items_sold}
                formatter={(v) => String(v)}
                note="Total unit barang"
                icon={Package}
                delay={100}
              />
              {d.finance_visible ? (
                <>
                  <MetricTile
                    label="Pengeluaran"
                    value={priceToMinor(d.expenses_net ?? 0)}
                    formatter={formatIDR}
                    note="Bersih setelah pembalikan"
                    icon={Wallet}
                    delay={150}
                  />
                  <MetricTile
                    label="Saldo kas"
                    value={priceToMinor(d.cash_balance ?? 0)}
                    formatter={formatIDR}
                    note="Termasuk modal dan dana tambahan"
                    icon={Wallet}
                    delay={200}
                  />
                </>
              ) : null}
            </div>
          </section>

          {quickMenus.length > 0 ? (
            <section
              aria-label="Akses cepat"
              className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
            >
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-h3">Akses cepat</h2>
                  <p className="mt-1 text-caption text-ink-muted">Pilih menu untuk mulai bekerja</p>
                </div>
                <ArrowUpRight className="h-5 w-5 text-ink-muted" aria-hidden="true" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {quickMenus.map((m, i) => {
                  const Icon = m.icon;
                  return (
                    <Link
                      key={m.path}
                      to={m.path}
                      className="group flex min-h-20 items-center justify-between gap-3 rounded-2xl border border-border bg-bg p-4 transition duration-200 hover:-translate-y-1 hover:border-neutral-500 hover:bg-surface hover:shadow-md active:scale-[.98]"
                      style={{ animationDelay: `${i * 35}ms` }}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-neutral-950 text-white transition duration-200 group-hover:rotate-3 group-hover:scale-105">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-semibold">Buka {m.label}</span>
                      </span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
            <section
              aria-label="Tren penjualan"
              className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
            >
              <div className="mb-4">
                <h2 className="text-h3">Tren penjualan</h2>
                <p className="mt-1 text-caption text-ink-muted">Pergerakan penjualan berdasarkan hari</p>
              </div>
              {d.daily.length === 0 ? (
                <div className="flex min-h-40 items-center justify-center rounded-xl bg-bg px-4 text-center text-sm text-ink-muted">
                  Belum ada penjualan pada periode ini.
                </div>
              ) : (
                <SalesChart daily={d.daily} />
              )}
            </section>
            <section
              aria-label="Produk terlaris"
              className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
            >
              <div className="mb-4">
                <h2 className="text-h3">Produk terlaris</h2>
                <p className="mt-1 text-caption text-ink-muted">Berdasarkan jumlah unit terjual</p>
              </div>
              {d.best_sellers.length === 0 ? (
                <p className="rounded-xl bg-bg p-4 text-sm text-ink-muted">Belum ada data.</p>
              ) : (
                <ol className="flex flex-col gap-4">
                  {d.best_sellers.map((b, i) => (
                    <li key={b.product_name}>
                      <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate font-medium">
                          <span className="mr-2 text-xs text-ink-muted">{String(i + 1).padStart(2, '0')}</span>
                          {b.product_name}
                        </span>
                        <span className="tabular shrink-0 font-semibold">{b.qty}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-neutral-900 transition-[width] duration-500"
                          style={{ width: `${(b.qty / best) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <section
            aria-label="Transaksi terbaru"
            className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-h3">Transaksi terbaru</h2>
                <p className="mt-1 text-caption text-ink-muted">Aktivitas transaksi terakhir pada periode terpilih</p>
              </div>
              <ReceiptText className="h-5 w-5 text-ink-muted" aria-hidden="true" />
            </div>
            {d.recent.length === 0 ? (
              <p className="rounded-xl bg-bg p-4 text-sm text-ink-muted">Belum ada transaksi.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <thead>
                    <tr>
                      <Th>No.</Th>
                      <Th>Waktu (WIB)</Th>
                      <Th className="text-right">Total</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.recent.map((r) => (
                      <tr key={r.id}>
                        <Td>
                          <Link className="font-medium underline decoration-neutral-300 underline-offset-4 hover:decoration-current" to={`/transaksi/${r.id}`}>
                            {r.receipt_no}
                          </Link>
                        </Td>
                        <Td>{formatDateTimeWIB(r.created_at)}</Td>
                        <Td className="tabular text-right">{formatIDR(priceToMinor(r.total_amount))}</Td>
                        <Td>
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                            r.status === 'completed'
                              ? 'bg-neutral-900 text-white'
                              : 'bg-surface-2 text-ink-muted'
                          }`}>
                            {r.status === 'completed' ? 'Selesai' : 'Dibatalkan'}
                          </span>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
