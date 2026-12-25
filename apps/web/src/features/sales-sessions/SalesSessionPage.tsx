import { can } from '@wahidiyah/shared';
import { CircleCheck, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Card, Dialog, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { showToast } from '../../lib/toast';
import { useLatestRequest } from '../../lib/useLatestRequest';
import { getSyncQueueSummary } from '../../offline/posStore';
import { currentSessionStatus } from '../../services/finance';
import {
  closeSalesSession,
  listSalesSessions,
  openSalesSession,
} from '../../services/salesSessions';
import type { SalesSessionRow } from '../../services/salesSessions';
import { FinanceTabs, NeedOrganization } from '../finance/FinanceTabs';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; sessions: SalesSessionRow[]; cashOpenedAt: string | null; cashOpen: boolean };

/** Buka dan tutup sesi penjualan hanya Super Admin; riwayat mengikuti izin lihat keuangan. */
export function SalesSessionPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;
  const isSuperAdmin = context?.profile.role === 'super_admin';
  const canReport = Boolean(context && orgId && can(context, orgId, 'report.view'));

  const [state, setState] = useState<State>({ phase: 'loading' });
  const [confirming, setConfirming] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    if (!orgId) return;
    const isCurrent = beginRequest();
    const [list, status] = await Promise.all([
      listSalesSessions(orgId),
      currentSessionStatus(orgId),
    ]);
    if (!isCurrent()) return;
    if (!list.ok) return setState({ phase: 'error', message: list.message });
    if (!status.ok) return setState({ phase: 'error', message: status.message });
    setState({
      phase: 'ready',
      sessions: list.sessions,
      cashOpen: status.status === 'open',
      cashOpenedAt: status.openedAt,
    });
  }, [orgId, beginRequest]);

  // Ganti organisasi: jangan tampilkan data organisasi lama selama data baru dimuat.
  useEffect(() => {
    setState((s) => (s.phase === 'loading' ? s : { phase: 'loading' }));
    setConfirming(false);
    setError(undefined);
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Sesi Penjualan" />;

  const open =
    state.phase === 'ready' ? state.sessions.find((s) => s.status === 'open') : undefined;

  async function act(
    fn: () => Promise<{ ok: true } | { ok: false; message: string }>,
    okMessage: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const res = await fn();
    setBusy(false);
    setConfirming(false);
    if (res.ok) showToast('success', okMessage);
    else setError(res.message);
    void load();
  }

  async function startClose() {
    // Hanya antrean di perangkat ini yang dapat diketahui; perangkat lain harus dicek manual.
    const summary = await getSyncQueueSummary().catch(() => null);
    setUnsynced(summary?.totalUnsynced ?? 0);
    setConfirming(true);
  }

  const reportLink = (id: string) =>
    canReport ? (
      <Link to={`/laporan/sesi-penjualan/${id}`} className="underline">
        Lihat laporan
      </Link>
    ) : null;

  return (
    <div>
      <h1 className="mb-4 text-h1">
        Keuangan {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>
      <FinanceTabs />
      {error ? (
        <p role="alert" className="mb-4 rounded-md bg-danger-soft px-4 py-2 text-danger">
          {error}
        </p>
      ) : null}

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
          <Card className="mb-6">
            {open ? (
              <div className="flex flex-col gap-3">
                <div>
                  <Badge tone="success" icon={CircleCheck}>
                    Sesi Penjualan Terbuka
                  </Badge>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-body sm:grid-cols-[max-content_1fr]">
                  <dt className="text-ink-muted">ID sesi</dt>
                  <dd className="tabular break-all">{open.id}</dd>
                  <dt className="text-ink-muted">Sesi kas induk</dt>
                  <dd className="tabular break-all">
                    {open.cash_session_id}
                    {state.cashOpenedAt ? ` (dibuka ${formatDateTimeWIB(state.cashOpenedAt)})` : ''}
                  </dd>
                  <dt className="text-ink-muted">Dibuka</dt>
                  <dd>{formatDateTimeWIB(open.opened_at)}</dd>
                  <dt className="text-ink-muted">Dibuka oleh</dt>
                  <dd>{open.opened_by_name ?? '—'}</dd>
                </dl>
                <div className="flex flex-wrap items-center gap-4">
                  {isSuperAdmin ? (
                    <Button variant="destructive" loading={busy} onClick={() => void startClose()}>
                      Tutup Sesi Penjualan
                    </Button>
                  ) : null}
                  {reportLink(open.id)}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning" icon={Lock}>
                    Sesi Penjualan Tertutup
                  </Badge>
                  <span className="text-caption text-ink-muted">
                    {state.cashOpen
                      ? 'Penjualan ditolak sampai sesi penjualan dibuka.'
                      : 'Kas belum dibuka. Buka kas dulu di Sesi Kas.'}
                  </span>
                </div>
                {isSuperAdmin ? (
                  <Button
                    loading={busy}
                    disabled={!state.cashOpen}
                    onClick={() =>
                      void act(() => openSalesSession(orgId), 'Sesi penjualan dibuka.')
                    }
                  >
                    Buka Sesi Penjualan
                  </Button>
                ) : null}
              </div>
            )}
          </Card>

          <h2 className="mb-3 text-h3">Riwayat sesi penjualan</h2>
          {state.sessions.length === 0 ? (
            <p className="text-ink-muted">Belum ada sesi penjualan.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Dibuka</Th>
                  <Th>Ditutup</Th>
                  <Th>Dibuka oleh</Th>
                  <Th>Ditutup oleh</Th>
                  <Th>Laporan</Th>
                </tr>
              </thead>
              <tbody>
                {state.sessions.map((s) => (
                  <tr key={s.id}>
                    <Td className="whitespace-nowrap">{formatDateTimeWIB(s.opened_at)}</Td>
                    <Td className="whitespace-nowrap">
                      {s.closed_at ? (
                        formatDateTimeWIB(s.closed_at)
                      ) : (
                        <Badge tone="success">Terbuka</Badge>
                      )}
                    </Td>
                    <Td>{s.opened_by_name ?? '—'}</Td>
                    <Td>{s.closed_by_name ?? '—'}</Td>
                    <Td>{reportLink(s.id) ?? '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}

      {confirming && open ? (
        <Dialog
          open
          title="Konfirmasi tutup sesi penjualan"
          onClose={() => setConfirming(false)}
          dismissible={false}
        >
          <div className="flex flex-col gap-3">
            <p className="text-body">
              Setelah ditutup, sesi tidak dapat dibuka lagi. Kas tetap terbuka.
            </p>
            <p className="text-caption text-warning">
              Penjualan offline yang belum tersinkron dari sesi ini akan DITOLAK. Pastikan semua
              perangkat kasir sudah online dan tersinkron.
            </p>
            {unsynced > 0 ? (
              <p role="alert" className="rounded-md bg-danger-soft p-2 text-caption text-danger">
                Perangkat ini masih punya {unsynced} transaksi belum tersinkron.
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Batal
              </Button>
              <Button
                variant="destructive"
                loading={busy}
                onClick={() =>
                  void act(() => closeSalesSession(open.id), 'Sesi penjualan ditutup.')
                }
              >
                Ya, Tutup Sesi
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
