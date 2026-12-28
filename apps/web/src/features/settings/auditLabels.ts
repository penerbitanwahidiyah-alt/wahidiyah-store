export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'member.access_update': 'Akses organisasi diubah',
  'member.access_revoke': 'Akses organisasi dicabut',
  'organization.update': 'Organisasi diubah',
  'stock.adjust': 'Stok disesuaikan',
  'sale.create': 'Penjualan dicatat',
  'sale.void': 'Penjualan dibatalkan',
  'cash.open': 'Kas dibuka',
  'cash.count': 'Uang fisik diinput',
  'cash.close': 'Kas ditutup',
  'sales_session.open': 'Sesi penjualan dibuka',
  'sales_session.close': 'Sesi penjualan ditutup',
  'finance.income': 'Pemasukan dicatat',
  'finance.expense': 'Pengeluaran dicatat',
  'finance.reverse': 'Catatan keuangan dibalik',
  'expense_category.create': 'Kategori pengeluaran dibuat',
  'expense_category.update': 'Kategori pengeluaran diubah',
  'product.create': 'Produk dibuat',
  'product.update': 'Produk diubah',
  'bundle.create': 'Paket bundling dibuat',
  'bundle.update': 'Paket bundling diubah',
  'bundle.activate': 'Paket bundling diaktifkan',
  'bundle.deactivate': 'Paket bundling dinonaktifkan',
  'category.create': 'Kategori dibuat',
  'category.update': 'Kategori diubah',
  'setting.update': 'Pengaturan diubah',
  'user.create': 'Akun Admin dibuat',
  'user.set_active': 'Status akun diubah',
  'user.gender': 'Gender pengguna diubah',
  'user.reset_password': 'Kata sandi direset',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.length === 0 ? '(kosong)' : value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Ringkasan perubahan satu baris dari nilai sebelum dan sesudah (hanya kunci tingkat atas yang berbeda). */
export function summarizeChange(
  oldValues: Record<string, unknown> | null,
  newValues: Record<string, unknown> | null,
  maxLength = 160,
): string {
  const keys = [...new Set([...Object.keys(oldValues ?? {}), ...Object.keys(newValues ?? {})])];
  const parts: string[] = [];
  for (const key of keys) {
    const before = oldValues?.[key];
    const after = newValues?.[key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    parts.push(
      oldValues === null
        ? `${key}: ${formatValue(after)}`
        : `${key}: ${formatValue(before)} → ${formatValue(after)}`,
    );
  }
  const text = parts.join('; ');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}
