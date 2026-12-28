import type { Gender } from '@wahidiyah/shared';
import { extractAppCode, messageForAppError, messageForDbError } from '../lib/errors';
import { getSupabase } from './supabase';

export interface SaleProduct {
  id: string;
  organization_id?: string;
  name: string;
  price: number | string;
  category_id: string | null;
  image_path: string | null;
  stock_qty: number;
  updated_at?: string;
}

export interface SaleResult {
  transaction_id: string;
  receipt_no: string;
  status: string;
  total_amount: number | string;
  amount_received: number | string;
  change_amount: number | string;
  has_oversell: boolean;
  created_at: string;
  client_created_at?: string | null;
  synced_at?: string | null;
  created_by_name: string | null;
  replayed: boolean;
  items: Array<{
    product_id: string;
    product_name: string;
    unit_price: number | string;
    quantity: number;
    subtotal: number | string;
  }>;
  /** Paket yang terjual; tidak ada pada payload lama. */
  bundles?: SaleBundle[];
}

export interface SaleBundle {
  bundle_id: string;
  bundle_name: string;
  unit_price: number | string;
  quantity: number;
  subtotal: number | string;
  components: Array<{
    product_id: string;
    product_name: string;
    quantity_per_bundle: number;
    total_quantity: number;
  }>;
}

export type SaleItemInput =
  | { product_id: string; quantity: number; expected_unit_price?: string }
  | {
      bundle_id: string;
      quantity: number;
      expected_unit_price?: string;
      /** Komposisi saat kasir membuat penjualan; server menolak bila sudah berubah. */
      expected_components: Array<{ product_id: string; quantity: number }>;
    };

export interface TransactionRow {
  id: string;
  organization_id: string;
  receipt_no: string;
  status: 'completed' | 'voided';
  total_amount: number | string;
  amount_received: number | string;
  change_amount: number | string;
  has_oversell: boolean;
  oversell_reason: string | null;
  created_by_name: string | null;
  created_at: string;
  voided_by_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
  item_count: number;
}

export interface TransactionItemRow {
  product_id: string;
  product_name: string;
  unit_price: number | string;
  quantity: number;
  subtotal: number | string;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
export const TX_PAGE_SIZE = 50;
type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };

export async function listSaleProducts(
  organizationId: string,
): Promise<Loaded<{ products: SaleProduct[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('products')
    .select('id,organization_id,name,price,category_id,image_path,stock_qty,updated_at')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .order('name')
    .limit(1000);
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, products: (data ?? []) as SaleProduct[] };
}

/**
 * Mode Gabungan: produk aktif dari beberapa organisasi sekaligus. Hanya organisasi yang diminta
 * (tempat pengguna berizin pos.sell) dan baris yang lolos RLS yang pernah dikembalikan.
 */
export async function listAllSaleProducts(
  organizationIds: string[],
): Promise<Loaded<{ products: SaleProduct[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  if (organizationIds.length === 0) return { ok: true, products: [] };
  const { data, error } = await sb
    .from('products')
    .select('id,organization_id,name,price,category_id,image_path,stock_qty,updated_at')
    .in('organization_id', organizationIds)
    .eq('is_active', true)
    .order('name')
    .limit(2000);
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, products: (data ?? []) as SaleProduct[] };
}

export type CreateSaleResult =
  | { ok: true; sale: SaleResult }
  // definitive=false: hasil tidak diketahui (jaringan); pakai kunci idempotency yang sama saat mencoba lagi.
  | {
      ok: false;
      message: string;
      definitive: boolean;
      errorCode?: string;
      errorDetail?: string | null;
    };

export async function createSale(input: {
  organizationId: string;
  idempotencyKey: string;
  items: SaleItemInput[];
  amountReceived: string;
  oversellReason: string | null;
  /** Sesi penjualan saat penjualan DIBUAT; server menolak bila sudah ditutup. */
  salesSessionId?: string | null;
  clientCreatedAt?: string;
  deviceId?: string;
  validateExpectedPrices?: boolean;
}): Promise<CreateSaleResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED, definitive: true };
  const params: Record<string, unknown> = {
    p_organization_id: input.organizationId,
    p_idempotency_key: input.idempotencyKey,
    p_items: input.items,
    p_amount_received: input.amountReceived,
    p_oversell_reason: input.oversellReason,
  };
  if (input.salesSessionId) params.p_sales_session_id = input.salesSessionId;
  if (input.clientCreatedAt) params.p_client_created_at = input.clientCreatedAt;
  if (input.deviceId) params.p_device_id = input.deviceId;
  if (input.validateExpectedPrices) params.p_validate_prices = true;

  const { data, error } = await sb.rpc('create_sale', params);
  if (error) {
    const appCode = extractAppCode(error.message);
    const definitive = appCode !== undefined || /^(P|PT)\d/.test(error.code ?? '');
    return {
      ok: false,
      definitive,
      errorCode: appCode,
      errorDetail: error.details ?? null,
      message: definitive
        ? messageForAppError({ message: error.message })
        : 'Koneksi terputus. Transaksi belum pasti tersimpan; akan dicoba ulang secara otomatis dengan aman.',
    };
  }
  return { ok: true, sale: data as SaleResult };
}

