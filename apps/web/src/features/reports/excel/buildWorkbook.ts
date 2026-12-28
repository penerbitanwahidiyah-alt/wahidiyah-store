import ExcelJS from 'exceljs';
import type { ExportTx } from '../../../services/reportExport';
import { barChartPng, type Bar } from './charts';

export const DISCLAIMER =
  'Laporan ini dibuat secara otomatis berdasarkan data yang tercatat dalam sistem WEB KASIR. Hasil laporan merupakan informasi pendukung dan dapat mengandung kekeliruan akibat ketidaklengkapan data, kesalahan pencatatan, atau proses pengolahan data. Mohon lakukan pemeriksaan dan pencocokan dengan data transaksi asli sebelum menggunakan laporan sebagai dasar keputusan atau dokumen resmi.';

export interface ReportOrg {
  id: string;
  name: string;
}
export interface ReportInput {
  /** Transaksi semua organisasi yang boleh diakses, sudah tersaring selain organisasi. */
  rows: ExportTx[];
  orgs: ReportOrg[];
  selectedIds: string[];
  from: string;
  to: string;
  filters: string;
  genderVisible: boolean;
  generatedAt: Date;
  logo?: ArrayBuffer;
  chart?: typeof barChartPng;
}

const NAVY = 'FF17365D';
const RP = '"Rp"#,##0;-"Rp"#,##0;"Rp"0';
const DETAIL = "'Detail Transaksi'";
const GENDER = { male: 'Laki-laki', female: 'Perempuan' };
const fill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});
/** Jam dinding WIB disimpan sebagai tanggal Excel. */
const wib = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000);
const sum = (rows: ExportTx[]) =>
  rows.reduce(
    (t, r) => t + (r.status === 'completed' ? Math.round(Number(r.total_amount) * 100) : 0),
    0,
  ) / 100;
const done = (rows: ExportTx[]) => rows.filter((r) => r.status === 'completed').length;

function sheet(
  wb: ExcelJS.Workbook,
  name: string,
  widths: number[],
  input: ReportInput,
  landscape = true,
) {
  const ws = wb.addWorksheet(name, {
    pageSetup: {
      paperSize: 9,
      orientation: landscape ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 },
    },
    headerFooter: { oddFooter: '&LWEB KASIR&RHalaman &P dari &N' },
  });
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getCell('A1').value = `WEB KASIR — ${name}`;
  ws.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: NAVY } };
  ws.getCell('A2').value = `Periode ${input.from} s.d. ${input.to} (WIB)`;
  ws.getCell('A2').font = { name: 'Arial', size: 9 };
  return ws;
}

function put(
  ws: ExcelJS.Worksheet,
  row: number,
  values: ExcelJS.CellValue[],
  formats: string[] = [],
) {
  values.forEach((value, i) => {
    const cell = ws.getCell(row, i + 1);
    cell.value = value;
    cell.font = { name: 'Arial', size: 10 };
    cell.border = { bottom: { style: 'hair', color: { argb: 'FFBFBFBF' } } };
    cell.alignment = { vertical: 'top', wrapText: true };
    if (formats[i]) cell.numFmt = formats[i];
  });
}

function header(ws: ExcelJS.Worksheet, row: number, titles: string[]) {
  put(ws, row, titles);
  titles.forEach((_, i) => {
    const cell = ws.getCell(row, i + 1);
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(NAVY);
  });
}

function disclaimer(ws: ExcelJS.Worksheet, row: number, columns: number) {
  ws.mergeCells(row, 1, row, columns);
  const cell = ws.getCell(row, 1);
  cell.value = DISCLAIMER;
  cell.font = { name: 'Arial', size: 8, italic: true, color: { argb: 'FF808080' } };
  cell.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(row).height = 64;
}

