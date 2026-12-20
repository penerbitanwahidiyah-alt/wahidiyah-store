import { formatIDR } from '@wahidiyah/shared';
import { CircleCheck, CircleOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { useLatestRequest } from '../../lib/useLatestRequest';
import { listFundBalances } from '../../services/finance';
import type { FundBalance } from '../../services/finance';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { FUND_TYPE_LABELS, fundBalanceMinor, fundScopeLabel } from './logic';
import { useFinanceAccess } from './useFinanceAccess';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; funds: FundBalance[] };

/** Saldo setiap sumber dana dipisah (FUND-6). Dana bersama berlaku lintas organisasi. */
export function FundsPage() {
  const { orgId, orgCode } = useFinanceAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });

  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    if (!orgId) return;
    const isCurrent = beginRequest();
    const res = await listFundBalances(orgId);
    if (!isCurrent()) return;
    setState(
      res.ok ? { phase: 'ready', funds: res.funds } : { phase: 'error', message: res.message },
    );
  }, [orgId, beginRequest]);

  // Ganti organisasi: jangan tampilkan data organisasi lama selama data baru dimuat.
  useEffect(() => {
    setState((s) => (s.phase === 'loading' ? s : { phase: 'loading' }));
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Sumber Dana" />;

  return (
    <div>
      <h1 className="mb-4 text-h1">
        Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>
      <FinanceTabs />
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
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Sumber dana</Th>
              <Th>Jenis</Th>
              <Th>Cakupan</Th>
              <Th className="text-right">Saldo</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {state.funds.map((f) => (
              <tr key={f.fund_source_id}>
                <Td className="font-medium">{f.name}</Td>
                <Td>{FUND_TYPE_LABELS[f.source_type]}</Td>
                <Td>{fundScopeLabel(f)}</Td>
                <Td className="tabular text-right">
                  {f.balance === null ? '—' : formatIDR(fundBalanceMinor(f))}
                </Td>
                <Td>
                  {f.is_active ? (
                    <Badge tone="success" icon={CircleCheck}>
                      Aktif
                    </Badge>
                  ) : (
                    <Badge tone="neutral" icon={CircleOff}>
                      Nonaktif
                    </Badge>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
