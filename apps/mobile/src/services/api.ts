import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';

/** Klien publik: kunci anon saja, tanpa sesi, tanpa login (PUB-1, PUB-9). Hanya memanggil fungsi public_*. */
const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};
const client =
  extra.supabaseUrl && extra.supabaseAnonKey
    ? createClient(extra.supabaseUrl, extra.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

export type Range = 'today' | '7d' | 'all';
export type OrgCode = 'BTWP' | 'BUWP' | null;

export interface Unavailable {
  available: false;
}
type Available<T> = T & { available: true; updated_at: string };
export type Result<T> = Available<T> | Unavailable;

export interface Overview {
  orgs: Array<{
    code: string;
    name: string;
    total_sales: number;
    tx_count: number;
    items_sold: number;
    session_status?: 'open' | 'closed' | null;
  }>;
  combined: { total_sales: number; tx_count: number; items_sold: number };
}
export interface SalesSummary {
  total_sales: number;
  tx_count: number;
  items_sold: number;
  avg_per_tx: number;
}
export interface SalesChart {
  granularity: 'hour' | 'day';
  points: Array<{ t: string; total: number }>;
}
export interface BestSellers {
  items: Array<{ rank: number; product_name: string; qty_sold: number }>;
}
export interface StockStatus {
  items: Array<{
    product_id: string;
    product_name: string;
    category: string | null;
    status: 'available' | 'low' | 'out';
  }>;
}
export interface FinanceSummary {
  sales_total: number;
  expense_total: number;
  cash_balance: number;
}
export interface PublicInfo {
  app: string;
  orgs: Array<{ code: string; name: string }>;
  policy: string;
}

export class OfflineError extends Error {}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!client) throw new Error('Aplikasi belum dikonfigurasi.');
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    if (/fetch|network/i.test(error.message)) throw new OfflineError(error.message);
    throw new Error('Data tidak dapat dimuat. Coba lagi.');
  }
  return data as T;
}

export const api = {
  overview: (range: Range) => rpc<Result<Overview>>('public_overview', { p_range: range }),
  salesSummary: (org: OrgCode, range: Range) =>
    rpc<Result<SalesSummary>>('public_sales_summary', { p_org_code: org, p_range: range }),
  salesChart: (org: OrgCode, range: Range) =>
    rpc<Result<SalesChart>>('public_sales_chart', { p_org_code: org, p_range: range }),
  bestSellers: (org: OrgCode, range: Range) =>
    rpc<Result<BestSellers>>('public_best_sellers', { p_org_code: org, p_range: range }),
  stockStatus: (org: OrgCode) =>
    rpc<Result<StockStatus>>('public_stock_status', { p_org_code: org }),
  financeSummary: (org: OrgCode, range: Range) =>
    rpc<Result<FinanceSummary>>('public_finance_summary', { p_org_code: org, p_range: range }),
  info: () => rpc<PublicInfo>('public_info', {}),
};

/** Cache ringan data terakhir untuk tampilan offline ("Menampilkan data terakhir"). */
export async function readCache<T>(key: string): Promise<{ data: T; savedAt: string } | null> {
  try {
    const raw = await AsyncStorage.getItem(`wh:${key}`);
    return raw ? (JSON.parse(raw) as { data: T; savedAt: string }) : null;
  } catch {
    return null;
  }
}
export async function writeCache<T>(key: string, data: T): Promise<void> {
  try {
    await AsyncStorage.setItem(
      `wh:${key}`,
      JSON.stringify({ data, savedAt: new Date().toISOString() }),
    );
  } catch {
    /* cache bersifat opsional */
  }
}
