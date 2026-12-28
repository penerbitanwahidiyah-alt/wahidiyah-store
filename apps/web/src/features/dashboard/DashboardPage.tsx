import { formatIDR, visibleMenus } from '@wahidiyah/shared';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { MENU } from '../../app/menu';
import { Button, Skeleton, Table, Td, Th } from '../../components/ui';
import MagicBento from '../../components/ui/MagicBento';
import SplitText from '../../components/ui/SplitText';
import type { MagicBentoItem } from '../../components/ui/MagicBento';
import { formatDateOnly, formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { dashboardSummary } from '../../services/finance';
import type { DashboardData } from '../../services/finance';
import { listStock } from '../../services/inventory';
import type { StockRow } from '../../services/inventory';
import { GlowPanel } from './GlowPanel';
import { RANGE_LABELS, rangeFor } from './range';
import type { RangeKind } from './range';
import { showToast } from '../../lib/toast';
import { useLatestRequest } from '../../lib/useLatestRequest';
type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: DashboardData };

type StockState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'unavailable' }
  | { phase: 'ready'; rows: StockRow[] };

/** Konfigurasi awal MagicBento untuk Akses cepat (kolom turun 4 → 2 → 1 mengikuti lebar kontainer). */
const BENTO_ROW_HEIGHT = 100;
const BENTO_GAP = 10;
const BENTO_RADIUS = 10;

/** Warna MagicBento mengikuti design token aplikasi; efek cahaya dan border glow tetap bawaan. */
const BENTO_TOKENS = {
  '--mb-surface': 'var(--surface)',
  '--mb-edge': 'var(--border)',
  '--mb-highlight': 'transparent',
  '--mb-ink': 'var(--text)',
  '--mb-muted': 'var(--text-muted)',
  '--mb-focus': 'var(--primary)',
} as CSSProperties;

/** Efek sorot mengikuti kursor hanya relevan pada perangkat yang mendukung hover. */
const canHover = () =>
  typeof window === 'undefined' || window.matchMedia?.('(hover: hover)').matches !== false;

/** Grafik penjualan Recharts dengan alternatif tabel untuk aksesibilitas. */
function SalesChart({ daily }: { daily: DashboardData['daily'] }) {
  const chartData = daily.map((d) => ({
    ...d,
    dateLabel: formatDateOnly(d.day),
    sales: d.total,
  }));

  return (
    <div>
      <div role="img" aria-label="Grafik penjualan harian" className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 12, right: 12, left: 12, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />

            <XAxis
              dataKey="dateLabel"
              tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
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
              tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              tickLine={false}
              axisLine={false}
              width={55}
            />

            <Tooltip
              formatter={(value) => [formatIDR(priceToMinor(Number(value))), 'Penjualan']}
              labelFormatter={(label) => String(label)}
              cursor={{ stroke: 'var(--border)', strokeDasharray: '4 4' }}
              contentStyle={{
                borderRadius: 12,
                border: '1px solid var(--border)',
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
              }}
              labelStyle={{ color: 'var(--text)' }}
            />

            <Line
              type="monotone"
              dataKey="sales"
              name="Penjualan"
              stroke="var(--primary)"
              strokeWidth={3}
              dot={{
                r: 3,
                fill: 'var(--primary)',
                strokeWidth: 0,
              }}
              activeDot={{
                r: 6,
                fill: 'var(--primary)',
                stroke: 'var(--surface)',
                strokeWidth: 2,
              }}
              connectNulls={false}
            />
          </LineChart>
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
                <Td className="tabular text-right">{formatIDR(priceToMinor(d.total))}</Td>
                <Td className="tabular text-right">{d.count}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </details>
    </div>
  );
}

/** Kartu angka untuk MagicBento; Penjualan disorot gelap dan dua kali lebih lebar. */
function metricItems(d: DashboardData): MagicBentoItem[] {
  const money = (value: number) => formatIDR(priceToMinor(value));
  const metric = (label: string, value: string, note?: string, dark = false): MagicBentoItem => ({
    id: label,
    colSpan: dark ? 2 : 1,
    content: (
      <div
        className={
          dark
            ? 'kpi-dark sidebar-dark absolute inset-0 !bg-transparent p-[var(--mb-pad)]'
            : undefined
        }
      >
        <p className="text-caption text-ink-muted">{label}</p>
        <p className="tabular mt-1 break-words text-h2 text-ink">{value}</p>
        {note ? <p className="mt-1 text-caption text-ink-muted">{note}</p> : null}
      </div>
    ),
  });

  return [
    metric('Penjualan', money(d.sales.total), 'Transaksi selesai', true),
    metric(
      'Transaksi',
      String(d.sales.tx_count),
      d.sales.voided_count > 0 ? `${d.sales.voided_count} dibatalkan` : undefined,
    ),
    metric('Produk terjual', String(d.sales.items_sold)),
    ...(d.finance_visible
      ? [
          metric('Pengeluaran', money(d.expenses_net ?? 0), 'Bersih (setelah pembalikan)'),
          metric('Saldo kas', money(d.cash_balance ?? 0), 'Termasuk modal dan dana tambahan'),
        ]
      : []),
  ];
}

