import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Filters } from '../components/Filters';
import { LineChart } from '../components/LineChart';
import { Card, Empty, Hero, Metric, Screen } from '../components/ui';
import { usePublicData } from '../hooks/usePublicData';
import { formatIDR } from '../lib/format';
import { useOrg } from '../OrgContext';
import { api, type BestSellers, type StockStatus } from '../services/api';
import { colors, font, radius, space } from '../theme';

const hidden = (d: { available: boolean }) => d.available === false;

/** M-01 Beranda: ringkasan hari ini; bagian yang dimatikan Super Admin disembunyikan (bukan kosong). */
export function HomeScreen() {
  const { org, range } = useOrg();
  const sum = usePublicData(`sum:${org}:${range}`, () => api.salesSummary(org, range));
  const chart = usePublicData(`chart:${org}:${range}`, () => api.salesChart(org, range));
  const best = usePublicData(`best:${org}:${range}`, () => api.bestSellers(org, range));
  const fin = usePublicData(`fin:${org}:${range}`, () => api.financeSummary(org, range));
  const s = sum.state;
  return (
    <Screen
      state={s}
      refreshing={sum.refreshing}
      onRefresh={() => {
        void sum.refresh();
        void chart.refresh();
        void best.refresh();
        void fin.refresh();
      }}
      onRetry={() => void sum.retry()}
      updatedAt={(d) => (d.available ? d.updated_at : undefined)}
      header={
        <>
          <Hero />
          <Filters />
        </>
      }
    >
      {(d) => (
        <>
          {!hidden(d) && d.available ? (
            <View style={styles.row}>
              <Metric dark label="Penjualan" value={formatIDR(d.total_sales)} />
              <Metric label="Transaksi" value={String(d.tx_count)} />
              <Metric label="Produk terjual" value={String(d.items_sold)} />
            </View>
          ) : null}
          {chart.state.phase === 'ready' && chart.state.data.available ? (
            <Card title="Tren penjualan">
              <Trend points={chart.state.data.points} />
            </Card>
          ) : null}
          {best.state.phase === 'ready' && best.state.data.available ? (
            <Card title="Produk terlaris">
              <BestList items={best.state.data.items} />
            </Card>
          ) : null}
          {fin.state.phase === 'ready' && fin.state.data.available ? (
            <Card title="Ringkasan keuangan">
              <View style={styles.line}>
                <Text style={styles.text}>Penjualan</Text>
                <Text style={styles.text}>{formatIDR(fin.state.data.sales_total)}</Text>
              </View>
              <View style={styles.line}>
                <Text style={styles.text}>Pengeluaran bersih</Text>
                <Text style={styles.text}>{formatIDR(fin.state.data.expense_total)}</Text>
              </View>
              <View style={styles.line}>
                <Text style={styles.text}>Saldo kas</Text>
                <Text style={styles.text}>{formatIDR(fin.state.data.cash_balance)}</Text>
              </View>
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** Grafik garis; daftar nilai di bawahnya berfungsi sebagai tabel alternatif. */
function Trend({ points }: { points: Array<{ t: string; total: number }> }) {
  if (points.length === 0) return <Empty text="Belum ada penjualan pada periode ini." />;
  return (
    <View>
      <LineChart points={points} />
      {points.slice(-6).map((p, index) => (
  <View key={`${p.t}-${index}`} style={styles.line}>
          <Text style={styles.muted}>{p.t}</Text>
          <Text style={styles.muted}>{formatIDR(p.total)}</Text>
        </View>
      ))}
    </View>
  );
}

/** Produk terlaris dengan batang proporsi seperti di web. */
function BestList({ items }: { items: BestSellers['items'] }) {
  if (items.length === 0) return <Empty text="Belum ada data." />;
  const max = Math.max(1, ...items.map((i) => i.qty_sold));
  return (
    <View style={{ gap: space.sm }}>
      {items.map((i) => (
        <View key={i.rank} style={{ gap: 2 }}>
          <View style={styles.line}>
            <Text style={[styles.text, styles.grow]}>
              {i.rank}. {i.product_name}
            </Text>
            <Text style={styles.text}>{i.qty_sold}</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${(i.qty_sold / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** M-02 Organisasi: kartu per organisasi dan total gabungan. */
export function OrganizationsScreen() {
  const { range } = useOrg();
  const o = usePublicData(`ov:${range}`, () => api.overview(range));
  return (
    <Screen
      state={o.state}
      refreshing={o.refreshing}
      onRefresh={() => void o.refresh()}
      onRetry={() => void o.retry()}
      updatedAt={(d) => (d.available ? d.updated_at : undefined)}
      header={<Filters />}
    >
      {(d) =>
        !d.available ? (
          <Empty text="Ringkasan organisasi tidak ditampilkan." />
        ) : (
          <>
            {d.orgs.map((org) => (
              <Card key={org.code} title={`${org.code} · ${org.name}`}>
                <View style={styles.line}>
                  <Text style={styles.text}>Penjualan</Text>
                  <Text style={styles.text}>{formatIDR(org.total_sales)}</Text>
                </View>
                <View style={styles.line}>
                  <Text style={styles.text}>Transaksi</Text>
                  <Text style={styles.text}>{org.tx_count}</Text>
                </View>
                <View style={styles.line}>
                  <Text style={styles.text}>Produk terjual</Text>
                  <Text style={styles.text}>{org.items_sold}</Text>
                </View>
                {org.session_status ? (
                  <Text style={styles.muted}>
                    {org.session_status === 'open' ? '● Kas terbuka' : '○ Kas tertutup'}
                  </Text>
                ) : null}
              </Card>
            ))}
            <Card title="Gabungan">
              <View style={styles.line}>
                <Text style={styles.text}>Penjualan</Text>
                <Text style={styles.text}>{formatIDR(d.combined.total_sales)}</Text>
              </View>
              <View style={styles.line}>
                <Text style={styles.text}>Transaksi</Text>
                <Text style={styles.text}>{d.combined.tx_count}</Text>
              </View>
            </Card>
          </>
        )
      }
    </Screen>
  );
}

/** M-03/M-04/M-05 Penjualan: ringkasan, grafik, dan produk terlaris. */
export function SalesScreen() {
  const { org, range } = useOrg();
  const sum = usePublicData(`s:${org}:${range}`, () => api.salesSummary(org, range));
  const chart = usePublicData(`c:${org}:${range}`, () => api.salesChart(org, range));
  const best = usePublicData(`b:${org}:${range}`, () => api.bestSellers(org, range));
  return (
    <Screen
      state={sum.state}
      refreshing={sum.refreshing}
      onRefresh={() => {
        void sum.refresh();
        void chart.refresh();
        void best.refresh();
      }}
      onRetry={() => void sum.retry()}
      updatedAt={(d) => (d.available ? d.updated_at : undefined)}
      header={<Filters />}
    >
      {(d) =>
        !d.available ? (
          <Empty text="Ringkasan penjualan tidak ditampilkan." />
        ) : (
          <>
            <View style={styles.row}>
              <Metric dark label="Total penjualan" value={formatIDR(d.total_sales)} />
              <Metric label="Rata-rata per transaksi" value={formatIDR(d.avg_per_tx)} />
            </View>
            {chart.state.phase === 'ready' && chart.state.data.available ? (
              <Card title="Tren penjualan">
                <Trend points={chart.state.data.points} />
              </Card>
            ) : null}
            {best.state.phase === 'ready' && best.state.data.available ? (
              <Card title="Produk terlaris">
                <BestList items={best.state.data.items} />
              </Card>
            ) : null}
          </>
        )
      }
    </Screen>
  );
}

const STATUS = { available: 'Tersedia', low: 'Menipis', out: 'Habis' } as const;
const STATUS_ICON = { available: '✓', low: '!', out: '✕' } as const;
const TONE = {
  available: { color: colors.success, soft: colors.successSoft },
  low: { color: colors.warning, soft: colors.warningSoft },
  out: { color: colors.danger, soft: colors.dangerSoft },
} as const;

/** M-06 Stok: hanya status (ikon + teks), tanpa angka stok [A-5]. */
export function StockScreen() {
  const { org } = useOrg();
  const st = usePublicData(`st:${org}`, () => api.stockStatus(org));
  return (
    <Screen
      state={st.state}
      refreshing={st.refreshing}
      onRefresh={() => void st.refresh()}
      onRetry={() => void st.retry()}
      updatedAt={(d) => (d.available ? d.updated_at : undefined)}
      header={<Filters withRange={false} />}
    >
      {(d) =>
        !d.available ? (
          <Empty text="Informasi stok tidak ditampilkan." />
        ) : d.items.length === 0 ? (
          <Empty text="Belum ada produk." />
        ) : (
          <View style={styles.list}>
            {d.items.map((i) => (
              <StockCard key={i.product_id} item={i} />
            ))}
          </View>
        )
      }
    </Screen>
  );
}

/** Kartu stok seperti daftar kartu web: garis aksen di kiri dan badge status (ikon + teks). */
function StockCard({ item }: { item: StockStatus['items'][number] }) {
  const tone = TONE[item.status];
  return (
    <View
      style={[styles.itemCard, { borderLeftColor: tone.color }]}
      accessible
      accessibilityLabel={`${item.product_name}: ${STATUS[item.status]}`}
    >
      <View style={styles.grow}>
        <Text style={styles.itemTitle}>{item.product_name}</Text>
        {item.category ? <Text style={styles.muted}>{item.category}</Text> : null}
      </View>
      <Text style={[styles.badge, { color: tone.color, backgroundColor: tone.soft }]}>
        {STATUS_ICON[item.status]} {STATUS[item.status]}
      </Text>
    </View>
  );
}

/** M-07 Info publik. */
export function InfoScreen() {
  const i = usePublicData('info', () => api.info());
  return (
    <Screen
      state={i.state}
      refreshing={i.refreshing}
      onRefresh={() => void i.refresh()}
      onRetry={() => void i.retry()}
    >
      {(d) => (
        <>
          <Card title={d.app}>
            {d.orgs.map((o) => (
              <Text key={o.code} style={styles.text}>
                {o.code} · {o.name}
              </Text>
            ))}
          </Card>
          <Card title="Kebijakan data">
            <Text style={styles.text}>{d.policy}</Text>
          </Card>
          <Text style={styles.muted}>Versi 0.1.0 · Hanya baca, tanpa login.</Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: 4,
  },
  grow: { flex: 1 },
  text: { color: colors.text, fontSize: font.body },
  muted: { color: colors.muted, fontSize: font.caption },
  track: { height: 7, borderRadius: radius.pill, backgroundColor: colors.surface2 },
  fill: { height: 7, borderRadius: radius.pill, backgroundColor: colors.primary },
  list: { gap: space.md },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
  },
  itemTitle: { color: colors.text, fontSize: font.h3, fontWeight: '600' },
  badge: {
    overflow: 'hidden',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: font.caption,
    fontWeight: '600',
  },
});