export function buildWorkbook(input: ReportInput): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WEB KASIR';
  wb.created = input.generatedAt;
  wb.calcProperties.fullCalcOnLoad = true;
  const chart = input.chart ?? barChartPng;
  const orgName = new Map(input.orgs.map((o) => [o.id, o.name]));
  const rows = input.rows.filter((r) => input.selectedIds.includes(r.organization_id));
  const selected = input.orgs.filter((o) => input.selectedIds.includes(o.id));
  const gender = (r: ExportTx) =>
    r.created_by_gender
      ? GENDER[r.created_by_gender]
      : input.genderVisible
        ? 'Belum diisi'
        : 'Tidak tersedia';

  const summary = sheet(wb, 'Ringkasan', [30, 14, 14, 14, 18, 18], input, false);
  const detail = sheet(
    wb,
    'Detail Transaksi',
    [6, 20, 22, 12, 8, 22, 13, 10, 16, 18, 16, 28, 8],
    input,
  );
  const orgSheet = sheet(wb, 'Rekap Organisasi', [30, 12, 12, 12, 20, 18, 14], input);
  const cashier = sheet(wb, 'Rekap Kasir', [26, 28, 14, 12, 12, 12, 20, 18], input);

  // Detail: satu baris per transaksi; kolom M (tersembunyi) = kunci kasir+organisasi.
  const keys = new Map<string, ExportTx[]>();
  for (const r of rows) {
    const key = `${r.created_by}|${r.organization_id}`;
    keys.set(key, [...(keys.get(key) ?? []), r]);
  }
  const keyId = new Map([...keys.keys()].map((k, i) => [k, `K${i + 1}`]));
  header(detail, 4, [
    'Nomor',
    'Nomor struk',
    'Organisasi',
    'Tanggal',
    'Waktu',
    'Nama kasir',
    'Gender kasir',
    'Status',
    'Total transaksi',
    'Waktu void',
    'Divoid oleh',
    'Alasan void',
    'Kunci',
  ]);
  rows.forEach((r, i) => {
    const at = wib(r.created_at);
    put(
      detail,
      5 + i,
      [
        i + 1,
        r.receipt_no,
        orgName.get(r.organization_id) ?? '-',
        at,
        at,
        r.created_by_name ?? '-',
        gender(r),
        r.status === 'voided' ? 'Void' : 'Selesai',
        Number(r.total_amount),
        r.voided_at ? wib(r.voided_at) : null,
        r.voided_by_name,
        r.void_reason,
        keyId.get(`${r.created_by}|${r.organization_id}`)!,
      ],
      ['0', '@', '', 'dd/mm/yyyy', 'hh:mm', '', '', '', RP, 'dd/mm/yyyy hh:mm'],
    );
    if (r.status === 'voided')
      for (let c = 1; c <= 12; c++) {
        const cell = detail.getCell(5 + i, c);
        cell.fill = fill('FFFDE2E1');
        cell.font = { name: 'Arial', size: 10, color: { argb: 'FF9C0006' } };
      }
  });
  const last = Math.max(5, 4 + rows.length);
  detail.getColumn(13).hidden = true;
  detail.autoFilter = `A4:L${last}`;
  const range = (col: string) => `${DETAIL}!$${col}$5:$${col}$${last}`;
  const f = (formula: string, result: number) => ({ formula, result });

  /** Enam angka rekap untuk satu kriteria di baris `row`, mulai kolom `col`. */
  const stats = (criteria: string, list: ExportTx[], col: number, row: number) => {
    const L = (n: number) => String.fromCharCode(64 + col + n) + row;
    const n = done(list);
    return [
      f(`COUNTIFS(${criteria},${range('H')},"Selesai")`, n),
      f(`COUNTIFS(${criteria},${range('H')},"Void")`, list.length - n),
      f(`${L(0)}+${L(1)}`, list.length),
      f(`SUMIFS(${range('I')},${criteria},${range('H')},"Selesai")`, sum(list)),
      f(`IF(${L(0)}=0,0,${L(3)}/${L(0)})`, n ? sum(list) / n : 0),
    ];
  };
  const counts = ['0', '0', '0', RP, RP];

  const orgTitles = [
    'Organisasi',
    'Selesai',
    'Void',
    'Total transaksi',
    'Penjualan selesai',
    'Rata-rata',
    'Kontribusi',
  ];
  const orgTable = (ws: ExcelJS.Worksheet, start: number) => {
    header(ws, start, orgTitles);
    const end = start + selected.length;
    selected.forEach((o, i) => {
      const row = start + 1 + i;
      const list = rows.filter((r) => r.organization_id === o.id);
      put(
        ws,
        row,
        [
          o.name,
          ...stats(`${range('C')},$A${row}`, list, 2, row),
          f(
            `IF(SUM($E$${start + 1}:$E$${end})=0,0,E${row}/SUM($E$${start + 1}:$E$${end}))`,
            sum(rows) ? sum(list) / sum(rows) : 0,
          ),
        ],
        ['', ...counts, '0.0%'],
      );
    });
    return end;
  };
  disclaimer(orgSheet, orgTable(orgSheet, 4) + 2, 7);

  header(cashier, 4, [
    'Nama kasir',
    'Organisasi',
    'Gender',
    'Selesai',
    'Void',
    'Total transaksi',
    'Penjualan selesai',
    'Rata-rata',
  ]);
  const groups = [...keys.entries()].sort(([, a], [, b]) =>
    `${a[0]!.created_by_name}|${orgName.get(a[0]!.organization_id)}`.localeCompare(
      `${b[0]!.created_by_name}|${orgName.get(b[0]!.organization_id)}`,
    ),
  );
  groups.forEach(([key, list], i) => {
    const row = 5 + i;
    const first = list[0]!;
    put(
      cashier,
      row,
      [
        first.created_by_name ?? '-',
        orgName.get(first.organization_id) ?? '-',
        gender(first),
        ...stats(`${range('M')},"${keyId.get(key)}"`, list, 4, row),
      ],
      ['', '', '', ...counts],
    );
  });
  disclaimer(cashier, 6 + groups.length, 8);

  // Ringkasan
  const completed = done(rows);
  const all = `${range('H')}`;
  const kpis: Array<[string, ExcelJS.CellValue, string]> = [
    ['Total transaksi', f(`COUNTA(${range('H')})`, rows.length), '0'],
    ['Transaksi selesai', f(`COUNTIF(${all},"Selesai")`, completed), '0'],
    ['Transaksi void', f(`COUNTIF(${all},"Void")`, rows.length - completed), '0'],
    ['Total penjualan selesai', f(`SUMIF(${all},"Selesai",${range('I')})`, sum(rows)), RP],
    [
      'Rata-rata transaksi selesai',
      f('IF(B7=0,0,B9/B7)', completed ? sum(rows) / completed : 0),
      RP,
    ],
  ];
  const meta = [
    `Dibuat: ${wib(input.generatedAt.toISOString()).toISOString().slice(0, 16).replace('T', ' ')} WIB`,
    `Organisasi: ${selected.map((o) => o.name).join(', ')}`,
    `Filter: ${input.filters}`,
  ];
  meta.forEach((text, i) => {
    summary.mergeCells(3 + i, 1, 3 + i, 6);
    put(summary, 3 + i, [text]);
  });
  kpis.forEach(([label, value, format], i) => put(summary, 6 + i, [label, value], ['', format]));
  let row = orgTable(summary, 12) + 2;
  // Tabel 7 kolom pada lembar potret: kolom ke-7 diberi lebar sendiri.
  summary.getColumn(7).width = 12;
  if (input.logo) {
    const id = wb.addImage({ buffer: input.logo, extension: 'png' });
    summary.addImage(id, { tl: { col: 6, row: 0 }, ext: { width: 40, height: 40 } });
  }

  const daily = new Map<string, ExportTx[]>();
  for (const r of rows) {
    const day = wib(r.created_at).toISOString().slice(0, 10);
    daily.set(day, [...(daily.get(day) ?? []), r]);
  }
  const perOrg = (orgs: ReportOrg[]): Bar[] =>
    orgs.map((o) => ({
      label: o.name,
      value: sum(input.rows.filter((r) => r.organization_id === o.id)),
    }));
  // Periode panjang diringkas per bulan supaya grafik tetap terbaca.
  let trend: Bar[] = [...daily].map(([label, list]) => ({ label, value: sum(list) }));
  let trendTitle = 'Tren penjualan harian';
  if (trend.length > 62) {
    const months = new Map<string, number>();
    for (const b of trend)
      months.set(b.label.slice(0, 7), (months.get(b.label.slice(0, 7)) ?? 0) + b.value);
    trend = [...months].map(([label, value]) => ({ label, value }));
    trendTitle = 'Tren penjualan bulanan (periode lebih dari 62 hari)';
  }
  for (const [title, bars] of [
    [trendTitle, trend],
    ['Organisasi yang dipilih', perOrg(selected)],
    ['Seluruh organisasi yang dapat diakses', perOrg(input.orgs)],
  ] as Array<[string, Bar[]]>) {
    const png = chart(title, bars);
    if (!png) continue;
    const id = wb.addImage({ base64: png.base64, extension: 'png' });
    summary.addImage(id, {
      tl: { col: 0, row: row - 1 },
      ext: { width: png.width, height: png.height },
    });
    row += Math.ceil(png.height / 20) + 1;
  }
  disclaimer(summary, row, 7);

  for (const [ws, head, columns, end] of [
    [summary, 0, 'G', row],
    [detail, 4, 'L', last],
    [orgSheet, 4, 'G', 6 + selected.length],
    [cashier, 4, 'H', 6 + groups.length],
  ] as Array<[ExcelJS.Worksheet, number, string, number]>) {
    ws.pageSetup.printArea = `A1:${columns}${end}`;
    if (head) {
      ws.pageSetup.printTitlesRow = `${head}:${head}`;
      ws.views = [{ state: 'frozen', ySplit: head }];
    }
  }
  return wb;
}
