import { formatIDR } from '@wahidiyah/shared';
import { formatDateOnly } from '../../../lib/format';
import { priceToMinor } from '../../../lib/price';
import type { FinanceReport, SalesReport } from '../../../services/reports';
import type { ExportTx } from '../../../services/reportExport';
import type { FundType } from '../../../services/finance';
import { FUND_TYPE_LABELS } from '../../finance/logic';
import type { PdfBlock, PdfSection } from './buildPdf';

const rp = (n: number) => formatIDR(priceToMinor(n));
const GENDER = { male: 'Laki-laki', female: 'Perempuan' };

/** Aturan sama dengan ekspor Excel: penjualan dan rata-rata hanya dari transaksi selesai. */
function stats(list: ExportTx[]) {
  const done = list.filter((r) => r.status === 'completed');
  const total = done.reduce((t, r) => t + Math.round(Number(r.total_amount) * 100), 0) / 100;
  return { done: done.length, voided: list.length - done.length, all: list.length, total };
}
const cells = (s: ReturnType<typeof stats>) => [
  String(s.done),
  String(s.voided),
  String(s.all),
  rp(s.total),
  rp(s.done ? Math.round((s.total / s.done) * 100) / 100 : 0),
];
const STAT_HEAD = ['Selesai', 'Void', 'Total', 'Penjualan', 'Rata-rata'];

