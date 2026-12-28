import type { Gender } from '@wahidiyah/shared';
import { wibRangeToIso } from '../features/inventory/logic';
import { messageForAppError } from '../lib/errors';
import { listAllTransactions, type ExportTx } from './reportExport';
import { reportSales, type SalesReport } from './reports';
import { getSupabase } from './supabase';

/** Satu-satunya bentuk filter laporan: dipakai layar, CSV, PDF, dan Excel. */
export interface ReportFilters {
  orgId: string | null;
  /** Organisasi yang dicakup; `allOrgs` false bila sebagian tidak dicentang. */
  orgIds: string[];
  allOrgs: boolean;
  from: string;
  to: string;
  status: '' | 'completed' | 'voided';
  gender: Gender | 'unset' | '';
  receipt: string;
}

export const isCustom = (f: ReportFilters) =>
  Boolean(f.status || f.gender || f.receipt.trim() || !f.allOrgs);

export function transactionQuery(f: ReportFilters, orgIds = f.orgIds) {
  const range = wibRangeToIso(f.from, f.to);
  return {
    orgIds,
    fromIso: range.fromIso!,
    toIso: range.toIso!,
    status: f.status || undefined,
    gender: f.gender || undefined,
    receiptQuery: f.receipt,
  };
}

export function filterLabel(f: ReportFilters) {
  const status = { '': 'Semua', completed: 'Selesai', voided: 'Void' }[f.status];
  const gender = { '': 'Semua', male: 'Laki-laki', female: 'Perempuan', unset: 'Belum diisi' };
  return `Status: ${status}; Gender kasir: ${gender[f.gender]}; Nomor struk: ${f.receipt.trim() || 'Semua'}`;
}

interface Line {
  transaction_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  subtotal: number | string;
}

const cents = (v: number | string) => Math.round(Number(v) * 100);

/** Rumus sama dengan RPC report_sales (migrasi m13), atas transaksi yang lolos filter. */
export function summarize(
  rows: ExportTx[],
  lines: Line[],
  categoryOf: Map<string, string>,
): SalesReport {
  const done = rows.filter((r) => r.status === 'completed');
  const voided = rows.filter((r) => r.status === 'voided');
  const total = (list: ExportTx[]) => list.reduce((t, r) => t + cents(r.total_amount), 0);
  const ids = new Set(done.map((r) => r.id));
  const sold = lines.filter((l) => ids.has(l.transaction_id));

  const days = new Map<string, ExportTx[]>();
  for (const r of done) {
    const day = new Date(Date.parse(r.created_at) + 7 * 3_600_000).toISOString().slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), r]);
  }
  const group = (key: (l: Line) => string) => {
    const map = new Map<string, { line: Line; qty: number; revenue: number }>();
    for (const line of sold) {
      const g = map.get(key(line)) ?? { line, qty: 0, revenue: 0 };
      g.qty += line.quantity;
      g.revenue += cents(line.subtotal);
      map.set(key(line), g);
    }
    return [...map.entries()];
  };

  return {
    summary: {
      total: total(done) / 100,
      tx_count: done.length,
      items_sold: sold.reduce((t, l) => t + l.quantity, 0),
      avg_per_tx: done.length ? Math.round(total(done) / done.length) / 100 : 0,
      voided_count: voided.length,
      voided_total: total(voided) / 100,
    },
    daily: [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, list]) => ({ day, total: total(list) / 100, count: list.length })),
    best_sellers: group((l) => `${l.product_name}|${l.product_id === null}`)
      .map(([, g]) => ({ product_name: g.line.product_name, qty: g.qty, revenue: g.revenue / 100 }))
      .sort((a, b) => b.qty - a.qty || a.product_name.localeCompare(b.product_name))
      .slice(0, 20),
    by_category: group((l) =>
      l.product_id === null ? 'Paket Bundling' : (categoryOf.get(l.product_id) ?? 'Tanpa kategori'),
    )
      .map(([category, g]) => ({ category, qty: g.qty, revenue: g.revenue / 100 }))
      .sort((a, b) => b.revenue - a.revenue),
    voided: voided
      .sort((a, b) => (b.voided_at ?? '').localeCompare(a.voided_at ?? ''))
      .slice(0, 200)
      .map((r) => ({
        receipt_no: r.receipt_no,
        total_amount: Number(r.total_amount),
        void_reason: r.void_reason ?? '',
        voided_at: r.voided_at ?? '',
      })),
  };
}

type Result = { ok: true; report: SalesReport } | { ok: false; message: string };
const chunks = <T>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / 100) }, (_, i) =>
    list.slice(i * 100, i * 100 + 100),
  );

export async function loadSales(f: ReportFilters): Promise<Result> {
  const { fromIso, toIso } = transactionQuery(f);
  if (!isCustom(f)) {
    const r = await reportSales(f.orgId, fromIso, toIso);
    return r.ok ? { ok: true, report: r.report as SalesReport } : r;
  }
  // Batas periode sama dengan report_sales.
  const span = Date.parse(toIso) - Date.parse(fromIso);
  if (!(span > 0 && span <= 366 * 86_400_000))
    return { ok: false, message: 'Rentang tanggal tidak valid (maksimal 366 hari).' };
  const tx = await listAllTransactions(transactionQuery(f));
  if (!tx.ok) return tx;
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const fail = (message: string) => ({
    ok: false as const,
    message: messageForAppError({ message }),
  });

  const lines: Line[] = [];
  for (const ids of chunks(tx.rows.filter((r) => r.status === 'completed').map((r) => r.id))) {
    for (let offset = 0; ;) {
      const { data, error } = await sb
        .from('v_sale_lines')
        .select('transaction_id,product_id,product_name,quantity,subtotal')
        .in('transaction_id', ids)
        .order('transaction_id')
        .order('product_name')
        .order('subtotal')
        .range(offset, offset + 999);
      if (error) return fail(error.message);
      if (!data?.length) break;
      lines.push(...(data as Line[]));
      offset += data.length;
    }
  }
  const categoryOf = new Map<string, string>();
  for (const ids of chunks([...new Set(lines.flatMap((l) => l.product_id ?? []))])) {
    const { data, error } = await sb.from('products').select('id,categories(name)').in('id', ids);
    if (error) return fail(error.message);
    for (const p of data as unknown as Array<{ id: string; categories: { name: string } | null }>)
      if (p.categories) categoryOf.set(p.id, p.categories.name);
  }
  return { ok: true, report: summarize(tx.rows, lines, categoryOf) };
}
