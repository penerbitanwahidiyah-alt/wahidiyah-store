import { can, canUseCombined, formatIDR } from '@wahidiyah/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Card, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { useLatestRequest } from '../../lib/useLatestRequest';
import { listSalesSessions, salesSessionReport } from '../../services/salesSessions';
import type { SalesSessionReport, SalesSessionRow } from '../../services/salesSessions';

const rp = (n: number) => formatIDR(priceToMinor(n));

function formatDuration(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} jam ${minutes % 60} menit` : `${minutes} menit`;
}

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'list'; sessions: SalesSessionRow[] }
  | { phase: 'report'; report: SalesSessionReport };

/** Laporan per sesi penjualan (izin report.view). Tanpa id: pilih sesi. */
export function SalesSessionReportPage() {
  const { id } = useParams();
  const { context, selectedOrgId: orgId } = useAuth();
  const navigate = useNavigate();
  const combined = !orgId && Boolean(context && canUseCombined(context));
  const allowedOrganizationIds = useMemo(
    () =>
      !context
        ? []
        : orgId
          ? [orgId]
          : combined
            ? context.memberships
                .filter((membership) => can(context, membership.organization_id, 'report.view'))
                .map((membership) => membership.organization_id)
            : [],
    [context, orgId, combined],
  );
  const [state, setState] = useState<State>({ phase: 'loading' });
  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    const isCurrent = beginRequest();
    setState({ phase: 'loading' });

    if (allowedOrganizationIds.length === 0) return;

    if (id) {
      const r = await salesSessionReport(id);

      if (!isCurrent()) return;

      if (!r.ok) {
        return setState({ phase: 'error', message: r.message });
      }

      const reportOrganizationId = r.report.session.organization_id;

      if (!allowedOrganizationIds.includes(reportOrganizationId)) {
        return navigate('/laporan/sesi-penjualan', { replace: true });
      }

      return setState({ phase: 'report', report: r.report });
    }

    const r = await listSalesSessions(allowedOrganizationIds);

    if (!isCurrent()) return;

    setState(
      r.ok ? { phase: 'list', sessions: r.sessions } : { phase: 'error', message: r.message },
    );
  }, [id, allowedOrganizationIds, navigate, beginRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <h1 className="mb-2 text-h1">Laporan Sesi Penjualan</h1>
      <p className="mb-4">
        {id ? (
          <Link to="/laporan/sesi-penjualan" className="underline">
            ← Semua sesi
          </Link>
        ) : (
          <Link to={combined ? '/keuangan/sesi-penjualan' : '/laporan'} className="underline">
            ← {combined ? 'Sesi Penjualan' : 'Laporan'}
          </Link>
        )}
      </p>
      {allowedOrganizationIds.length === 0 ? (
        <p className="text-ink-muted">
          Tidak ada organisasi dengan izin melihat laporan sesi penjualan.
        </p>
      ) : state.phase === 'loading' ? (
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
      ) : state.phase === 'list' ? (
        state.sessions.length === 0 ? (
          <p className="text-ink-muted">Belum ada sesi penjualan.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dibuka</Th>
                <Th>Ditutup</Th>
                <Th>Laporan</Th>
              </tr>
            </thead>
            <tbody>
              {state.sessions.map((s) => (
                <tr key={s.id}>
                  <Td>{formatDateTimeWIB(s.opened_at)}</Td>
                  <Td>{s.closed_at ? formatDateTimeWIB(s.closed_at) : 'Masih terbuka'}</Td>
                  <Td>
                    <Link to={`/laporan/sesi-penjualan/${s.id}`} className="underline">
                      Lihat laporan
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      ) : (
        <ReportView report={state.report} />
      )}
    </div>
  );
}

function ReportView({ report }: { report: SalesSessionReport }) {
  const { session: s, summary, transactions, cashiers } = report;
  const info: Array<[string, string]> = [
    ['ID sesi', s.id],
    ['Organisasi', `${s.organization_code} · ${s.organization_name}`],
    [
      'Sesi kas induk',
      `${s.cash_session_id} (dibuka ${formatDateTimeWIB(s.cash_session_opened_at)})`,
    ],
    ['Dibuka', formatDateTimeWIB(s.opened_at)],
    ['Ditutup', s.closed_at ? formatDateTimeWIB(s.closed_at) : '—'],
    ['Dibuka oleh', s.opened_by_name ?? '—'],
    ['Ditutup oleh', s.closed_by_name ?? '—'],
    ['Durasi', formatDuration(s.duration_seconds)],
    ['Status', s.status === 'open' ? 'Terbuka' : 'Tertutup'],
  ];
  const totals: Array<[string, string]> = [
    ['Penjualan bersih', rp(summary.net_sales)],
    ['Transaksi selesai', String(summary.tx_count)],
    ['Barang terjual', String(summary.items_sold)],
    ['Transaksi dibatalkan', `${summary.voided_count} (${rp(summary.voided_total)})`],
  ];
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <dl className="grid gap-x-4 gap-y-1 text-body sm:grid-cols-[max-content_1fr]">
          {info.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="tabular break-all">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {totals.map(([k, v]) => (
          <Card key={k}>
            <p className="text-caption text-ink-muted">{k}</p>
            <p className="tabular text-h3" data-testid={k}>
              {v}
            </p>
          </Card>
        ))}
      </div>
      <p className="text-caption text-ink-muted">
        Pembatalan tidak dihitung dalam penjualan bersih. Retur sebagian belum didukung sistem.
      </p>

      <section>
        <h2 className="mb-2 text-h3">Per kasir</h2>
        {cashiers.length === 0 ? (
          <p className="text-ink-muted">Tidak ada data.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Kasir</Th>
                <Th className="text-right">Transaksi</Th>
                <Th className="text-right">Penjualan</Th>
              </tr>
            </thead>
            <tbody>
              {cashiers.map((c) => (
                <tr key={c.cashier_id}>
                  <Td>{c.cashier_name}</Td>
                  <Td className="tabular text-right">{c.tx_count}</Td>
                  <Td className="tabular text-right">{rp(c.total)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-h3">Transaksi</h2>
        {transactions.length === 0 ? (
          <p className="text-ink-muted">Belum ada transaksi pada sesi ini.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Waktu</Th>
                <Th>Kasir</Th>
                <Th>Status</Th>
                <Th className="text-right">Total</Th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id}>
                  <Td>
                    <Link to={`/transaksi/${t.id}`} className="underline">
                      {t.receipt_no}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(t.created_at)}</Td>
                  <Td>{t.cashier_name ?? '—'}</Td>
                  <Td>
                    <Badge tone={t.status === 'completed' ? 'success' : 'danger'}>
                      {t.status === 'completed' ? 'Selesai' : 'Dibatalkan'}
                    </Badge>
                  </Td>
                  <Td className="tabular text-right">{rp(t.total_amount)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}
