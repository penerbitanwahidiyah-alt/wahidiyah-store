import { formatIDR } from '@wahidiyah/shared';
import { CircleCheck, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Skeleton } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { currentSessionStatus, listFundBalances, openCashSession } from '../../services/finance';
import type { FundBalance } from '../../services/finance';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { FUND_TYPE_LABELS, fundBalanceMinor } from './logic';
import { useFinanceAccess } from './useFinanceAccess';
import { showToast } from '../../lib/toast';
import { useLatestRequest } from '../../lib/useLatestRequest';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | {
      phase: 'ready';
      funds: FundBalance[];
      session: { status: 'open' | 'closed'; openedAt: string | null };
    };

/** Ringkasan keuangan: status sesi kas dan saldo per sumber dana. Modal tidak dihitung sebagai pendapatan. */
export function FinanceOverviewPage() {
  const { orgId, orgCode, isSuperAdmin } = useFinanceAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string>();

  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    if (!orgId) return;
    const isCurrent = beginRequest();
    const [f, s] = await Promise.all([listFundBalances(orgId), currentSessionStatus(orgId)]);
    if (!isCurrent()) return;
    if (!f.ok) return setState({ phase: 'error', message: f.message });
    if (!s.ok) return setState({ phase: 'error', message: s.message });
    setState({
      phase: 'ready',
      funds: f.funds,
      session: { status: s.status, openedAt: s.openedAt },
    });
  }, [orgId, beginRequest]);

  // Ganti organisasi: jangan tampilkan data organisasi lama selama data baru dimuat.
  useEffect(() => {
    setState((s) => (s.phase === 'loading' ? s : { phase: 'loading' }));
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Keuangan" />;

  async function open() {
    if (opening || !orgId) return;
    setOpening(true);
    setError(undefined);
    const res = await openCashSession(orgId);
    setOpening(false);
    if (res.ok) {
      showToast('success', 'Kas dibuka.');
      void load();
    } else setError(res.message);
  }

  const group = (funds: FundBalance[], shared: boolean) =>
    funds.filter((f) => (f.organization_id === null) === shared);

  return (
    <div>
      <h1 className="mb-4 text-h1">
        Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>
      <FinanceTabs />

      {state.phase === 'loading' ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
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
          <Card className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-caption text-ink-muted">Sesi kas</p>
              {state.session.status === 'open' ? (
                <div className="mt-1 flex items-center gap-2">
                  <Badge tone="success" icon={CircleCheck}>
                    Kas Terbuka
                  </Badge>
                  {state.session.openedAt ? (
                    <span className="text-caption text-ink-muted">
                      sejak {formatDateTimeWIB(state.session.openedAt)}
                    </span>
                  ) : null}
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-2">
                  <Badge tone="warning" icon={Lock}>
                    Kas Tertutup
                  </Badge>
                  <span className="text-caption text-ink-muted">
                    Pencatatan keuangan dan penjualan ditolak sampai kas dibuka.
                  </span>
                </div>
              )}
              {error ? (
                <p role="alert" className="mt-2 text-caption text-danger">
                  {error}
                </p>
              ) : null}
            </div>
            {state.session.status === 'closed' && isSuperAdmin ? (
              <Button loading={opening} onClick={() => void open()}>
                Buka Kas
              </Button>
            ) : null}
          </Card>

          {[
            { title: `Sumber dana ${orgCode ?? 'organisasi'}`, funds: group(state.funds, false) },
            { title: 'Sumber dana bersama', funds: group(state.funds, true) },
          ].map((section) =>
            section.funds.length === 0 ? null : (
              <section key={section.title} className="mb-6">
                <h2 className="mb-3 text-h3">{section.title}</h2>
                <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
                  {section.funds.map((f) => (
                    <Card key={f.fund_source_id}>
                      <p className="text-caption text-ink-muted">
                        {FUND_TYPE_LABELS[f.source_type]}
                        {f.source_type === 'cash_variance' ? ' (sistem)' : ''}
                      </p>
                      <p className="tabular mt-1 text-h2">
                        {f.balance === null ? '—' : formatIDR(fundBalanceMinor(f))}
                      </p>
                      <p className="mt-1 text-caption text-ink-muted">{f.name}</p>
                    </Card>
                  ))}
                </div>
              </section>
            ),
          )}
          <p className="text-caption text-ink-muted">
            Modal awal dan dana tambahan bukan pendapatan; pendapatan hanya berasal dari penjualan.
          </p>
        </>
      )}
    </div>
  );
}