export function buildSections(input: {
  sales: SalesReport;
  finance: FinanceReport | null;
  rows: ExportTx[];
  orgs: Array<{ id: string; name: string }>;
  genderVisible: boolean;
}): PdfSection[] {
  const { sales, finance: fin, rows, orgs } = input;
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const pair = (
    title: string,
    head: [string, string],
    body: string[][],
    note?: string,
  ): PdfBlock => ({
    title,
    head,
    body,
    right: [1],
    note,
  });

  const grand = stats(rows).total;
  const perOrg = orgs.map((o) => ({ o, s: stats(rows.filter((r) => r.organization_id === o.id)) }));
  const cashiers = new Map<string, ExportTx[]>();
  for (const r of rows) {
    const key = `${r.created_by}|${r.organization_id}`;
    cashiers.set(key, [...(cashiers.get(key) ?? []), r]);
  }

  const sections: PdfSection[] = [
    {
      tab: 'Ringkasan',
      title: 'Ringkasan',
      blocks: [
        pair(
          'Ringkasan penjualan',
          ['Ukuran', 'Nilai'],
          [
            ['Penjualan', rp(sales.summary.total)],
            ['Transaksi selesai', String(sales.summary.tx_count)],
            ['Produk terjual', String(sales.summary.items_sold)],
            ['Rata-rata per transaksi', rp(sales.summary.avg_per_tx)],
            ['Dibatalkan', `${sales.summary.voided_count} (${rp(sales.summary.voided_total)})`],
          ],
        ),
        {
          title: 'Per hari',
          head: ['Tanggal', 'Penjualan', 'Transaksi'],
          right: [1, 2],
          body: sales.daily.map((d) => [formatDateOnly(d.day), rp(d.total), String(d.count)]),
        },
        {
          title: 'Produk terlaris',
          head: ['Produk', 'Jumlah', 'Pendapatan'],
          right: [1, 2],
          body: sales.best_sellers.map((b) => [b.product_name, String(b.qty), rp(b.revenue)]),
        },
        {
          title: 'Per kategori',
          head: ['Kategori', 'Jumlah', 'Pendapatan'],
          right: [1, 2],
          body: sales.by_category.map((c) => [c.category, String(c.qty), rp(c.revenue)]),
        },
        {
          title: 'Transaksi dibatalkan',
          head: ['No.', 'Total', 'Alasan'],
          right: [1],
          body: sales.voided.map((v) => [v.receipt_no, rp(v.total_amount), v.void_reason]),
        },
      ],
    },
  ];

  if (fin)
    sections.push(
      {
        tab: 'Hasil Operasional',
        title: 'Hasil Operasional',
        blocks: [
          pair(
            'Hasil operasional',
            ['Ukuran', 'Nilai'],
            [
              ['Penjualan bersih', rp(fin.sales_net)],
              ['Pengeluaran bersih', rp(fin.expenses_net)],
              ['Hasil operasional', rp(fin.operating_result)],
              ['Selisih kas (terpisah)', rp(fin.cash_variance)],
            ],
            'Hasil operasional tidak memuat modal awal, dana tambahan, pemasukan lain, dan selisih kas.',
          ),
        ],
      },
      {
        tab: 'Pemasukan Non-Penjualan',
        title: 'Pemasukan Non-Penjualan',
        blocks: [
          pair(
            'Pemasukan non-penjualan (bukan pendapatan)',
            ['Jenis', 'Bersih'],
            fin.income_by_type.map((i) => [
              FUND_TYPE_LABELS[i.source_type as FundType] ?? i.source_type,
              rp(i.net),
            ]),
          ),
        ],
      },
      {
        tab: 'Pengeluaran',
        title: 'Pengeluaran',
        landscape: true,
        blocks: [
          pair(
            'Per kategori',
            ['Kategori', 'Bersih'],
            fin.expenses_by_category.map((e) => [e.category, rp(e.net)]),
          ),
          pair(
            'Per sumber dana',
            ['Sumber dana', 'Bersih'],
            fin.expenses_by_fund.map((e) => [e.fund, rp(e.net)]),
          ),
          {
            title: 'Daftar pengeluaran',
            head: ['Tanggal', 'Kategori', 'Keterangan', 'Nominal'],
            right: [3],
            body: fin.expenses.map((e) => [
              formatDateOnly(e.occurred_on),
              e.category ?? '—',
              `${e.description}${e.reversed ? ' (dibalik)' : ''}`,
              rp(e.amount),
            ]),
          },
        ],
      },
    );

  sections.push(
    {
      tab: 'Rekap Organisasi',
      title: 'Rekap Organisasi',
      landscape: true,
      blocks: [
        {
          title: 'Rekap organisasi',
          head: ['Organisasi', ...STAT_HEAD, 'Kontribusi'],
          right: [1, 2, 3, 4, 5, 6],
          body: rows.length
            ? perOrg.map(({ o, s }) => [
                o.name,
                ...cells(s),
                `${(grand ? (s.total / grand) * 100 : 0).toFixed(1).replace('.', ',')}%`,
              ])
            : [],
        },
      ],
    },
    {
      tab: 'Rekap Kasir',
      title: 'Rekap Kasir',
      landscape: true,
      blocks: [
        {
          title: 'Rekap kasir',
          head: ['Nama kasir', 'Organisasi', 'Gender', ...STAT_HEAD],
          right: [3, 4, 5, 6, 7],
          body: [...cashiers.values()]
            .map((list) => {
              const first = list[0]!;
              const gender = first.created_by_gender
                ? GENDER[first.created_by_gender]
                : input.genderVisible
                  ? 'Belum diisi'
                  : 'Tidak tersedia';
              return [
                first.created_by_name ?? '-',
                orgName.get(first.organization_id) ?? '-',
                gender,
                ...cells(stats(list)),
              ];
            })
            .sort((a, b) => `${a[0]}|${a[1]}`.localeCompare(`${b[0]}|${b[1]}`)),
        },
      ],
    },
  );

  if (fin)
    sections.push(
      {
        tab: 'Saldo Sumber Dana',
        title: 'Saldo Sumber Dana',
        blocks: [
          pair(
            'Saldo sumber dana saat ini',
            ['Sumber dana', 'Saldo'],
            fin.fund_balances.map((f) => [
              `${f.name}${f.shared ? ' (bersama)' : ''}`,
              rp(f.balance),
            ]),
          ),
        ],
      },
      {
        tab: 'Sesi Kas',
        title: 'Sesi Kas',
        landscape: true,
        blocks: [
          {
            title: 'Sesi kas',
            head: ['Dibuka', 'Saldo awal', 'Saldo sistem', 'Uang fisik', 'Selisih'],
            right: [1, 2, 3, 4],
            body: fin.sessions.map((s) => [
              formatDateOnly(s.opened_at.slice(0, 10)),
              rp(s.opening_balance),
              rp(s.system_balance),
              s.counted_cash != null ? rp(s.counted_cash) : '—',
              s.difference != null ? rp(s.difference) : '—',
            ]),
          },
        ],
      },
    );

  // Tidak ada bagian kosong: subbagian tanpa baris dan bagian tanpa isi dibuang.
  return sections
    .map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.body.length > 0) }))
    .filter((s) => s.blocks.length > 0);
}
