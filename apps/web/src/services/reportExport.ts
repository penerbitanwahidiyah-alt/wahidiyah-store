import type { Gender } from '@wahidiyah/shared';
import { messageForAppError } from '../lib/errors';
import { getSupabase } from './supabase';

export interface ExportTx {
  id: string;
  organization_id: string;
  receipt_no: string;
  status: 'completed' | 'voided';
  total_amount: number | string;
  created_by: string;
  created_by_name: string | null;
  created_by_gender: Gender | null;
  created_at: string;
  voided_by_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

export interface ExportQuery {
  orgIds: string[];
  fromIso: string;
  toIso: string;
  status?: string;
  gender?: Gender | 'unset';
  receiptQuery?: string;
}

const COLUMNS =
  'id,organization_id,receipt_no,status,total_amount,created_by,created_by_name,created_by_gender,created_at,voided_by_name,voided_at,void_reason';

/** Semua baris yang cocok, bukan satu halaman. RLS tetap membatasi baris di server. */
export async function listAllTransactions(
  q: ExportQuery,
): Promise<{ ok: true; rows: ExportTx[] } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const rows = new Map<string, ExportTx>();
  // Offset maju sebanyak baris yang diterima: aman walau batas baris server di bawah 1000.
  for (let offset = 0; ;) {
    let query = sb
      .from('v_transactions')
      .select(COLUMNS)
      .in('organization_id', q.orgIds)
      .gte('created_at', q.fromIso)
      .lt('created_at', q.toIso)
      .order('created_at', { ascending: true })
      .order('id')
      .range(offset, offset + 999);
    if (q.status) query = query.eq('status', q.status);
    if (q.gender === 'unset') query = query.is('created_by_gender', null);
    else if (q.gender) query = query.eq('created_by_gender', q.gender);
    const receipt = q.receiptQuery?.replace(/[%_,()]/g, '').trim();
    if (receipt) query = query.ilike('receipt_no', `%${receipt}%`);
    const { data, error } = await query;
    if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
    if (!data?.length) break;
    for (const row of data as unknown as ExportTx[]) rows.set(row.id, row);
    offset += data.length;
  }
  return { ok: true, rows: [...rows.values()] };
}
