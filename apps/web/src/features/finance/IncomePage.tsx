import { formatIDR, toDecimalString } from '@wahidiyah/shared';
import { ArrowDown, ArrowUp, Plus, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  MoneyInput,
  Skeleton,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { formatDateOnly, todayWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import {
  listFundBalances,
  listLedger,
  loadAllocations,
  recordIncome,
} from '../../services/finance';
import type { AllocationRow, FundBalance, LedgerRow } from '../../services/finance';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { FUND_TYPE_LABELS, INCOME_FUND_TYPES, LEDGER_KIND_LABELS, fundScopeLabel } from './logic';
import { ReverseDialog } from './ReverseDialog';
import { useFinanceAccess } from './useFinanceAccess';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | {
      phase: 'ready';
      rows: LedgerRow[];
      hasMore: boolean;
      allocations: AllocationRow[];
      funds: FundBalance[];
    };

/** W-11. Pendapatan penjualan otomatis dari POS dan tidak diinput di sini. */
export function IncomePage() {
  const { orgId, orgCode, canRecord } = useFinanceAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [reversing, setReversing] = useState<LedgerRow | null>(null);
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!orgId) return;
    setState({ phase: 'loading' });
    const [l, f] = await Promise.all([
      listLedger({ organizationId: orgId, kinds: ['income', 'income_reversal'], page }),
      listFundBalances(orgId),
    ]);
    if (!l.ok) return setState({ phase: 'error', message: l.message });
    if (!f.ok) return setState({ phase: 'error', message: f.message });
    const a = await loadAllocations(l.rows.map((r) => r.id));
    if (!a.ok) return setState({ phase: 'error', message: a.message });
    setState({
      phase: 'ready',
      rows: l.rows,
      hasMore: l.hasMore,
      allocations: a.allocations,
      funds: f.funds,
    });
  }, [orgId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Pemasukan" />;

  const fundNames = (row: LedgerRow) =>
    state.phase === 'ready'
      ? state.allocations
          .filter((a) => a.cash_transaction_id === row.id)
          .map((a) => state.funds.find((f) => f.fund_source_id === a.fund_source_id)?.name ?? '—')
          .join(', ')
      : '';

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1">
          Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>
        {canRecord ? (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Pemasukan baru
          </Button>
        ) : null}
      </div>
      <FinanceTabs />

      {notice ? (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-4 py-2 text-success">
          {notice}
        </p>
      ) : null}
      <p className="mb-4 text-caption text-ink-muted">
        Daftar ini memuat modal awal, dana tambahan, dan pemasukan lain. Pendapatan penjualan
        (otomatis dari kasir) tidak diinput di sini.
      </p>

      {state.phase === 'loading' ? (
        <Skeleton className="h-40" />
      ) : state.phase === 'error' ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
        >
          {state.message}{' '}
          <Button variant="secondary" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : state.rows.length === 0 ? (
        <p className="text-ink-muted">Belum ada pemasukan yang dicatat.</p>
      ) : (
        <>
          <Card className="overflow-hidden p-0">
            <Table bare>
              <thead>
                <tr>
                  <Th>Tanggal</Th>
                  <Th>Jenis</Th>
                  <Th>Sumber dana</Th>
                  <Th>Keterangan</Th>
                  <Th className="text-right">Nominal</Th>
                  <Th>Penginput</Th>
                  <Th>Status</Th>
                  {canRecord ? <Th>Aksi</Th> : null}
                </tr>
              </thead>
              <tbody>
                {state.rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">{formatDateOnly(r.occurred_on)}</Td>
                    <Td>{LEDGER_KIND_LABELS[r.kind] ?? r.kind}</Td>
                    <Td>{fundNames(r)}</Td>
                    <Td className="max-w-xs">{r.description}</Td>
                    <Td className="tabular text-right">
                      <span className="inline-flex items-center gap-1">
                        {r.direction === 'in' ? (
                          <ArrowUp className="h-3.5 w-3.5 text-success" aria-label="Masuk" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-danger" aria-label="Keluar" />
                        )}
                        {formatIDR(priceToMinor(r.amount))}
                      </span>
                    </Td>
                    <Td>{r.created_by_name ?? '—'}</Td>
                    <Td>
                      {r.is_reversed ? (
                        <Badge tone="neutral" icon={Undo2}>
                          Dibalik
                        </Badge>
                      ) : null}
                    </Td>
                    {canRecord ? (
                      <Td>
                        {r.kind === 'income' && !r.is_reversed ? (
                          <Button variant="destructive" onClick={() => setReversing(r)}>
                            Balik
                          </Button>
                        ) : null}
                      </Td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Sebelumnya
            </Button>
            <Button variant="secondary" disabled={!state.hasMore} onClick={() => setPage(page + 1)}>
              Berikutnya
            </Button>
          </div>
        </>
      )}

      {creating && state.phase === 'ready' ? (
        <IncomeDialog
          organizationId={orgId}
          funds={state.funds}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            setNotice('Pemasukan dicatat.');
            void load();
          }}
        />
      ) : null}
      {reversing ? (
        <ReverseDialog
          transactionId={reversing.id}
          summary={`${LEDGER_KIND_LABELS[reversing.kind] ?? reversing.kind} ${formatIDR(priceToMinor(reversing.amount))}: ${reversing.description ?? ''}`}
          onClose={() => setReversing(null)}
          onDone={() => {
            setReversing(null);
            setNotice('Pemasukan dibalik. Catatan asli tetap tersimpan.');
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function IncomeDialog({
  organizationId,
  funds,
  onClose,
  onDone,
}: {
  organizationId: string;
  funds: FundBalance[];
  onClose: () => void;
  onDone: () => void;
}) {
  const options = funds.filter((f) => f.is_active && INCOME_FUND_TYPES.includes(f.source_type));
  const [fundId, setFundId] = useState('');
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayWIB());
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{
    fund?: string;
    amount?: string;
    date?: string;
    description?: string;
    form?: string;
  }>({});
  const [busy, setBusy] = useState(false);

  const selected = options.find((f) => f.fund_source_id === fundId);
  const notRevenue =
    selected &&
    (selected.source_type === 'initial_capital' || selected.source_type === 'additional_funds');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: typeof errors = {};
    if (!selected) next.fund = 'Pilih sumber dana.';
    if (amount <= 0) next.amount = 'Nominal harus lebih dari nol.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Tanggal tidak valid.';
    if (description.trim().length < 3) next.description = 'Keterangan minimal 3 karakter.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    const res = await recordIncome({
      organizationId,
      fundSourceId: fundId,
      amount: toDecimalString(amount),
      occurredOn: date,
      description: description.trim(),
    });
    setBusy(false);
    if (res.ok) onDone();
    else setErrors({ form: res.message });
  }

  return (
    <Dialog open title="Pemasukan baru" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="income-fund" className="text-caption">
            Sumber dana *
          </label>
          <select
            id="income-fund"
            aria-invalid={errors.fund ? true : undefined}
            aria-describedby={errors.fund ? 'income-fund-error' : undefined}
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={fundId}
            onChange={(e) => setFundId(e.target.value)}
          >
            <option value="">Pilih…</option>
            {options.map((f) => (
              <option key={f.fund_source_id} value={f.fund_source_id}>
                {f.name} ({FUND_TYPE_LABELS[f.source_type]}, {fundScopeLabel(f)})
              </option>
            ))}
          </select>
          {errors.fund ? (
            <span id="income-fund-error" role="alert" className="text-caption text-danger">
              {errors.fund}
            </span>
          ) : null}
        </div>
        {notRevenue ? (
          <p className="rounded-md bg-info-soft px-3 py-2 text-caption text-info">
            Bukan pendapatan; tidak dihitung dalam hasil operasional.
          </p>
        ) : null}
        <MoneyInput label="Nominal *" value={amount} onChange={setAmount} error={errors.amount} />
        <Input
          label="Tanggal *"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={errors.date}
        />
        <Input
          label="Keterangan *"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={errors.description}
        />
        {errors.form ? (
          <p role="alert" className="text-caption text-danger">
            {errors.form}
          </p>
        ) : null}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy}>
            Simpan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
