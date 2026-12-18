import { formatIDR, visibleMenus } from '@wahidiyah/shared';
import {Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis,YAxis,} from 'recharts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { MENU } from '../../app/menu';
import { Button, MetricCard, Skeleton } from '../../components/ui';
import { Table, Td, Th } from '../../components/ui';
import { formatDateOnly, formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { dashboardSummary } from '../../services/finance';
import type { DashboardData } from '../../services/finance';
import { RANGE_LABELS, rangeFor } from './range';
import type { RangeKind } from './range';
import { showToast } from '../../lib/toast';
type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: DashboardData };

/** Grafik penjualan Recharts dengan alternatif tabel untuk aksesibilitas. */
function SalesChart({ daily }: { daily: DashboardData['daily'] }) {
  const chartData = daily.map((d) => ({
    ...d,
    dateLabel: formatDateOnly(d.day),
    sales: d.total,
  }));

  return (
    <div>
      <div
        role="img"
        aria-label="Grafik penjualan harian"
        className="h-64 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 12, right: 12, left: 12, bottom: 8 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="var(--border)"
            />

            <XAxis
              dataKey="dateLabel"
              tick={{ fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />

            <YAxis
              tickFormatter={(value: number) =>
                new Intl.NumberFormat('id-ID', {
                  notation: 'compact',
                  maximumFractionDigits: 1,
                }).format(value)
              }
              tick={{ fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={55}
            />

            <Tooltip
              formatter={(value) => [
                formatIDR(priceToMinor(Number(value))),
                'Penjualan',
              ]}
              labelFormatter={(label) => String(label)}
              contentStyle={{
                borderRadius: 12,
                border: '1px solid var(--border)',
                backgroundColor: 'var(--surface)',
              }}
            />

            <Bar
              dataKey="sales"
              name="Penjualan"
              fill="var(--primary)"
              radius={[5, 5, 0, 0]}
              maxBarSize={42}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <details className="mt-2">
        <summary className="cursor-pointer text-caption text-ink-muted">
          Lihat sebagai tabel
        </summary>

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
                <Td className="tabular text-right">
                  {formatIDR(priceToMinor(d.total))}
                </Td>
                <Td className="tabular text-right">{d.count}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </details>
    </div>
  );
}

/** W-02. Penjualan terpisah dari saldo kas; modal tidak tampil sebagai pendapatan. */
export function DashboardPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const quickMenus = context
    ? visibleMenus(context, orgId)
        .map((id) => MENU[id])
        .filter((m) => m.path !== '/dashboard')
    : [];
  const [range, setRange] = useState<RangeKind>('today');
  const [state, setState] = useState<State>({ phase: 'loading' });

  const load = useCallback(async (showNotification = false) => {
    setState({ phase: 'loading' });
    const { fromIso, toIso } = rangeFor(range);
    const res = await dashboardSummary(orgId, fromIso, toIso);
  
    if (res.ok) {
      setState({ phase: 'ready', data: res.data });
  
      if (showNotification) {
        showToast('success', 'Dashboard berhasil diperbarui.');
      }
    } else {
      setState({ phase: 'error', message: res.message });
  
      if (showNotification) {
        showToast('error', res.message);
      }
    }
  }, [orgId, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const d = state.phase === 'ready' ? state.data : null;
  const best = useMemo(() => Math.max(1, ...(d?.best_sellers.map((b) => b.qty) ?? [1])), [d]);

  return (
    <div>
      <section
        aria-label="Sambutan dashboard"
        className="motion-rise-in relative isolate overflow-hidden rounded-3xl bg-neutral-950 px-4 py-5 text-white shadow-lg sm:px-8 sm:py-9"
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

        <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="mb-3 text-xs uppercase tracking-[.18em] text-neutral-200">
              Sistem kasir digital
            </p>

            <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">
              Selamat datang, {context?.profile.full_name || 'Admin'}.
            </h1>

            <p className="mt-3 text-sm leading-6 text-neutral-300">
              Pantau aktivitas toko, penjualan, dan persediaan dalam satu tampilan.
            </p>
          </div>

          <label className="flex flex-col gap-2 text-sm text-neutral-200 sm:flex-row sm:items-center">
            Periode
            <select
              className="h-10 rounded-lg border border-white/20 bg-neutral-900 px-3 text-white"
              value={range}
              onChange={(e) => setRange(e.target.value as RangeKind)}
            >
              {(Object.keys(RANGE_LABELS) as RangeKind[]).map((k) => (
                <option key={k} value={k}>
                  {RANGE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {state.phase === 'loading' ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : state.phase === 'error' || !d ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
        >
          {state.phase === 'error' ? state.message : ''}{' '}
          <Button variant="secondary" onClick={() => void load(true)}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
            <MetricCard
              tone="dark"
              label="Penjualan"
              value={formatIDR(priceToMinor(d.sales.total))}
              note="Transaksi selesai"
            />
            <MetricCard
              label="Transaksi"
              value={String(d.sales.tx_count)}
              note={d.sales.voided_count > 0 ? `${d.sales.voided_count} dibatalkan` : undefined}
            />
            <MetricCard label="Produk terjual" value={String(d.sales.items_sold)} />
            {d.finance_visible ? (
              <>
                <MetricCard
                  label="Pengeluaran"
                  value={formatIDR(priceToMinor(d.expenses_net ?? 0))}
                  note="Bersih (setelah pembalikan)"
                />
                <MetricCard
                  label="Saldo kas"
                  value={formatIDR(priceToMinor(d.cash_balance ?? 0))}
                  note="Termasuk modal dan dana tambahan"
                />
              </>
            ) : null}
          </div>

          {quickMenus.length > 0 ? (
            <section
              aria-label="Akses cepat"
              className="mt-6 rounded-xl border border-border bg-surface p-4 sm:p-6"
            >
              <h2 className="text-h3">Akses cepat</h2>
              <p className="mb-4 text-caption text-ink-muted">Pilih menu untuk mulai bekerja</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
                {quickMenus.map((m) => {
                  const Icon = m.icon;
                  return (
                    <Link
                      key={m.path}
                      to={m.path}
                      className="flex items-center gap-3 rounded-xl border border-border bg-bg p-3 transition sm:p-4-colors duration-fast ease-soft hover:border-border-strong hover:bg-surface-2"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="text-body font-medium">Buka {m.label}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
            <section
              aria-label="Tren penjualan"
              className="rounded-xl border border-border bg-surface p-6"
            >
              <h2 className="mb-3 text-h3">Tren penjualan</h2>
              {d.daily.length === 0 ? (
                <p className="text-ink-muted">Belum ada penjualan pada periode ini.</p>
              ) : (
                <SalesChart daily={d.daily} />
              )}
            </section>
            <section
              aria-label="Produk terlaris"
              className="rounded-xl border border-border bg-surface p-6"
            >
              <h2 className="mb-3 text-h3">Produk terlaris</h2>
              {d.best_sellers.length === 0 ? (
                <p className="text-ink-muted">Belum ada data.</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {d.best_sellers.map((b, i) => (
                    <li key={b.product_name}>
                      <div className="flex justify-between text-body">
                        <span>
                          {i + 1}. {b.product_name}
                        </span>
                        <span className="tabular">{b.qty}</span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-2">
                        <div
                          className="h-2 rounded-full bg-primary"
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
            className="mt-6 rounded-xl border border-border bg-surface p-4 sm:p-6"
          >
            <h2 className="mb-3 text-h3">Transaksi terbaru</h2>
            {d.recent.length === 0 ? (
              <p className="text-ink-muted">Belum ada transaksi.</p>
            ) : (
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
                        <Link className="underline" to={`/transaksi/${r.id}`}>
                          {r.receipt_no}
                        </Link>
                      </Td>
                      <Td>{formatDateTimeWIB(r.created_at)}</Td>
                      <Td className="tabular text-right">
                        {formatIDR(priceToMinor(r.total_amount))}
                      </Td>
                      <Td>{r.status === 'completed' ? 'Selesai' : 'Dibatalkan'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