export async function voidSale(
  transactionId: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('void_sale', {
    p_transaction_id: transactionId,
    p_reason: reason,
  });
  return error
    ? { ok: false, message: messageForAppError({ message: error.message }) }
    : { ok: true };
}

export interface TransactionFilter {
  /** Satu organisasi, atau beberapa untuk mode Gabungan. RLS tetap membatasi baris di server. */
  organizationId: string | string[];
  /** Urutan tanggal transaksi; default terbaru lebih dulu. */
  ascending?: boolean;
  /** Gender pembuat transaksi; 'unset' = belum diisi. Hanya bermakna bagi Super Admin (RLS profiles). */
  gender?: Gender | 'unset';
  status?: string;
  oversellOnly?: boolean;
  receiptQuery?: string;
  fromIso?: string;
  toIso?: string;
  page: number;
}

const TX_COLUMNS =
  'id,organization_id,receipt_no,status,total_amount,amount_received,change_amount,has_oversell,oversell_reason,created_by_name,created_at,voided_by_name,voided_at,void_reason,item_count';

export async function listTransactions(
  f: TransactionFilter,
): Promise<Loaded<{ rows: TransactionRow[]; hasMore: boolean }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  let query = sb
    .from('v_transactions')
    .select(TX_COLUMNS)
    .order('created_at', { ascending: f.ascending ?? false })
    .range(f.page * TX_PAGE_SIZE, f.page * TX_PAGE_SIZE + TX_PAGE_SIZE);
  if (Array.isArray(f.organizationId)) {
    // Pemecah seri agar pagination lintas organisasi stabil.
    query = query.in('organization_id', f.organizationId).order('id');
  } else {
    query = query.eq('organization_id', f.organizationId);
  }
  if (f.status) query = query.eq('status', f.status);
  if (f.gender === 'unset') query = query.is('created_by_gender', null);
  else if (f.gender) query = query.eq('created_by_gender', f.gender);
  if (f.oversellOnly) query = query.eq('has_oversell', true);
  if (f.receiptQuery)
    query = query.ilike('receipt_no', `%${f.receiptQuery.replace(/[%_,()]/g, '')}%`);
  if (f.fromIso) query = query.gte('created_at', f.fromIso);
  if (f.toIso) query = query.lt('created_at', f.toIso);
  const { data, error } = await query;
  if (error) return { ok: false, message: messageForDbError(error) };
  const all = (data ?? []) as TransactionRow[];
  return { ok: true, rows: all.slice(0, TX_PAGE_SIZE), hasMore: all.length > TX_PAGE_SIZE };
}

export async function getTransaction(id: string): Promise<
  Loaded<{
    transaction: TransactionRow | null;
    items: TransactionItemRow[];
    bundles?: SaleBundle[];
  }>
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('v_transactions')
    .select(TX_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) return { ok: false, message: messageForDbError(error) };
  if (!data) return { ok: true, transaction: null, items: [] };
  const { data: items, error: itemsError } = await sb
    .from('transaction_items')
    .select('product_id,product_name,unit_price,quantity,subtotal')
    .eq('transaction_id', id)
    .order('product_name');
  if (itemsError) return { ok: false, message: messageForDbError(itemsError) };
  const { data: bundles, error: bundlesError } = await sb
    .from('transaction_bundle_items')
    .select(
      'bundle_id,bundle_name,unit_price,quantity,subtotal,components:transaction_bundle_components(product_id,product_name,quantity_per_bundle,total_quantity)',
    )
    .eq('transaction_id', id)
    .order('bundle_name');
  if (bundlesError) return { ok: false, message: messageForDbError(bundlesError) };
  return {
    ok: true,
    transaction: data as TransactionRow,
    items: (items ?? []) as TransactionItemRow[],
    bundles: (bundles ?? []) as unknown as SaleBundle[],
  };
}
