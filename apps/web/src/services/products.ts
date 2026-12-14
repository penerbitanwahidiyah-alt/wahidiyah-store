import { messageForDbError } from '../lib/errors';
import { imageExtension, validateImageFile } from '../lib/image';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export interface CategoryRow {
  id: string;
  organization_id: string;
  name: string;
  is_active: boolean;
  updated_at?: string;
}

export interface ProductRow {
  id: string;
  organization_id: string;
  category_id: string | null;
  name: string;
  price: number | string;
  image_path: string | null;
  is_active: boolean;
  stock_qty: number;
  low_stock_threshold: number | null;
}

const PRODUCT_COLUMNS =
  'id,organization_id,category_id,name,price,image_path,is_active,stock_qty,low_stock_threshold';
const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
const CATALOG_LIMIT = 1000;

type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };

export async function listProducts(
  organizationId: string,
): Promise<Loaded<{ products: ProductRow[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('products')
    .select(PRODUCT_COLUMNS)
    .eq('organization_id', organizationId)
    .order('name')
    .limit(CATALOG_LIMIT);
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, products: (data ?? []) as ProductRow[] };
}

export async function getProduct(id: string): Promise<Loaded<{ product: ProductRow | null }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('products')
    .select(PRODUCT_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, product: (data as ProductRow | null) ?? null };
}

export interface ProductInput {
  category_id: string | null;
  name: string;
  /** String desimal, mis. "7500.00" (dari toDecimalString). */
  price: string;
  image_path: string | null;
  is_active: boolean;
}

export async function createProduct(
  organizationId: string,
  input: ProductInput,
): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.from('products').insert({ organization_id: organizationId, ...input });
  return error ? { ok: false, message: messageForDbError(error) } : { ok: true };
}

export async function updateProduct(id: string, input: ProductInput): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.from('products').update(input).eq('id', id).select('id');
  if (error) return { ok: false, message: messageForDbError(error) };
  // RLS menyaring baris (bukan error) bila pengguna tidak berhak.
  if (!data || data.length === 0)
    return { ok: false, message: messageForDbError({ code: '42501' }) };
  return { ok: true };
}

export async function listCategories(
  organizationId: string,
): Promise<Loaded<{ categories: CategoryRow[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('categories')
    .select('id,organization_id,name,is_active')
    .eq('organization_id', organizationId)
    .order('name');
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, categories: (data ?? []) as CategoryRow[] };
}

export async function createCategory(organizationId: string, name: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.from('categories').insert({ organization_id: organizationId, name });
  return error ? { ok: false, message: messageForDbError(error) } : { ok: true };
}

export async function updateCategory(
  id: string,
  patch: { name?: string; is_active?: boolean },
): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.from('categories').update(patch).eq('id', id).select('id');
  if (error) return { ok: false, message: messageForDbError(error) };
  if (!data || data.length === 0)
    return { ok: false, message: messageForDbError({ code: '42501' }) };
  return { ok: true };
}

/** Unggah ke bucket privat product-images di folder organisasi; mengembalikan path objek. */
export async function uploadProductImage(
  organizationId: string,
  file: File,
): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const invalid = validateImageFile(file);
  if (invalid) return { ok: false, message: invalid };
  const ext = imageExtension(file.type)!;
  const path = `${organizationId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage
    .from('product-images')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) return { ok: false, message: 'Gagal mengunggah gambar. Coba lagi.' };
  return { ok: true, path };
}

/** URL bertanda tangan (1 jam) untuk menampilkan gambar produk dari bucket privat. */
export async function signedImageUrls(paths: string[]): Promise<Record<string, string>> {
  const sb = getSupabase();
  const unique = [...new Set(paths)];
  if (!sb || unique.length === 0) return {};
  const { data } = await sb.storage.from('product-images').createSignedUrls(unique, 3600);
  const result: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) result[item.path] = item.signedUrl;
  }
  return result;
}
