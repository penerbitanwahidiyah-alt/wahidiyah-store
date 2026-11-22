import { messageForAppError, messageForDbError } from '../lib/errors';
import { RECEIPT_TYPES, validateReceiptFile } from '../lib/receipt';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export type FundType =
  'initial_capital' | 'additional_funds' | 'sales_proceeds' | 'other_income' | 'cash_variance';

export interface FundBalance {
  fund_source_id: string;
  organization_id: string | null; // null = dana bersama
  source_type: FundType;
  name: string;
  is_active: boolean;
  balance: number | string | null;
}

export interface LedgerRow {
  id: string;
  organization_id: string;
  kind: string;
  direction: 'in' | 'out';
  amount: number | string;
  occurred_on: string;
  expense_category_id: string | null;
  expense_category_name: string | null;
  description: string | null;
  reverses_id: string | null;
  receipt_path: string | null;
  created_by_name: string | null;
  created_at: string;
  is_reversed: boolean;
}

export interface AllocationRow {
  cash_transaction_id: string;
  fund_source_id: string;
  amount: number | string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  is_active: boolean;
  sort_order: number;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
export const LEDGER_PAGE_SIZE = 50;

type Loaded<T> = ({ ok: true } & T) | { ok: false; message: string };

/** Pesan error keuangan; dana bersama ditolak server dengan detail khusus. */
function financeMessage(error: { message: string; details?: string | null }): string {
  if (error.message.startsWith('FORBIDDEN') && (error.details ?? '').includes('shared_fund')) {
    return 'Dana bersama hanya dapat dipakai Super Admin atau pengguna yang berizin mencatat keuangan di semua organisasi.';
  }
  return messageForAppError({ message: error.message });
}

export async function listFundBalances(
  organizationId: string,
): Promise<Loaded<{ funds: FundBalance[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('v_fund_balances')
    .select('fund_source_id,organization_id,source_type,name,is_active,balance')
    .or(`organization_id.eq.${organizationId},organization_id.is.null`)
    .order('name');
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, funds: (data ?? []) as FundBalance[] };
}

export async function currentSessionStatus(
  organizationId: string,
): Promise<Loaded<{ status: 'open' | 'closed'; openedAt: string | null }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.rpc('current_session_status', {
    p_organization_id: organizationId,
  });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  const r = data as { status: 'open' | 'closed'; opened_at: string | null };
  return { ok: true, status: r.status, openedAt: r.opened_at };
}

export async function openCashSession(organizationId: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('open_cash_session', { p_organization_id: organizationId });
  return error
    ? { ok: false, message: messageForAppError({ message: error.message }) }
    : { ok: true };
}

export async function recordIncome(input: {
  organizationId: string;
  fundSourceId: string;
  amount: string;
  occurredOn: string;
  description: string;
}): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('record_income', {
    p_organization_id: input.organizationId,
    p_fund_source_id: input.fundSourceId,
    p_amount: input.amount,
    p_occurred_on: input.occurredOn,
    p_description: input.description,
  });
  return error ? { ok: false, message: financeMessage(error) } : { ok: true };
}

export async function recordExpense(input: {
  organizationId: string;
  occurredOn: string;
  expenseCategoryId: string;
  description: string;
  amount: string;
  allocations: Array<{ fund_source_id: string; amount: string }>;
  receiptPath: string | null;
}): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('record_expense', {
    p_organization_id: input.organizationId,
    p_occurred_on: input.occurredOn,
    p_expense_category_id: input.expenseCategoryId,
    p_description: input.description,
    p_amount: input.amount,
    p_allocations: input.allocations,
    p_receipt_path: input.receiptPath,
  });
  return error ? { ok: false, message: financeMessage(error) } : { ok: true };
}

export async function reverseCashTransaction(id: string, reason: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.rpc('reverse_cash_transaction', {
    p_cash_transaction_id: id,
    p_reason: reason,
  });
  return error ? { ok: false, message: financeMessage(error) } : { ok: true };
}

export interface LedgerFilter {
  organizationId: string;
  kinds: string[];
  categoryId?: string;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string;
  page: number; // 0-based
}

export async function listLedger(
  f: LedgerFilter,
): Promise<Loaded<{ rows: LedgerRow[]; hasMore: boolean }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  let query = sb
    .from('v_cash_transactions')
    .select(
      'id,organization_id,kind,direction,amount,occurred_on,expense_category_id,expense_category_name,description,reverses_id,receipt_path,created_by_name,created_at,is_reversed',
    )
    .eq('organization_id', f.organizationId)
    .in('kind', f.kinds)
    .order('occurred_on', { ascending: false })
    .order('created_at', { ascending: false })
    .range(f.page * LEDGER_PAGE_SIZE, f.page * LEDGER_PAGE_SIZE + LEDGER_PAGE_SIZE);
  if (f.categoryId) query = query.eq('expense_category_id', f.categoryId);
  if (f.fromDate) query = query.gte('occurred_on', f.fromDate);
  if (f.toDate) query = query.lte('occurred_on', f.toDate);
  const { data, error } = await query;
  if (error) return { ok: false, message: messageForDbError(error) };
  const all = (data ?? []) as LedgerRow[];
  return { ok: true, rows: all.slice(0, LEDGER_PAGE_SIZE), hasMore: all.length > LEDGER_PAGE_SIZE };
}

export async function loadAllocations(
  ids: string[],
): Promise<Loaded<{ allocations: AllocationRow[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  if (ids.length === 0) return { ok: true, allocations: [] };
  const { data, error } = await sb
    .from('cash_transaction_allocations')
    .select('cash_transaction_id,fund_source_id,amount')
    .in('cash_transaction_id', ids);
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, allocations: (data ?? []) as AllocationRow[] };
}

export async function listExpenseCategories(): Promise<Loaded<{ categories: ExpenseCategory[] }>> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('expense_categories')
    .select('id,name,is_active,sort_order')
    .order('sort_order')
    .order('name');
  if (error) return { ok: false, message: messageForDbError(error) };
  return { ok: true, categories: (data ?? []) as ExpenseCategory[] };
}

export async function createExpenseCategory(
  name: string,
  sortOrder: number,
): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.from('expense_categories').insert({ name, sort_order: sortOrder });
  return error ? { ok: false, message: messageForDbError(error) } : { ok: true };
}

export async function updateExpenseCategory(
  id: string,
  patch: { name?: string; is_active?: boolean },
): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb
    .from('expense_categories')
    .update(patch)
    .eq('id', id)
    .select('id');
  if (error) return { ok: false, message: messageForDbError(error) };
  if (!data || data.length === 0)
    return { ok: false, message: messageForDbError({ code: '42501' }) };
  return { ok: true };
}

/** Unggah nota ke bucket privat receipts di folder organisasi; mengembalikan path objek. */
export async function uploadReceipt(
  organizationId: string,
  file: File,
): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const invalid = validateReceiptFile(file);
  if (invalid) return { ok: false, message: invalid };
  const path = `${organizationId}/${crypto.randomUUID()}.${RECEIPT_TYPES[file.type]}`;
  const { error } = await sb.storage
    .from('receipts')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) return { ok: false, message: 'Gagal mengunggah nota. Coba lagi.' };
  return { ok: true, path };
}

export async function signedReceiptUrl(path: string): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.storage.from('receipts').createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
