import { formatIDR, toDecimalString } from '@wahidiyah/shared';
import { CircleCheck, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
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
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { can } from '@wahidiyah/shared';
import { useAuth } from '../../app/auth/AuthContext';
import {
  cashFlowSummary,
  closeCashSession,
  currentSessionStatus,
  listCashSessions,
  openCashSession,
  submitCashCount,
} from '../../services/finance';
import type { CashFlow, CashSessionRow } from '../../services/finance';
import { differenceLabel } from './difference';
import { FinanceTabs, NeedOrganization } from './FinanceTabs';
import { showToast } from '../../lib/toast';
import { useLatestRequest } from '../../lib/useLatestRequest';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; sessions: CashSessionRow[]; flow: CashFlow | null };

/** W-14b. Buka dan tutup kas hanya Super Admin; uang fisik diinput petugas berizin cash.count (A-1). */
export function SessionPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;
  const isSuperAdmin = context?.profile.role === 'super_admin';
  const canCount = Boolean(context && orgId && (isSuperAdmin || can(context, orgId, 'cash.count')));

  const [state, setState] = useState<State>({ phase: 'loading' });
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [salesOpen, setSalesOpen] = useState(false);

  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    if (!orgId) return;
    const isCurrent = beginRequest();
    const [s, f, st] = await Promise.all([
      listCashSessions(orgId),
      cashFlowSummary(orgId, null),
      currentSessionStatus(orgId),
    ]);
    if (!isCurrent()) return;
    if (!s.ok) return setState({ phase: 'error', message: s.message });
    if (!f.ok) return setState({ phase: 'error', message: f.message });
    setState({ phase: 'ready', sessions: s.sessions, flow: f.flow });
    // Hanya petunjuk tampilan; database tetap menolak tutup kas selama sesi penjualan aktif.
    setSalesOpen(st.ok && Boolean(st.salesSessionId));
    const open = s.sessions.find((x) => x.status === 'open');
    setCounted(open?.counted_cash != null ? priceToMinor(open.counted_cash) : 0);
  }, [orgId, beginRequest]);

  // Ganti organisasi: jangan tampilkan data organisasi lama selama data baru dimuat.
  useEffect(() => {
    setState((s) => (s.phase === 'loading' ? s : { phase: 'loading' }));
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) return <NeedOrganization title="Sesi Kas" />;

  const open =
    state.phase === 'ready' ? state.sessions.find((s) => s.status === 'open') : undefined;
  const systemMinor =
    open && state.phase === 'ready' && state.flow ? priceToMinor(state.flow.ending_balance) : 0;
  const hasCount = open?.counted_cash != null;
  const diff = counted - systemMinor;

  async function act(
    fn: () => Promise<{ ok: true } | { ok: false; message: string }>,
    okMessage: string,
  ) {
    if (busy) return false;
    setBusy(true);
    setError(undefined);
    const res = await fn();
    setBusy(false);
    if (res.ok) {
      showToast('success', okMessage);
      void load();
      return true;
    }
    setError(res.message);
    return false;
  }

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
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge tone="success" icon={CircleCheck}>
                    Kas Terbuka
                  </Badge>
                  <span className="text-caption text-ink-muted">
                    sejak {formatDateTimeWIB(open.opened_at)} · saldo awal{' '}
                    {formatIDR(priceToMinor(open.opening_balance))}
                  </span>
                </div>
                <p className="tabular text-body-lg">
                  Saldo sistem:{' '}
                  <strong data-testid="system-balance">{formatIDR(systemMinor)}</strong>
                </p>
                {canCount ? (
                  <form
                    className="flex flex-wrap items-end gap-3"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      void act(
                        () => submitCashCount(open.id, toDecimalString(counted)),
                        'Uang fisik disimpan.',
                      );
                    }}
                  >
                    <MoneyInput
                      label="Uang fisik (hasil hitung)"
                      value={counted}
                      onChange={setCounted}
                    />
                    <Button type="submit" loading={busy}>
                      Simpan hitungan
                    </Button>
                  </form>
                ) : null}
                {hasCount ? (
                  <p className="tabular text-body" data-testid="difference">
                    Selisih: <strong>{differenceLabel(diff).text}</strong>
                  </p>
                ) : (
                  <p className="text-caption text-ink-muted">Uang fisik belum diinput.</p>
                )}
                {isSuperAdmin ? (
                  <div>
                    {salesOpen ? (
                      <p className="mb-2 text-caption text-warning">
                        Sesi penjualan masih terbuka.{' '}
                        <Link to="/keuangan/sesi-penjualan" className="underline">
                          Tutup sesi penjualan
                        </Link>{' '}
                        sebelum menutup kas.
                      </p>
                    ) : null}
                    <Button
                      variant="destructive"
                      disabled={!hasCount || salesOpen}
                      onClick={() => setConfirming(true)}
                    >
                      Mulai Tutup Kas
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Badge tone="warning" icon={Lock}>
                    Kas Tertutup
                  </Badge>
                  <span className="text-caption text-ink-muted">
                    Pencatatan keuangan dan penjualan ditolak sampai kas dibuka.
                  </span>
                </div>
                {isSuperAdmin ? (
                  <Button
                    loading={busy}
                    onClick={() => void act(() => openCashSession(orgId), 'Kas dibuka.')}
                  >
                    Buka Kas
                  </Button>
                ) : null}
              </div>
            )}
          </Card>

          <h2 className="mb-3 text-h3">Riwayat sesi</h2>
          {state.sessions.length === 0 ? (
            <p className="text-ink-muted">Belum ada sesi kas.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Dibuka</Th>
                  <Th>Ditutup</Th>
                  <Th className="text-right">Saldo awal</Th>
                  <Th className="text-right">Saldo sistem</Th>
                  <Th className="text-right">Uang fisik</Th>
                  <Th>Selisih</Th>
                  <Th>Oleh</Th>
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
                    <Td className="tabular text-right">
                      {formatIDR(priceToMinor(s.opening_balance))}
                    </Td>
                    <Td className="tabular text-right">
                      {s.system_balance_at_close != null
                        ? formatIDR(priceToMinor(s.system_balance_at_close))
                        : '—'}
                    </Td>
                    <Td className="tabular text-right">
                      {s.counted_cash != null ? formatIDR(priceToMinor(s.counted_cash)) : '—'}
                    </Td>
                    <Td>
                      {s.difference != null
                        ? differenceLabel(priceToMinor(s.difference)).text
                        : '—'}
                    </Td>
                    <Td className="text-caption">
                      {s.closed_by_name
                        ? `Ditutup: ${s.closed_by_name}`
                        : s.counted_by_name
                          ? `Dihitung: ${s.counted_by_name}`
                          : '—'}
                    </Td>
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
          title="Konfirmasi tutup kas"
          onClose={() => setConfirming(false)}
          dismissible={false}
        >
          <div className="flex flex-col gap-3">
            <dl className="tabular grid grid-cols-2 gap-1 text-body">
              <dt>Saldo sistem</dt>
              <dd className="text-right">{formatIDR(systemMinor)}</dd>
              <dt>Uang fisik</dt>
              <dd className="text-right">{formatIDR(counted)}</dd>
              <dt>Selisih</dt>
              <dd className="text-right font-bold" data-testid="confirm-difference">
                {differenceLabel(diff).text}
              </dd>
            </dl>
            <p className="text-caption text-ink-muted">
              Setelah ditutup, kas tidak dapat diubah. Selisih dicatat sebagai penyesuaian terpisah
              dari modal dan penjualan; koreksi lewat adjustment baru.
            </p>
            <Input
              label="Catatan (opsional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Batal
              </Button>
              <Button
                variant="destructive"
                loading={busy}
                onClick={async () => {
                  const ok = await act(
                    () => closeCashSession(open.id, note.trim() || null),
                    'Kas ditutup.',
                  );
                  if (ok) setConfirming(false);
                }}
              >
                Tutup Kas
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
