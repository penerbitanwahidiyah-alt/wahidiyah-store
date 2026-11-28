import { messageForAppError } from '../lib/errors';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export async function renameOrganization(id: string, name: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { data, error } = await sb.from('organizations').update({ name }).eq('id', id).select('id');
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  // RLS menyaring baris (bukan error) bila pengguna bukan Super Admin.
  if (!data || data.length === 0) return { ok: false, message: messageForAppError('FORBIDDEN') };
  return { ok: true };
}

export interface AuditRow {
  id: number;
  actor_id: string | null;
  organization_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
}

export const AUDIT_PAGE_SIZE = 50;

export type AuditPage =
  | { ok: true; rows: AuditRow[]; hasMore: boolean; actorNames: Record<string, string> }
  | { ok: false; message: string };

/** Kursor berdasarkan id (menurun): stabil dan tidak melewatkan baris. */
export async function loadAuditLogs(opts: {
  action?: string;
  before?: number;
}): Promise<AuditPage> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  let query = sb
    .from('audit_logs')
    .select(
      'id,actor_id,organization_id,action,entity_type,entity_id,old_values,new_values,created_at',
    )
    .order('id', { ascending: false })
    .limit(AUDIT_PAGE_SIZE + 1);
  if (opts.action) query = query.eq('action', opts.action);
  if (opts.before !== undefined) query = query.lt('id', opts.before);
  const { data, error } = await query;
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };

  const all = (data ?? []) as AuditRow[];
  const rows = all.slice(0, AUDIT_PAGE_SIZE);
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => x !== null))];
  const actorNames: Record<string, string> = {};
  if (actorIds.length > 0) {
    const { data: profiles } = await sb.from('profiles').select('id,full_name').in('id', actorIds);
    for (const p of (profiles ?? []) as Array<{ id: string; full_name: string }>)
      actorNames[p.id] = p.full_name;
  }
  return { ok: true, rows, hasMore: all.length > AUDIT_PAGE_SIZE, actorNames };
}

export async function loadAppSettings(): Promise<
  { ok: true; settings: Record<string, unknown> } | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { data, error } = await sb.from('app_settings').select('key,value');
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  const settings: Record<string, unknown> = {};
  for (const row of (data ?? []) as Array<{ key: string; value: unknown }>)
    settings[row.key] = row.value;
  return { ok: true, settings };
}

export async function setAppSetting(key: string, value: unknown): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.rpc('set_app_setting', { p_key: key, p_value: value });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true };
}

export interface VisibilityRow {
  key: string;
  is_public: boolean;
}

export async function loadVisibility(): Promise<
  { ok: true; rows: VisibilityRow[] } | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { data, error } = await sb.from('visibility_settings').select('key,is_public').order('key');
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true, rows: (data ?? []) as VisibilityRow[] };
}

export async function setVisibility(key: string, isPublic: boolean): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.rpc('set_visibility', { p_key: key, p_is_public: isPublic });
  return error
    ? { ok: false, message: messageForAppError({ message: error.message }) }
    : { ok: true };
}
