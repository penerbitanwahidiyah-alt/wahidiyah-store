import { formatIDR, toDecimalString } from '@wahidiyah/shared';
import { CircleCheck, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ForbiddenPage } from '../../app/pages';
import { Button, Card, Input, MoneyInput, Skeleton } from '../../components/ui';
import { todayWIB } from '../../lib/format';
import { validateReceiptFile } from '../../lib/receipt';
import {
  currentSessionStatus,
  listExpenseCategories,
  listFundBalances,
  recordExpense,
  uploadReceipt,
} from '../../services/finance';
import type { ExpenseCategory, FundBalance } from '../../services/finance';
import {
  FUND_TYPE_LABELS,
  allocationState,
  autoSplit,
  fundBalanceMinor,
  fundScopeLabel,
  spendableFunds,
} from './logic';
import type { AllocationRowInput } from './logic';
import { useFinanceAccess } from './useFinanceAccess';

const MAX_ROWS = 10;

/** W-13. Sisa belum teralokasi selalu terlihat; Simpan aktif hanya bila sisa = 0 dan tidak ada baris melebihi saldo. */
export function ExpenseFormPage() {
  const { orgId, orgCode, canRecord } = useFinanceAccess();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [funds, setFunds] = useState<FundBalance[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [sessionOpen, setSessionOpen] = useState(true);

  const [date, setDate] = useState(todayWIB());
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<AllocationRowInput[]>([{ fundId: '', amount: 0 }]);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [errors, setErrors] = useState<{
    category?: string;
    description?: string;
    date?: string;
    receipt?: string;
    form?: string;
  }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!orgId || !canRecord) return;
    let cancelled = false;
    (async () => {
      const [f, c, s] = await Promise.all([
        listFundBalances(orgId),
        listExpenseCategories(),
        currentSessionStatus(orgId),
      ]);
      if (cancelled) return;
      if (!f.ok) setLoadError(f.message);
      else if (!c.ok) setLoadError(c.message);
      else {
        setFunds(f.funds);
        setCategories(c.categories.filter((x) => x.is_active));
        if (s.ok) setSessionOpen(s.status === 'open');
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId, canRecord]);

  const options = useMemo(() => spendableFunds(funds), [funds]);
  const state = useMemo(() => allocationState(total, rows, funds), [total, rows, funds]);

  if (!orgId || !canRecord) return <ForbiddenPage />;

  const usedIds = new Set(rows.map((r) => r.fundId).filter(Boolean));
  const canAddRow = rows.length < MAX_ROWS && options.some((f) => !usedIds.has(f.fund_source_id));

  function updateRow(i: number, patch: Partial<AllocationRowInput>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  function onAutoSplit() {
    const split = autoSplit(total, options, MAX_ROWS);
    if (split === null)
      return setErrors((p) => ({
        ...p,
        form: 'Total saldo sumber dana tidak cukup untuk nominal ini.',
      }));
    setErrors((p) => ({ ...p, form: undefined }));
    setRows(split.length > 0 ? split : [{ fundId: '', amount: 0 }]);
  }

  function onPickReceipt(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const invalid = validateReceiptFile(file);
    if (invalid) return setErrors((p) => ({ ...p, receipt: invalid }));
    setErrors((p) => ({ ...p, receipt: undefined }));
    setReceipt(file);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !orgId || !state.canSubmit || !sessionOpen) return;
    const next: typeof errors = {};
    if (!categoryId) next.category = 'Pilih kategori.';
    if (description.trim().length < 3) next.description = 'Keterangan minimal 3 karakter.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Tanggal tidak valid.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    let receiptPath: string | null = null;
    if (receipt) {
      const up = await uploadReceipt(orgId, receipt);
      if (!up.ok) {
        setBusy(false);
        return setErrors({ receipt: up.message });
      }
      receiptPath = up.path;
    }
    const res = await recordExpense({
      organizationId: orgId,
      occurredOn: date,
      expenseCategoryId: categoryId,
      description: description.trim(),
      amount: toDecimalString(total),
      allocations: rows.map((r) => ({
        fund_source_id: r.fundId,
        amount: toDecimalString(r.amount),
      })),
      receiptPath,
    });
    setBusy(false);
    if (res.ok) navigate('/keuangan/pengeluaran');
    else setErrors({ form: res.message });
  }

  if (loading) return <Skeleton className="h-64 max-w-3xl" />;
  if (loadError) {
    return (
      <div
        role="alert"
        className="max-w-3xl rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
      >
        {loadError}{' '}
        <Link className="underline" to="/keuangan/pengeluaran">
          Kembali
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/keuangan/pengeluaran">
          Pengeluaran
        </Link>{' '}
        / Baru
      </nav>
      <h1 className="mb-6 text-h1">Pengeluaran Baru</h1>

      {!sessionOpen ? (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft px-4 py-3 text-warning">
          Kas belum dibuka. Hubungi Super Admin untuk membuka kas sebelum mencatat pengeluaran.
        </p>
      ) : null}

      <Card>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label="Tanggal *"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              error={errors.date}
            />
            <div className="flex flex-col gap-1">
              <label htmlFor="expense-category" className="text-caption">
                Kategori *
              </label>
              <select
                id="expense-category"
                aria-invalid={errors.category ? true : undefined}
                aria-describedby={errors.category ? 'expense-category-error' : undefined}
                className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Pilih…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {errors.category ? (
                <span id="expense-category-error" role="alert" className="text-caption text-danger">
                  {errors.category}
                </span>
              ) : null}
            </div>
            <MoneyInput label="Nominal *" value={total} onChange={setTotal} />
          </div>
          <Input
            label="Keterangan *"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />

          <div className="flex flex-col gap-2">
            <label htmlFor="receipt" className="text-caption">
              Nota (opsional; JPG, PNG, WebP, atau PDF, maksimal 5 MB)
            </label>
            <input
              id="receipt"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={onPickReceipt}
            />
            {receipt ? (
              <p className="text-caption text-ink-muted">Dipilih: {receipt.name}</p>
            ) : null}
            {errors.receipt ? (
              <p role="alert" className="text-caption text-danger">
                {errors.receipt}
              </p>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-3 rounded-md border border-border p-4">
            <legend className="px-1 text-h3">Sumber dana</legend>
            {rows.map((row, i) => (
              <div key={i} className="grid items-start gap-2 sm:grid-cols-[1fr_200px_auto]">
                <label className="flex flex-col gap-1 text-caption">
                  Sumber dana {i + 1}
                  <select
                    className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
                    value={row.fundId}
                    onChange={(e) => updateRow(i, { fundId: e.target.value })}
                  >
                    <option value="">Pilih…</option>
                    {options.map((f) => (
                      <option
                        key={f.fund_source_id}
                        value={f.fund_source_id}
                        disabled={usedIds.has(f.fund_source_id) && f.fund_source_id !== row.fundId}
                      >
                        {f.name} · {FUND_TYPE_LABELS[f.source_type]} ({fundScopeLabel(f)}) · saldo{' '}
                        {formatIDR(fundBalanceMinor(f))}
                      </option>
                    ))}
                  </select>
                </label>
                <MoneyInput
                  label={`Nominal alokasi ${i + 1}`}
                  value={row.amount}
                  onChange={(amount) => updateRow(i, { amount })}
                  error={row.fundId !== '' || row.amount > 0 ? state.rowErrors[i] : undefined}
                />
                <div className="pt-6">
                  <Button
                    variant="ghost"
                    aria-label={`Hapus sumber dana ${i + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={!canAddRow}
                onClick={() => setRows((prev) => [...prev, { fundId: '', amount: 0 }])}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah sumber dana
              </Button>
              <Button variant="secondary" disabled={total <= 0} onClick={onAutoSplit}>
                Bagi otomatis
              </Button>
            </div>
            <p className="tabular text-body" aria-live="polite" data-testid="allocation-summary">
              Teralokasi {formatIDR(state.allocated)} dari {formatIDR(total)} · Sisa:{' '}
              <strong>{formatIDR(state.remaining)}</strong>{' '}
              {state.remaining === 0 && total > 0 ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CircleCheck className="h-4 w-4" aria-hidden="true" />
                  Seimbang
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-warning">
                  <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                  Belum seimbang
                </span>
              )}
            </p>
          </fieldset>

          <p className="text-caption text-ink-muted">
            Organisasi: {orgCode}. Dana bersama hanya dapat dipakai Super Admin atau pengguna yang
            berizin mencatat keuangan di semua organisasi.
          </p>
          {errors.form ? (
            <p role="alert" className="text-caption text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => navigate('/keuangan/pengeluaran')}>
              Batal
            </Button>
            <Button type="submit" loading={busy} disabled={!state.canSubmit || !sessionOpen}>
              Simpan
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
