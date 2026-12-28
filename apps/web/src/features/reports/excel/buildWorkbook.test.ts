// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { ExportTx } from '../../../services/reportExport';
import { buildWorkbook, DISCLAIMER } from './buildWorkbook';

const tx = (id: string, org: string, total: number, over: Partial<ExportTx> = {}): ExportTx => ({
  id,
  organization_id: org,
  receipt_no: `R-${id}`,
  status: 'completed',
  total_amount: total,
  created_by: 'u1',
  created_by_name: 'Ani',
  created_by_gender: 'female',
  created_at: '2026-12-01T18:30:00Z',
  voided_by_name: null,
  voided_at: null,
  void_reason: null,
  ...over,
});

const build = (rows: ExportTx[]) =>
  buildWorkbook({
    rows,
    orgs: [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ],
    selectedIds: ['a', 'b'],
    from: '2026-12-01',
    to: '2026-12-31',
    filters: 'Status: Semua',
    genderVisible: true,
    generatedAt: new Date('2026-12-28T00:00:00Z'),
    chart: () => null,
  });

const result = (ws: ExcelJS.Worksheet, ref: string) =>
  (ws.getCell(ref).value as { result: number }).result;

describe('buildWorkbook', () => {
  const rows = [
    tx('1', 'a', 10000),
    tx('2', 'a', 5000, { status: 'voided' }),
    tx('3', 'b', 30000),
    tx('4', 'c', 99000),
  ];

  it('empat sheet, KPI tanpa void dan tanpa organisasi yang tidak dipilih', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await build(rows).xlsx.writeBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Ringkasan',
      'Detail Transaksi',
      'Rekap Organisasi',
      'Rekap Kasir',
    ]);
    const s = wb.getWorksheet('Ringkasan')!;
    expect([6, 7, 8, 9, 10].map((r) => result(s, `B${r}`))).toEqual([3, 2, 1, 40000, 20000]);
    const org = wb.getWorksheet('Rekap Organisasi')!;
    expect(result(org, 'E5') + result(org, 'E6')).toBe(40000);
    expect(result(org, 'G6')).toBe(0.75);
    // Kasir yang sama di dua organisasi dipisah.
    expect(wb.getWorksheet('Rekap Kasir')!.getCell('B6').value).toBe('B');
    expect(wb.getWorksheet('Rekap Kasir')!.getCell('A8').value).toBe(DISCLAIMER);
    // 18:30 UTC = 01:30 WIB hari berikutnya.
    expect((wb.getWorksheet('Detail Transaksi')!.getCell('D5').value as Date).toISOString()).toBe(
      '2026-12-02T01:30:00.000Z',
    );
  });

  it('data kosong tetap menghasilkan workbook dengan nilai nol', () => {
    expect(result(build([]).getWorksheet('Ringkasan')!, 'B10') ?? 0).toBe(0);
  });
});
