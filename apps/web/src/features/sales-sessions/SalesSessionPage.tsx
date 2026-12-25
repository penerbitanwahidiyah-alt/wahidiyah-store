
import { can, canUseCombined } from '@wahidiyah/shared';
import { CircleCheck, Lock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Skeleton,
  Table,
  Td,
  Th,
} from '../../components/ui';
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

type OrganizationSessionStatus = {
  organizationId: string;
  cashOpenedAt: string | null;
  cashOpen: boolean;
};

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | {
      phase: 'ready';
      sessions: SalesSessionRow[];
      organizationStatuses: OrganizationSessionStatus[];
    };

/** Sesi penjualan: mode gabungan hanya-baca, mode organisasi tetap dapat dikelola Super Admin. */
export function SalesSessionPage() {
  const { context, selectedOrgId: orgId } = useAuth();

  const isSuperAdmin = context?.profile.role === 'super_admin';
  const combined = !orgId && Boolean(context && canUseCombined(context));

  // Daftar organisasi yang boleh ditampilkan.
  const organizations = useMemo(
    () =>
      (context?.memberships ?? []).filter((membership) =>
        orgId
          ? membership.organization_id === orgId
          : combined &&
            (isSuperAdmin ||
              can(context!, membership.organization_id, 'finance.view') ||
              can(context!, membership.organization_id, 'finance.record')),
      ),
    [context, orgId, combined, isSuperAdmin],
  );

  const orgCode =
    !combined && organizations.length === 1
      ? organizations[0]?.code
      : undefined;

  const [state, setState] = useState<State>({ phase: 'loading' });
  const [confirming, setConfirming] = useState(false);
  const [closingSession, setClosingSession] =
    useState<SalesSessionRow | null>(null);
  const [unsynced, setUnsynced] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const beginRequest = useLatestRequest();

  // Memuat riwayat dan status kas setiap organisasi.
  const load = useCallback(async () => {
    if (!context || organizations.length === 0) return;

    const isCurrent = beginRequest();

    const [list, statusResults] = await Promise.all([
      listSalesSessions(
        organizations.map((membership) => membership.organization_id),
      ),
      Promise.all(
        organizations.map(async (membership) => ({
          organizationId: membership.organization_id,
          result: await currentSessionStatus(membership.organization_id),
        })),
      ),
    ]);

    if (!isCurrent()) return;

    if (!list.ok) {
      setState({ phase: 'error', message: list.message });
      return;
    }

    const failedStatus = statusResults.find(
      (item) => !item.result.ok,
    );

    if (failedStatus && !failedStatus.result.ok) {
      setState({
        phase: 'error',
        message: failedStatus.result.message,
      });
      return;
    }

    setState({
      phase: 'ready',
      sessions: list.sessions,
      organizationStatuses: statusResults.map((item) => ({
        organizationId: item.organizationId,
        cashOpen:
          item.result.ok && item.result.status === 'open',
        cashOpenedAt:
          item.result.ok ? item.result.openedAt : null,
      })),
    });
  }, [context, organizations, beginRequest]);

  useEffect(() => {
    setState({ phase: 'loading' });
    setConfirming(false);
    setClosingSession(null);
    setError(undefined);
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Menjalankan aksi buka atau tutup sesi.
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
    setClosingSession(null);

    if (res.ok) {
      showToast('success', okMessage);
    } else {
      setError(res.message);
    }

    void load();
  }

  async function startClose(session: SalesSessionRow) {
    const summary = await getSyncQueueSummary().catch(() => null);

    setUnsynced(summary?.totalUnsynced ?? 0);
    setClosingSession(session);
    setConfirming(true);
  }

  const getOrganization = (organizationId: string) =>
    organizations.find(
      (membership) => membership.organization_id === organizationId,
    );

  const getStatus = (organizationId: string) =>
    state.phase === 'ready'
      ? state.organizationStatuses.find(
          (item) => item.organizationId === organizationId,
        )
      : undefined;

  const getOpenSession = (organizationId: string) =>
    state.phase === 'ready'
      ? state.sessions.find(
          (session) =>
            session.organization_id === organizationId &&
            session.status === 'open',
        )
      : undefined;

  const reportLink = (id: string, organizationId: string) =>
    context && can(context, organizationId, 'report.view') ? (
      <Link
        to={`/laporan/sesi-penjualan/${id}`}
        className="underline"
      >
        Lihat laporan
      </Link>
    ) : null;

  if (!context || organizations.length === 0) {
    return <NeedOrganization title="Sesi Penjualan" />;
  }

  const singleOrganizationId = organizations[0]?.organization_id;
  const singleStatus = orgId ? getStatus(orgId) : undefined;
  const singleOpen = orgId ? getOpenSession(orgId) : undefined;

  return (
    <div>
      <h1 className="mb-4 text-h1">
        Keuangan
        {combined ? (
          <span className="text-ink-muted"> · Gabungan</span>
        ) : orgCode ? (
          <span className="text-ink-muted"> · {orgCode}</span>
        ) : null}
      </h1>

      <FinanceTabs />

      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-md bg-danger-soft px-4 py-2 text-danger"
        >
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
          <Button
            variant="secondary"
            onClick={() => void load()}
          >
            Coba lagi
          </Button>
        </div>
      ) : (
        <>
          {/* MODE GABUNGAN: status setiap organisasi, tanpa aksi buka/tutup. */}
          {combined ? (
            <div className="mb-6 grid gap-4">
              {organizations.map((organization) => {
                const organizationId = organization.organization_id;
                const status = getStatus(organizationId);
                const open = getOpenSession(organizationId);

                return (
                  <Card key={organizationId}>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-h3">
                          {organization.name}
                        </h2>
                        <p className="text-caption text-ink-muted">
                          {organization.code}
                        </p>
                      </div>

                      {open ? (
                        <Badge tone="success" icon={CircleCheck}>
                          Sesi Penjualan Terbuka
                        </Badge>
                      ) : (
                        <Badge tone="warning" icon={Lock}>
                          Sesi Penjualan Tertutup
                        </Badge>
                      )}
                    </div>

                    {open ? (
                      <div className="flex flex-col gap-2">
                        <dl className="grid gap-x-4 gap-y-1 text-body sm:grid-cols-[max-content_1fr]">
                          <dt className="text-ink-muted">ID sesi</dt>
                          <dd className="break-all tabular">
                            {open.id}
                          </dd>

                          <dt className="text-ink-muted">
                            Sesi kas induk
                          </dt>
                          <dd className="break-all tabular">
                            {open.cash_session_id}
                            {status?.cashOpenedAt
                              ? ` (dibuka ${formatDateTimeWIB(status.cashOpenedAt)})`
                              : ''}
                          </dd>

                          <dt className="text-ink-muted">Dibuka</dt>
                          <dd>
                            {formatDateTimeWIB(open.opened_at)}
                          </dd>

                          <dt className="text-ink-muted">
                            Dibuka oleh
                          </dt>
                          <dd>{open.opened_by_name ?? '—'}</dd>
                        </dl>

                        {reportLink(open.id, organizationId)}
                      </div>
                    ) : (
                      <p className="text-caption text-ink-muted">
                        {status?.cashOpen
                          ? 'Penjualan ditolak sampai sesi penjualan dibuka.'
                          : 'Kas belum dibuka. Buka kas terlebih dahulu di Sesi Kas.'}
                      </p>
                    )}
                  </Card>
                );
              })}
            </div>
          ) : (
            /* MODE SATU ORGANISASI: pertahankan aksi yang sudah ada. */
            <Card className="mb-6">
              {singleOpen ? (
                <div className="flex flex-col gap-3">
                  <div>
                    <Badge tone="success" icon={CircleCheck}>
                      Sesi Penjualan Terbuka
                    </Badge>
                  </div>

                  <dl className="grid gap-x-4 gap-y-1 text-body sm:grid-cols-[max-content_1fr]">
                    <dt className="text-ink-muted">ID sesi</dt>
                    <dd className="break-all tabular">
                      {singleOpen.id}
                    </dd>

                    <dt className="text-ink-muted">Sesi kas induk</dt>
                    <dd className="break-all tabular">
                      {singleOpen.cash_session_id}
                      {singleStatus?.cashOpenedAt
                        ? ` (dibuka ${formatDateTimeWIB(singleStatus.cashOpenedAt)})`
                        : ''}
                    </dd>

                    <dt className="text-ink-muted">Dibuka</dt>
                    <dd>
                      {formatDateTimeWIB(singleOpen.opened_at)}
                    </dd>

                    <dt className="text-ink-muted">Dibuka oleh</dt>
                    <dd>{singleOpen.opened_by_name ?? '—'}</dd>
                  </dl>

                  <div className="flex flex-wrap items-center gap-4">
                    {isSuperAdmin ? (
                      <Button
                        variant="destructive"
                        loading={busy}
                        onClick={() => void startClose(singleOpen)}
                      >
                        Tutup Sesi Penjualan
                      </Button>
                    ) : null}
                    {singleOrganizationId
                      ? reportLink(singleOpen.id, singleOrganizationId)
                      : null}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="warning" icon={Lock}>
                      Sesi Penjualan Tertutup
                    </Badge>

                    <span className="text-caption text-ink-muted">
                      {singleStatus?.cashOpen
                        ? 'Penjualan ditolak sampai sesi penjualan dibuka.'
                        : 'Kas belum dibuka. Buka kas dulu di Sesi Kas.'}
                    </span>
                  </div>

                  {isSuperAdmin ? (
                    <Button
                      loading={busy}
                      disabled={!singleStatus?.cashOpen}
                      onClick={() => {
                        if (!orgId) return;

                        void act(
                          () => openSalesSession(orgId),
                          'Sesi penjualan dibuka.',
                        );
                      }}
                    >
                      Buka Sesi Penjualan
                    </Button>
                  ) : null}
                </div>
              )}
            </Card>
          )}

          {/* RIWAYAT SESI */}
          <h2 className="mb-3 text-h3">
            Riwayat sesi penjualan
          </h2>

          {state.sessions.length === 0 ? (
            <p className="text-ink-muted">
              Belum ada sesi penjualan.
            </p>
          ) : (
            <Table>
              <thead>
                <tr>
                  {combined ? <Th>Organisasi</Th> : null}
                  <Th>Dibuka</Th>
                  <Th>Ditutup</Th>
                  <Th>Dibuka oleh</Th>
                  <Th>Ditutup oleh</Th>
                  <Th>Laporan</Th>
                </tr>
              </thead>

              <tbody>
                {state.sessions.map((session) => {
                  const organization = getOrganization(
                    session.organization_id,
                  );

                  return (
                    <tr key={session.id}>
                      {combined ? (
                        <Td>
                          <div>{organization?.name ?? '—'}</div>
                          <div className="text-caption text-ink-muted">
                            {organization?.code ?? '—'}
                          </div>
                        </Td>
                      ) : null}

                      <Td className="whitespace-nowrap">
                        {formatDateTimeWIB(session.opened_at)}
                      </Td>

                      <Td className="whitespace-nowrap">
                        {session.closed_at ? (
                          formatDateTimeWIB(session.closed_at)
                        ) : (
                          <Badge tone="success">Terbuka</Badge>
                        )}
                      </Td>

                      <Td>{session.opened_by_name ?? '—'}</Td>
                      <Td>{session.closed_by_name ?? '—'}</Td>

                      <Td>
                        {reportLink(
                          session.id,
                          session.organization_id,
                        ) ?? '—'}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </>
      )}

      {/* DIALOG PENUTUPAN SESI: hanya sesi yang dipilih. */}
      {confirming && closingSession ? (
        <Dialog
          open
          title="Konfirmasi tutup sesi penjualan"
          onClose={() => {
            setConfirming(false);
            setClosingSession(null);
          }}
          dismissible={false}
        >
          <div className="flex flex-col gap-3">
            <p className="text-body">
              Setelah ditutup, sesi tidak dapat dibuka lagi. Kas tetap terbuka.
            </p>

            <p className="text-caption text-warning">
              Penjualan offline yang belum tersinkron dari sesi ini akan
              DITOLAK. Pastikan semua perangkat kasir sudah online dan
              tersinkron.
            </p>

            {unsynced > 0 ? (
              <p
                role="alert"
                className="rounded-md bg-danger-soft p-2 text-caption text-danger"
              >
                Perangkat ini masih punya {unsynced} transaksi belum tersinkron.
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirming(false);
                  setClosingSession(null);
                }}
              >
                Batal
              </Button>

              <Button
                variant="destructive"
                loading={busy}
                onClick={() =>
                  void act(
                    () => closeSalesSession(closingSession.id),
                    'Sesi penjualan ditutup.',
                  )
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
