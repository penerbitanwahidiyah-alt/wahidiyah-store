import { messageForAppError, messageForDbError } from '../lib/errors';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export interface SalesSessionRow {
  id: string;
  organization_id: string;
  cash_session_id: string;
  status: 'open' | 'closed';
  opened_at: string;
  opened_by_name: string | null;
  closed_at: string | null;
  closed_by_name: string | null;
}

export interface SalesSessionReport {
  session: Omit<SalesSessionRow, 'opened_at'> & {
    opened_at: string;
    organization_code: string;
    organization_name: string;
    cash_session_opened_at: string;
    duration_seconds: number;
  };
  summary: {
    net_sales: number;
    tx_count: number;
    items_sold: number;
    voided_count: number;
    voided_total: number;
  };
  transactions: Array<{
    id: string;
    receipt_no: string;
    created_at: string;
    cashier_name: string | null;
    status: 'completed' | 'voided';
    total_amount: number;
  }>;
  cashiers: Array<{ cashier_id: string; cashier_name: string; tx_count: number; total: number }>;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };

export async function listSalesSessions(
  organizationIds: string | string[],
): Promise<Loaded<{ sessions: SalesSessionRow[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };

  const ids = Array.isArray(organizationIds)
    ? [...new Set(organizationIds.filter(Boolean))]
    : [organizationIds].filter(Boolean);

  if (ids.length === 0) {
    return { ok: true, sessions: [] };
  }

  let query = sb
    .from('v_sales_sessions')
    .select(
      'id,organization_id,cash_session_id,status,opened_at,opened_by_name,closed_at,closed_by_name',
    );

  query =
    ids.length === 1
      ? query.eq('organization_id', ids[0])
      : query.in('organization_id', ids);

  const { data, error } = await query
    .order('opened_at', { ascending: false })
    .limit(100);

  if (error) return { ok: false, message: messageForDbError(error) };

  return { ok: true, sessions: (data ?? []) as SalesSessionRow[] };
}

export async function openSalesSession(organizationId: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('open_sales_session', { p_organization_id: organizationId });
  return error
    ? { ok: false, message: messageForAppError({ message: error.message }) }
    : { ok: true };
}

export async function closeSalesSession(sessionId: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('close_sales_session', { p_session_id: sessionId });
  return error
    ? { ok: false, message: messageForAppError({ message: error.message }) }
    : { ok: true };
}

export async function salesSessionReport(
  sessionId: string,
): Promise<Loaded<{ report: SalesSessionReport }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.rpc('report_sales_session', { p_session_id: sessionId });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true, report: data as SalesSessionReport };
}
