import { messageForAppError } from '../lib/errors';
import { getSupabase } from './supabase';

export type StockStatusValue = 'available' | 'low' | 'out';

export interface StockRow {
  product_id: string;
  organization_id: string;
  name: string;
  category_id: string | null;
  is_active: boolean;
  stock_qty: number;
  threshold: number | null;
  status: StockStatusValue;
  has_deficit: boolean;
}

export interface MovementRow {
  id: number;
  organization_id: string;
  product_id: string;
  product_name: string;
  movement_type: string;
  quantity_delta: number;
  balance_after: number;
  reason: string | null;
  transaction_id: string | null;
  created_by_name: string | null;
  created_at: string;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
export const MOVEMENT_PAGE_SIZE = 50;

export async function listStock(
  organizationId: string,
): Promise<{ ok: true; rows: StockRow[] } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('v_stock_status')
    .select(
      'product_id,organization_id,name,category_id,is_active,stock_qty,threshold,status,has_deficit',
    )
    .eq('organization_id', organizationId)
    .order('name')
    .limit(1000);
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true, rows: (data ?? []) as StockRow[] };
}

export async function adjustStock(
  productId: string,
  type: 'stock_in' | 'stock_out' | 'adjustment',
  quantity: number,
  reason: string,
): Promise<{ ok: true; balanceAfter: number } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.rpc('adjust_stock', {
    p_product_id: productId,
    p_movement_type: type,
    p_quantity: quantity,
    p_reason: reason,
  });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true, balanceAfter: (data as { balance_after: number }).balance_after };
}

export interface MovementFilter {
  organizationId: string;
  productId?: string;
  type?: string;
  fromIso?: string;
  toIso?: string;
  /** Kursor: id pergerakan terakhir yang sudah dimuat (menurun). */
  before?: number;
}

export async function loadMovements(
  f: MovementFilter,
): Promise<{ ok: true; rows: MovementRow[]; hasMore: boolean } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  let query = sb
    .from('v_stock_movements')
    .select(
      'id,organization_id,product_id,product_name,movement_type,quantity_delta,balance_after,reason,transaction_id,created_by_name,created_at',
    )
    .eq('organization_id', f.organizationId)
    .order('id', { ascending: false })
    .limit(MOVEMENT_PAGE_SIZE + 1);
  if (f.productId) query = query.eq('product_id', f.productId);
  if (f.type) query = query.eq('movement_type', f.type);
  if (f.fromIso) query = query.gte('created_at', f.fromIso);
  if (f.toIso) query = query.lt('created_at', f.toIso);
  if (f.before !== undefined) query = query.lt('id', f.before);
  const { data, error } = await query;
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  const all = (data ?? []) as MovementRow[];
  return {
    ok: true,
    rows: all.slice(0, MOVEMENT_PAGE_SIZE),
    hasMore: all.length > MOVEMENT_PAGE_SIZE,
  };
}
