import { formatIDR } from '@wahidiyah/shared';
import { FileText, Plus, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateOnly } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import {
  listExpenseCategories,
  listFundBalances,
  listLedger,
  loadAllocations,
  signedReceiptUrl,
} from '../../services/finance';
import type {
  AllocationRow,
  ExpenseCategory,
  FundBalance,
  LedgerRow,
} from '../../services/finance';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { LEDGER_KIND_LABELS } from './logic';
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

/** W-12. Koreksi lewat pembalikan; tidak ada tombol hapus (FIN-9). */
export function ExpensesPage() {
  const { orgId, orgCode, canRecord } = useFinanceAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [page, setPage] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reversing, setReversing] = useState<LedgerRow | null>(null);
  const [notice, setNotice] = useState<string>();
  const [receiptError, setReceiptError] = useState<string>();

  useEffect(() => {
    void listExpenseCategories().then((res) => {
      if (res.ok) setCategories(res.categories);
    });
  }, []);

  const load = useCallback(async () => {
    if (!orgId) return;
    setState({ phase: 'loading' });
    const [l, f] = await Promise.all([
      listLedger({
        organizationId: orgId,
        kinds: ['expense', 'expense_reversal'],
        categoryId: categoryId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
      }),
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
  }, [orgId, page, categoryId, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Pengeluaran" />;

  async function openReceipt(path: string) {
    setReceiptError(undefined);
    const url = await signedReceiptUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setReceiptError('Nota tidak dapat dibuka.');
  }

  const allocationsOf = (id: string) =>
    state.phase === 'ready' ? state.allocations.filter((a) => a.cash_transaction_id === id) : [];
  const fundName = (id: string) =>
    state.phase === 'ready' ? (state.funds.find((f) => f.fund_source_id === id)?.name ?? '—') : '—';
  const filterChanged = (fn: () => void) => () => {
    fn();
    setPage(0);
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1">
          Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>
        {canRecord ? (
          <Link
            to="/keuangan/pengeluaran/baru"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 font-medium text-primary-fg hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Pengeluaran baru
          </Link>
        ) : null}
      </div>
      <FinanceTabs />

      {notice ? (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-4 py-2 text-success">
          {notice}
        </p>
      ) : null}
      {receiptError ? (
        <p role="alert" className="mb-4 text-danger">
          {receiptError}
        </p>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption">
          Kategori
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={categoryId}
            onChange={(e) => filterChanged(() => setCategoryId(e.target.value))()}
          >
            <option value="">Semua</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Dari tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={fromDate}
            onChange={(e) => filterChanged(() => setFromDate(e.target.value))()}
          />
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Sampai tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={toDate}
            onChange={(e) => filterChanged(() => setToDate(e.target.value))()}
          />
        </label>
      </div>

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
        <p className="text-ink-muted">Belum ada pengeluaran untuk filter ini.</p>
      ) : (
        <>
          <Card className="overflow-hidden p-0">
            <Table bare>
              <thead>
                <tr>
                  <Th>Tanggal</Th>
                  <Th>Kategori</Th>
                  <Th>Keterangan</Th>
                  <Th className="text-right">Nominal</Th>
                  <Th>Sumber dana</Th>
                  <Th>Penginput</Th>
                  <Th>Status</Th>
                  {canRecord ? <Th>Aksi</Th> : null}
                </tr>
              </thead>
              <tbody>
                {state.rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">{formatDateOnly(r.occurred_on)}</Td>
                    <Td>
                      {r.kind === 'expense'
                        ? (r.expense_category_name ?? '—')
                        : (LEDGER_KIND_LABELS[r.kind] ?? r.kind)}
                    </Td>
                    <Td className="max-w-xs">
                      {r.description}
                      {r.receipt_path ? (
                        <button
                          type="button"
                          className="ml-2 inline-flex items-center gap-1 text-caption underline"
                          onClick={() => void openReceipt(r.receipt_path!)}
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          Lihat nota
                        </button>
                      ) : null}
                    </Td>
                    <Td className="tabular text-right">
                      {r.direction === 'out' ? '−' : '+'}
                      {formatIDR(priceToMinor(r.amount))}
                    </Td>
                    <Td>
                      <ul className="text-caption">
                        {allocationsOf(r.id).map((a) => (
                          <li key={a.fund_source_id} className="tabular">
                            {fundName(a.fund_source_id)}: {formatIDR(priceToMinor(a.amount))}
                          </li>
                        ))}
                      </ul>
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
                        {r.kind === 'expense' && !r.is_reversed ? (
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

      {reversing ? (
        <ReverseDialog
          transactionId={reversing.id}
          summary={`Pengeluaran ${formatIDR(priceToMinor(reversing.amount))}: ${reversing.description ?? ''}`}
          onClose={() => setReversing(null)}
          onDone={() => {
            setReversing(null);
            setNotice(
              'Pengeluaran dibalik. Saldo sumber dana dipulihkan dan catatan asli tetap tersimpan.',
            );
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
