import { formatIDR } from '@wahidiyah/shared';
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, MetricCard, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { useLatestRequest } from '../../lib/useLatestRequest';
import { cashFlowSummary, listCashSessions, listFundBalances } from '../../services/finance';
import type { CashFlow, CashSessionRow, FundBalance } from '../../services/finance';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { FUND_TYPE_LABELS, fundBalanceMinor } from './logic';
import { useFinanceAccess } from './useFinanceAccess';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; sessions: CashSessionRow[]; flow: CashFlow | null; funds: FundBalance[] };

const rp = (n: number) => formatIDR(priceToMinor(n));

/** Satu baris tabel "Rincian sesi": setiap komponen hanya mengisi kolom yang sesuai arahnya. */
interface FlowRow {
  key: string;
  label: string;
  inn: number;
  out: number;
}

/**
 * Setiap nilai arus kas muncul tepat satu kali (tidak ada yang dihitung ganda), sehingga
 * jumlah kolom Masuk = inflow.total dan jumlah kolom Keluar = outflow.total.
 */
function buildFlowRows({ inflow, outflow }: CashFlow): FlowRow[] {
  return [
    { key: 'sales', label: 'Penjualan', inn: inflow.sales, out: 0 },
    { key: 'sale_void', label: 'Pembatalan penjualan', inn: 0, out: outflow.sale_void },
    { key: 'income', label: 'Modal, dana tambahan, pemasukan lain', inn: inflow.income, out: 0 },
    { key: 'income_reversal', label: 'Pembalikan pemasukan', inn: 0, out: outflow.income_reversal },
    { key: 'expense', label: 'Pengeluaran', inn: 0, out: outflow.expense },
    {
      key: 'expense_reversal',
      label: 'Pembalikan pengeluaran',
      inn: inflow.expense_reversal,
      out: 0,
    },
    {
      key: 'count_adjustment',
      label: 'Selisih kas (penyesuaian)',
      inn: inflow.count_adjustment,
      out: outflow.count_adjustment,
    },
  ].map((r) => ({ ...r, inn: Number(r.inn), out: Number(r.out) }));
}

/** W-14. Saldo akhir = saldo awal + kas masuk − kas keluar; hasil operasional tidak memuat modal. */
export function CashFlowPage() {
  const { orgId, orgCode } = useFinanceAccess();
  const [sessionId, setSessionId] = useState<string>('');
  const [state, setState] = useState<State>({ phase: 'loading' });

  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    if (!orgId) return;
    const isCurrent = beginRequest();
    const [s, f, funds] = await Promise.all([
      listCashSessions(orgId),
      cashFlowSummary(orgId, sessionId || null),
      listFundBalances(orgId),
    ]);
    if (!isCurrent()) return;
    if (!s.ok) return setState({ phase: 'error', message: s.message });
    if (!f.ok) return setState({ phase: 'error', message: f.message });
    if (!funds.ok) return setState({ phase: 'error', message: funds.message });
    setState({ phase: 'ready', sessions: s.sessions, flow: f.flow, funds: funds.funds });
  }, [orgId, sessionId, beginRequest]);

  // Ganti organisasi: jangan tampilkan data organisasi lama selama data baru dimuat.
  useEffect(() => {
    setState((s) => (s.phase === 'loading' ? s : { phase: 'loading' }));
    setSessionId('');
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Cash Flow" />;

  return (
    <div>
      <h1 className="mb-4 text-h1">
        Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>
      <FinanceTabs />
      {state.phase === 'loading' ? (
        <Skeleton className="h-48" />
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
      ) : (
        <>
          <label className="mb-4 flex items-center gap-2 text-body">
            Sesi kas
            <select
              className="h-10 rounded-sm border border-border-strong bg-surface px-3"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            >
              <option value="">Terbaru</option>
              {state.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatDateTimeWIB(s.opened_at)} {s.status === 'open' ? '(terbuka)' : ''}
                </option>
              ))}
            </select>
          </label>

          {state.flow === null ? (
            <p className="text-ink-muted">Belum ada sesi kas.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <MetricCard
                  label="Saldo awal"
                  value={rp(Number(state.flow.session.opening_balance))}
                />
                <MetricCard label="▲ Kas masuk" value={rp(state.flow.inflow.total)} />
                <MetricCard label="▼ Kas keluar" value={rp(state.flow.outflow.total)} />
                <MetricCard label="Saldo akhir" value={rp(state.flow.ending_balance)} />
              </div>
              <p className="mt-2 text-caption text-ink-muted">
                Saldo akhir = saldo awal + kas masuk − kas keluar.
              </p>

              <Card className="mt-6">
                <p className="text-caption text-ink-muted">Hasil operasional</p>
                <p className="tabular mt-1 text-display" data-testid="operating-result">
                  {rp(state.flow.operating_result)}
                </p>
                <p className="mt-1 text-caption text-ink-muted">
                  Penjualan bersih − pengeluaran bersih. Tidak termasuk modal awal, dana tambahan,
                  pemasukan lain, dan selisih kas.
                </p>
              </Card>

              <h2 className="mb-3 mt-6 text-h3">Rincian sesi</h2>
              <Table>
                <thead>
                  <tr>
                    <Th>Komponen</Th>
                    <Th className="text-right">Masuk</Th>
                    <Th className="text-right">Keluar</Th>
                  </tr>
                </thead>
                <tbody>
                  {buildFlowRows(state.flow).map((row) => (
                    <tr key={row.key}>
                      <Td>{row.label}</Td>
                      <Td className="tabular text-right">{rp(row.inn)}</Td>
                      <Td className="tabular text-right">{rp(row.out)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>

              {state.flow.session.status === 'closed' ? (
                <p className="mt-3 text-caption text-ink-muted">
                  Sesi ditutup: uang fisik {rp(Number(state.flow.session.counted_cash ?? 0))},
                  selisih {rp(Number(state.flow.session.difference ?? 0))}.
                </p>
              ) : null}
            </>
          )}

          <h2 className="mb-3 mt-6 text-h3">Saldo per sumber dana</h2>
          <Table>
            <thead>
              <tr>
                <Th>Sumber dana</Th>
                <Th>Jenis</Th>
                <Th className="text-right">Saldo</Th>
              </tr>
            </thead>
            <tbody>
              {state.funds.map((f) => (
                <tr key={f.fund_source_id}>
                  <Td>{f.name}</Td>
                  <Td>{FUND_TYPE_LABELS[f.source_type]}</Td>
                  <Td className="tabular text-right">{formatIDR(fundBalanceMinor(f))}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </div>
  );
}
