import { extractAppCode, messageForAppError, messageForDbError } from '../lib/errors';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export interface BundleComponentRow {
  product_id: string;
  product_name: string;
  quantity: number;
}

export interface BundleRow {
  id: string;
  organization_id: string;
  name: string;
  sku: string | null;
  price: number | string;
  is_active: boolean;
  updated_at?: string;
  components: BundleComponentRow[];
}

export interface BundleInput {
  organizationId: string;
  /** null = paket baru. */
  bundleId: string | null;
  name: string;
  sku: string | null;
  /** String desimal, mis. "20000.00". */
  price: string;
  isActive: boolean;
  components: Array<{ product_id: string; quantity: number }>;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
const BUNDLE_COLUMNS =
  'id,organization_id,name,sku,price,is_active,updated_at,bundle_components(product_id,quantity,products(name))';

type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };

type RawBundle = Omit<BundleRow, 'components'> & {
  bundle_components: Array<{
    product_id: string;
    quantity: number;
    products: { name: string } | null;
  }> | null;
};

export async function listBundles(
  organizationIds: string[],
): Promise<Loaded<{ bundles: BundleRow[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  if (organizationIds.length === 0) return { ok: true, bundles: [] };
  const { data, error } = await sb
    .from('bundles')
    .select(BUNDLE_COLUMNS)
    .in('organization_id', organizationIds)
    .order('name')
    .limit(1000);
  if (error) return { ok: false, message: messageForDbError(error) };
  const bundles = ((data ?? []) as unknown as RawBundle[]).map(
    ({ bundle_components, ...bundle }) => ({
      ...bundle,
      components: (bundle_components ?? [])
        .map((c) => ({
          product_id: c.product_id,
          product_name: c.products?.name ?? 'Produk',
          quantity: c.quantity,
        }))
        .sort((a, b) => a.product_name.localeCompare(b.product_name)),
    }),
  );
  return { ok: true, bundles };
}

function saveError(error: { message: string; details?: string | null }): string {
  const code = extractAppCode(error.message);
  if (code === 'CONFLICT') {
    return error.details === 'sku'
      ? 'SKU sudah digunakan paket lain di organisasi ini.'
      : 'Nama paket sudah digunakan di organisasi ini.';
  }
  if (code === 'PRODUCT_INACTIVE') {
    return 'Paket aktif tidak boleh memakai produk nonaktif.';
  }
  return messageForAppError({ message: error.message });
}

export async function saveBundle(input: BundleInput): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('save_bundle', {
    p_organization_id: input.organizationId,
    p_bundle_id: input.bundleId,
    p_name: input.name,
    p_sku: input.sku,
    p_price: input.price,
    p_components: input.components,
    p_is_active: input.isActive,
  });
  return error ? { ok: false, message: saveError(error) } : { ok: true };
}

export async function setBundleActive(bundleId: string, isActive: boolean): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('set_bundle_active', {
    p_bundle_id: bundleId,
    p_is_active: isActive,
  });
  return error ? { ok: false, message: saveError(error) } : { ok: true };
}