/** W-02. Penjualan terpisah dari saldo kas; modal tidak tampil sebagai pendapatan. */
export function DashboardPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const quickMenus = useMemo(
    () =>
      context
        ? visibleMenus(context, orgId)
            .map((id) => MENU[id])
            .filter((m) => m.path !== '/dashboard')
        : [],
    [context, orgId],
  );
  const [hoverCapable] = useState(canHover);
  // Kartu Akses cepat memakai MagicBento; seluruh kartu adalah Link (navigasi SPA, fokus keyboard).
  const quickItems = useMemo<MagicBentoItem[]>(
    () =>
      quickMenus.map((m) => {
        const Icon = m.icon;
        return {
          id: m.path,
          content: (
            <Link
              to={m.path}
              className="flex h-full cursor-pointer flex-col justify-between rounded-[var(--mb-inner-radius)] focus-visible:outline-none after:absolute after:inset-0 after:rounded-[var(--mb-radius)] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-body-lg font-medium text-ink">Buka {m.label}</span>
            </Link>
          ),
        };
      }),
    [quickMenus],
  );
  const [range, setRange] = useState<RangeKind>('today');
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [stockState, setStockState] = useState<StockState>({ phase: 'loading' });

  const beginRequest = useLatestRequest();
  const beginStockRequest = useLatestRequest();

  const loadStock = useCallback(async () => {
    const isCurrent = beginStockRequest();

    if (!orgId) {
      setStockState({ phase: 'unavailable' });
      return;
    }

    setStockState({ phase: 'loading' });

    const res = await listStock(orgId);

    if (!isCurrent()) return;

    if (!res.ok) {
      setStockState({ phase: 'error', message: res.message });
      return;
    }

    const rows = res.rows.filter(
      (row) => row.is_active && (row.status === 'low' || row.status === 'out' || row.has_deficit),
    );

    setStockState({ phase: 'ready', rows });
  }, [orgId, beginStockRequest]);

  useEffect(() => {
    void loadStock();
  }, [loadStock]);

  const load = useCallback(
    async (showNotification = false) => {
      const isCurrent = beginRequest();
      setState({ phase: 'loading' });
      const { fromIso, toIso } = rangeFor(range);
      const res = await dashboardSummary(orgId, fromIso, toIso);
      if (!isCurrent()) return;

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
    },
    [orgId, range, beginRequest],
  );
  const handleAnimationComplete = () => {
    console.log('All letters have animated!');
  };

  useEffect(() => {
    void load();
  }, [load]);

  const d = state.phase === 'ready' ? state.data : null;
  const best = useMemo(() => Math.max(1, ...(d?.best_sellers.map((b) => b.qty) ?? [1])), [d]);

  return (
    <div>
      <section aria-label="Sambutan dashboard" className="motion-rise-in rounded-xl shadow-lg">
        <GlowPanel dark>
          <div className="relative isolate px-4 py-5 sm:px-8 sm:py-9">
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
                <p className="mb-3 text-caption uppercase tracking-[.18em] text-ink-muted">
                  Sistem kasir digital
                </p>

                <SplitText
                  tag="h1"
                  text={`Selamat datang, ${context?.profile.full_name || 'Admin'}.`}
                  className="text-h1 tracking-tight text-ink sm:text-display"
                  effect="wave"
                  splitType="chars"
                  delay={50}
                  duration={0.8}
                  trigger="click"
                  loop={false}
                  hoverEffect="wave"
                  textAlign="left"
                  onLetterAnimationComplete={handleAnimationComplete}
                />

                <p className="mt-3 text-body text-ink-muted">
                  Pantau aktivitas toko, penjualan, dan persediaan dalam satu tampilan.
                </p>
              </div>

              <label className="flex flex-col gap-2 text-body text-ink-muted sm:flex-row sm:items-center">
                Periode
                <select
                  className="h-10 rounded-sm border border-border-strong bg-surface-2 px-3 text-ink"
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
          </div>
        </GlowPanel>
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
          className="rounded-lg border border-danger bg-danger-soft p-4 text-danger"
        >
          {state.phase === 'error' ? state.message : ''}{' '}
          <Button variant="secondary" onClick={() => void load(true)}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4">
            <MagicBento
              items={metricItems(d)}
              columns={d.finance_visible ? 6 : 4}
              rowHeight={136}
              gap={BENTO_GAP}
              radius={BENTO_RADIUS}
              theme="light"
              enableBorderGlow={hoverCapable}
              enableSpotlight={hoverCapable}
              clickEffect={false}
              style={BENTO_TOKENS}
            />
          </div>

          {quickMenus.length > 0 ? (
            <section aria-label="Akses cepat" className="mt-4">
              <h2 className="text-body-lg font-semibold">Akses cepat</h2>
              <p className="mb-3 text-xs text-ink-muted">Pilih menu untuk mulai bekerja</p>
              <MagicBento
                items={quickItems}
                columns={4}
                rowHeight={BENTO_ROW_HEIGHT}
                gap={BENTO_GAP}
                radius={BENTO_RADIUS}
                theme="light"
                enableBorderGlow={hoverCapable}
                enableSpotlight={hoverCapable}
                clickEffect
                style={BENTO_TOKENS}
              />
            </section>
          ) : null}

          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
            <section aria-label="Tren penjualan" className="min-w-0">
              <GlowPanel>
                <div className="p-6">
                  {' '}
                  <h2 className="mb-3 text-h3">Tren penjualan</h2>
                  {d.daily.length === 0 ? (
                    <p className="text-ink-muted">Belum ada penjualan pada periode ini.</p>
                  ) : (
                    <SalesChart daily={d.daily} />
                  )}
                </div>
              </GlowPanel>
            </section>
            <section aria-label="Produk terlaris" className="min-w-0">
              <GlowPanel>
                <div className="p-6">
                  {' '}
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
                </div>
              </GlowPanel>
            </section>
          </div>

          <section aria-label="Transaksi terbaru" className="mt-6">
            <GlowPanel>
              <div className="p-4 sm:p-6">
                {' '}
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
              </div>
            </GlowPanel>
          </section>
        </>
      )}
    </div>
  );
}
