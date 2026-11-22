import type { MinorUnits } from '@wahidiyah/shared';
import type { FundBalance, FundType } from '../../services/finance';
import { priceToMinor } from '../../lib/price';

export const FUND_TYPE_LABELS: Record<FundType, string> = {
  initial_capital: 'Modal awal',
  additional_funds: 'Dana tambahan',
  sales_proceeds: 'Hasil penjualan',
  other_income: 'Pemasukan lain',
  cash_variance: 'Selisih kas',
};

/** Jenis sumber dana yang dapat menerima pemasukan manual (hasil penjualan otomatis dari POS). */
export const INCOME_FUND_TYPES: FundType[] = [
  'initial_capital',
  'additional_funds',
  'other_income',
];

export const LEDGER_KIND_LABELS: Record<string, string> = {
  income: 'Pemasukan',
  expense: 'Pengeluaran',
  sale: 'Penjualan',
  sale_void: 'Pembatalan penjualan',
  expense_reversal: 'Pembalikan pengeluaran',
  income_reversal: 'Pembalikan pemasukan',
  count_adjustment: 'Selisih kas',
};

export function fundBalanceMinor(fund: Pick<FundBalance, 'balance'>): MinorUnits {
  return fund.balance === null ? 0 : priceToMinor(fund.balance);
}

export function fundScopeLabel(fund: Pick<FundBalance, 'organization_id'>): string {
  return fund.organization_id === null ? 'Bersama' : 'Organisasi';
}

/** Sumber dana yang dapat dipilih untuk pengeluaran: aktif dan bukan selisih kas (sistem). */
export function spendableFunds(funds: FundBalance[]): FundBalance[] {
  return funds.filter((f) => f.is_active && f.source_type !== 'cash_variance');
}

export interface AllocationRowInput {
  fundId: string;
  amount: MinorUnits;
}

export interface AllocationState {
  allocated: MinorUnits;
  remaining: MinorUnits;
  rowErrors: Array<string | undefined>;
  canSubmit: boolean;
}

/**
 * Status alokasi untuk UI (UI/UX W-13): sisa belum teralokasi, kesalahan per baris, dan kelayakan simpan.
 * Cermin aturan record_expense; backend tetap menegakkan (FUND-4, FUND-5).
 */
export function allocationState(
  total: MinorUnits,
  rows: AllocationRowInput[],
  funds: FundBalance[],
): AllocationState {
  const allocated = rows.reduce((sum, r) => sum + r.amount, 0);
  const seen = new Set<string>();
  const rowErrors = rows.map((r) => {
    if (r.fundId === '') return 'Pilih sumber dana.';
    if (seen.has(r.fundId)) return 'Sumber dana dipakai dua kali.';
    seen.add(r.fundId);
    if (r.amount <= 0) return 'Isi nominal alokasi.';
    const fund = funds.find((f) => f.fund_source_id === r.fundId);
    if (!fund) return 'Sumber dana tidak ditemukan.';
    if (r.amount > fundBalanceMinor(fund)) return 'Melebihi saldo.';
    return undefined;
  });
  const remaining = total - allocated;
  return {
    allocated,
    remaining,
    rowErrors,
    canSubmit:
      total > 0 && rows.length > 0 && remaining === 0 && rowErrors.every((e) => e === undefined),
  };
}

/**
 * Bagi otomatis: isi sumber dana berurutan sesuai saldo tersedia sampai nominal terpenuhi.
 * Mengembalikan null bila total saldo tidak cukup. Hanya membantu pengisian; pengguna tetap meninjau.
 */
export function autoSplit(
  total: MinorUnits,
  funds: FundBalance[],
  maxRows = 10,
): AllocationRowInput[] | null {
  if (total <= 0) return [];
  const rows: AllocationRowInput[] = [];
  let left = total;
  for (const f of funds) {
    if (left === 0) break;
    const available = fundBalanceMinor(f);
    if (available <= 0) continue;
    const take = Math.min(available, left);
    rows.push({ fundId: f.fund_source_id, amount: take });
    left -= take;
  }
  if (left > 0 || rows.length > maxRows) return null;
  return rows;
}
