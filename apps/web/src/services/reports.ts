import { messageForAppError } from '../lib/errors';
import { getSupabase } from './supabase';

type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };
const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';

export interface SalesReport {
  summary: {
    total: number;
    tx_count: number;
    items_sold: number;
    avg_per_tx: number;
    voided_count: number;
    voided_total: number;
  };
  daily: Array<{ day: string; total: number; count: number }>;
  best_sellers: Array<{ product_name: string; qty: number; revenue: number }>;
  by_category: Array<{ category: string; qty: number; revenue: number }>;
  voided: Array<{
    receipt_no: string;
    total_amount: number;
    void_reason: string;
    voided_at: string;
  }>;
}

export interface FinanceReport {
  sales_net: number;
  expenses_net: number;
  operating_result: number;
  cash_variance: number;
  income_by_type: Array<{ source_type: string; net: number }>;
  expenses_by_category: Array<{ category: string; net: number }>;
  expenses_by_fund: Array<{ fund: string; source_type: string; net: number }>;
  expenses: Array<{
    occurred_on: string;
    category: string | null;
    description: string;
    amount: number;
    reversed: boolean;
    created_by_name: string | null;
  }>;
  fund_balances: Array<{ name: string; source_type: string; shared: boolean; balance: number }>;
  sessions: Array<{
    session_id: string;
    status: string;
    opened_at: string;
    closed_at: string | null;
    opening_balance: number;
    system_balance: number;
    counted_cash: number | null;
    difference: number | null;
  }>;
}

export interface InventoryReport {
  items: Array<{
    product_name: string;
    organization: string;
    stock_qty: number;
    threshold: number | null;
    status: 'available' | 'low' | 'out';
    is_active: boolean;
  }>;
  movement_totals: Array<{ movement_type: string; qty: number; count: number }>;
  deficits: Array<{ product_name: string; stock_qty: number }>;
}

async function call<T>(
  fn: string,
  args: Record<string, unknown>,
  key: string,
): Promise<Loaded<Record<string, T>>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    const message = error.message.startsWith('VALIDATION_ERROR')
      ? 'Rentang tanggal tidak valid (maksimal 366 hari).'
      : messageForAppError({ message: error.message });
    return { ok: false, message };
  }
  return { ok: true, [key]: data as T } as Loaded<Record<string, T>>;
}

export const reportSales = (org: string | null, fromIso: string, toIso: string) =>
  call<SalesReport>('report_sales', { p_org: org, p_from: fromIso, p_to: toIso }, 'report');
export const reportFinance = (org: string | null, fromDate: string, toDate: string) =>
  call<FinanceReport>('report_finance', { p_org: org, p_from: fromDate, p_to: toDate }, 'report');
export const reportInventory = (org: string | null, fromIso: string, toIso: string) =>
  call<InventoryReport>('report_inventory', { p_org: org, p_from: fromIso, p_to: toIso }, 'report');
