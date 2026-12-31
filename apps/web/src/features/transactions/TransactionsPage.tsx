import { GENDERS, GENDER_LABELS, formatIDR, isSuperAdmin } from '@wahidiyah/shared';
import type { Gender } from '@wahidiyah/shared';
import { CircleAlert, CircleCheck, Clock, CloudOff, TriangleAlert, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Card, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { useLatestRequest } from '../../lib/useLatestRequest';
import { listLocalTransactions } from '../../offline/posStore';
import type { LocalSaleTransaction, SyncStatus } from '../../offline/types';
import { wibRangeToIso } from '../inventory/logic';
import { listTransactions } from '../../services/pos';
import type { TransactionRow } from '../../services/pos';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: TransactionRow[]; hasMore: boolean; offlineFallback?: boolean };

function syncStatusBadge(status: SyncStatus) {
  switch (status) {
    case 'synced':
      return (
        <Badge tone="success" icon={CircleCheck}>
          Tersinkron
        </Badge>
      );
    case 'syncing':
      return (
        <Badge tone="info" icon={Clock}>
          Menyinkronkan
        </Badge>
      );
    case 'conflict':
      return (
        <Badge tone="danger" icon={TriangleAlert}>
          Konflik data
        </Badge>
      );
    case 'failed':
      return (
        <Badge tone="danger" icon={CircleAlert}>
          Gagal sinkron
        </Badge>
      );
    case 'auth_required':
      return (
        <Badge tone="warning" icon={CircleAlert}>
          Perlu masuk ulang
        </Badge>
      );
    default:
      return (
        <Badge tone="warning" icon={Clock}>
          Menunggu sinkronisasi
        </Badge>
      );
  }
}

const SEARCH_DEBOUNCE_MS = 300;

/**
 * W-09. Riwayat penjualan; pembatalan tampil sebagai status, plus antrean lokal offline.
 * Dipasang ulang saat berpindah antara mode Gabungan dan satu organisasi agar filter tidak terbawa.
 */
export function TransactionsPage() {
  const { selectedOrgId } = useAuth();
  return <TransactionsScreen key={selectedOrgId === null ? 'gabungan' : 'organisasi'} />;
}

function TransactionsScreen() {
  const { context, selectedOrgId: orgId } = useAuth();
  const combined = orgId === null && Boolean(context && isSuperAdmin(context));
  const organizations = useMemo(() => context?.memberships ?? [], [context]);
  const codeOf = (id: string) => organizations.find((m) => m.organization_id === id)?.code ?? '—';
  const [orgFilter, setOrgFilter] = useState('');
  // Gender orang lain hanya terbaca Super Admin, jadi filternya hanya untuk Super Admin.
  const canFilterGender = Boolean(context && isSuperAdmin(context));
  const [gender, setGender] = useState<Gender | 'unset' | ''>('');
  const [ascending, setAscending] = useState(false);
  // String agar efek tidak berjalan ulang hanya karena objek konteks diperbarui.
  const scopeKey = combined
    ? orgFilter || organizations.map((m) => m.organization_id).join(',')
    : (orgId ?? '');
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [localQueue, setLocalQueue] = useState<LocalSaleTransaction[]>([]);
  const [status, setStatus] = useState('');
  const [oversell, setOversell] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);

  // Pencarian ditunda agar tidak ada satu permintaan per ketukan tombol.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query]);

  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    const ids = scopeKey ? scopeKey.split(',') : [];
    if (ids.length === 0) {
      if (combined) setState({ phase: 'ready', rows: [], hasMore: false });
      return;
    }
    const isCurrent = beginRequest();
    setState({ phase: 'loading' });

    const listLocal = async (includeSynced: boolean) =>
      (await Promise.all(ids.map((id) => listLocalTransactions(id, includeSynced).catch(() => []))))
        .flat()
        .sort((a, b) => b.client_created_at.localeCompare(a.client_created_at));

    const localUnsynced = await listLocal(false);
    if (!isCurrent()) return;
    setLocalQueue(localUnsynced);

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      const localAll = await listLocal(true);
      if (!isCurrent()) return;
      let rows: TransactionRow[] = localAll
        .filter((t) => t.sync_status === 'synced' && t.server_transaction_id)
        .map((t) => ({
          id: t.server_transaction_id!,
          organization_id: t.organization_id,
          receipt_no: t.server_receipt_no ?? t.local_receipt_no,
          status: 'completed',
          total_amount: (t.total_minor / 100).toFixed(2),
          amount_received: (t.received_minor / 100).toFixed(2),
          change_amount: (t.change_minor / 100).toFixed(2),
          has_oversell: t.has_oversell,
          oversell_reason: t.oversell_reason,
          created_by_name: t.cashier_name,
          created_at: t.client_created_at,
          voided_by_name: null,
          voided_at: null,
          void_reason: null,
          item_count: 1,
        }));
      if (combined) {
        // Snapshot perangkat: filter yang sama diterapkan secara lokal.
        const term = debouncedQuery.trim().toLowerCase();
        const { fromIso, toIso } = wibRangeToIso(from, to);
        rows = rows.filter((r) => {
          const at = new Date(r.created_at).toISOString();
          return (
            (!status || r.status === status) &&
            (!oversell || r.has_oversell) &&
            r.receipt_no.toLowerCase().includes(term) &&
            (!fromIso || at >= fromIso) &&
            (!toIso || at < toIso)
          );
        });
        if (ascending) rows.reverse();
      }
      // Gender tidak disimpan di perangkat: jangan tampilkan hasil yang tidak tersaring.
      setState({
        phase: 'ready',
        offlineFallback: true,
        hasMore: false,
        rows: gender ? [] : rows,
      });
      return;
    }

    const res = await listTransactions({
      organizationId: combined ? ids : ids[0]!,
      ascending: combined ? ascending : undefined,
      status: status || undefined,
      gender: gender || undefined,
      oversellOnly: oversell,
      receiptQuery: debouncedQuery.trim() || undefined,
      ...wibRangeToIso(from, to),
      page,
    });
    if (!isCurrent()) return;
    setState(
      res.ok
        ? { phase: 'ready', rows: res.rows, hasMore: res.hasMore }
        : { phase: 'error', message: res.message },
    );
  }, [
    scopeKey,
    combined,
    ascending,
    status,
    gender,
    oversell,
    debouncedQuery,
    from,
    to,
    page,
    beginRequest,
  ]);

  useEffect(() => {
    void load();
    const onSync = () => void load();
    window.addEventListener('wahidiyah:sync-complete', onSync);
    window.addEventListener('wahidiyah:queue-changed', onSync);
    return () => {
      window.removeEventListener('wahidiyah:sync-complete', onSync);
      window.removeEventListener('wahidiyah:queue-changed', onSync);
    };
  }, [load]);

  if (!orgId && !combined) {
    return (
      <div>
        <h1 className="text-h1">Transaksi</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat transaksi.
        </p>
      </div>
    );
  }
  const reset = (fn: () => void) => () => {
    fn();
    setPage(0);
  };

  return (
    <div>
      <h1 className="mb-6 text-h1">
        Transaksi{' '}
        {combined ? (
          <span className="text-ink-muted">· Gabungan</span>
        ) : orgCode ? (
          <span className="text-ink-muted">· {orgCode}</span>
        ) : null}
      </h1>

      {localQueue.length > 0 ? (
        <Card className="mb-6 border-warning/40 bg-warning-soft/30">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-h3">Transaksi Lokal Belum Tersinkron ({localQueue.length})</h2>
            <span className="text-caption text-ink-muted">
              Tersimpan aman di perangkat — akan disinkronkan otomatis saat online.
            </span>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Ref. Lokal</Th>
                {combined ? <Th>Organisasi</Th> : null}
                <Th>Waktu (WIB)</Th>
                <Th>Kasir</Th>
                <Th className="text-right">Total</Th>
                <Th>Status Sinkron</Th>
              </tr>
            </thead>
            <tbody>
              {localQueue.map((t) => (
                <tr key={t.id}>
                  <Td className="font-medium">
                    <Link className="underline" to={`/transaksi/${t.id}`}>
                      {t.local_receipt_no}
                    </Link>
                  </Td>
                  {combined ? <Td>{codeOf(t.organization_id)}</Td> : null}
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(t.client_created_at)}</Td>
                  <Td>{t.cashier_name ?? '—'}</Td>
                  <Td className="tabular text-right">{formatIDR(t.total_minor)}</Td>
                  <Td>
                    <div className="flex flex-col gap-1">
                      {syncStatusBadge(t.sync_status)}
                      {t.last_error ? (
                        <span className="text-caption text-danger">{t.last_error}</span>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      <div className="filters mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption">
          Cari nomor
          <input
            type="search"
            className="h-10 w-44 max-sm:w-full rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={query}
            onChange={(e) => reset(() => setQuery(e.target.value))()}
            placeholder="BTWP-00012"
          />
        </label>
        {combined ? (
          <label className="flex flex-col gap-1 text-caption">
            Organisasi
            <select
              className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
              value={orgFilter}
              onChange={(e) => reset(() => setOrgFilter(e.target.value))()}
            >
              <option value="">Semua organisasi</option>
              {organizations.map((m) => (
                <option key={m.organization_id} value={m.organization_id}>
                  {m.code}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-caption">
          Status
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={status}
            onChange={(e) => reset(() => setStatus(e.target.value))()}
          >
            <option value="">Semua</option>
            <option value="completed">Selesai</option>
            <option value="voided">Dibatalkan</option>
          </select>
        </label>
        {canFilterGender ? (
          <label className="flex flex-col gap-1 text-caption">
            Gender kasir
            <select
              className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
              value={gender}
              onChange={(e) => reset(() => setGender(e.target.value as Gender | 'unset' | ''))()}
            >
              <option value="">Semua Gender</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {GENDER_LABELS[g]}
                </option>
              ))}
              <option value="unset">Belum Diisi</option>
            </select>
          </label>
        ) : null}
        <label className="flex h-10 items-center gap-2 text-body">
          <input
            type="checkbox"
            checked={oversell}
            onChange={(e) => reset(() => setOversell(e.target.checked))()}
          />
          Hanya yang melebihi stok
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Dari tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={from}
            onChange={(e) => reset(() => setFrom(e.target.value))()}
          />
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Sampai tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={to}
            onChange={(e) => reset(() => setTo(e.target.value))()}
          />
        </label>
      </div>

      {state.phase === 'ready' && state.offlineFallback ? (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-md border border-border bg-surface-2 px-4 py-2.5 text-caption"
        >
          <CloudOff className="h-4 w-4 text-warning" aria-hidden="true" />
          Mode offline: menampilkan transaksi tersimpan di perangkat ini. Riwayat lengkap dari
          server tersedia saat online.
          {gender ? ' Filter gender memerlukan koneksi internet.' : ''}
        </div>
      ) : null}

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
        <p className="text-ink-muted">Belum ada transaksi untuk filter ini.</p>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{combined ? 'Nomor struk' : 'No.'}</Th>
                {combined ? <Th>Organisasi</Th> : null}
                <Th>
                  {combined ? (
                    <button
                      type="button"
                      className="underline"
                      aria-label={`Urutkan tanggal, saat ini ${ascending ? 'terlama' : 'terbaru'} lebih dulu`}
                      onClick={reset(() => setAscending((v) => !v))}
                    >
                      Waktu (WIB) {ascending ? '↑' : '↓'}
                    </button>
                  ) : (
                    'Waktu (WIB)'
                  )}
                </Th>
                <Th>{combined ? 'Kasir' : 'Penginput'}</Th>
                {combined ? null : <Th className="text-right">Item</Th>}
                <Th className="text-right">Total</Th>
                <Th>Status</Th>
                {combined ? <Th>Aksi</Th> : null}
              </tr>
            </thead>
            <tbody>
              {state.rows.map((r) => (
                <tr key={r.id}>
                  <Td className="font-medium" m="title">
                    <Link className="underline" to={`/transaksi/${r.id}`}>
                      {r.receipt_no}
                    </Link>
                  </Td>
                  {combined ? <Td m="stat">{codeOf(r.organization_id)}</Td> : null}
                  <Td className="whitespace-nowrap" m="sub">
                    {formatDateTimeWIB(r.created_at)}
                  </Td>
                  <Td m="stat">{r.created_by_name ?? '—'}</Td>
                  {combined ? null : (
                    <Td className="tabular text-right" m="stat">
                      {r.item_count}
                    </Td>
                  )}
                  <Td
                    className="tabular text-right"
                    m="lead"
                    tone={
                      r.status !== 'completed' ? 'neutral' : r.has_oversell ? 'warning' : 'success'
                    }
                  >
                    {formatIDR(priceToMinor(r.total_amount))}
                  </Td>
                  <Td m="stat">
                    <div className="flex flex-wrap gap-1">
                      {r.status === 'completed' ? (
                        <Badge tone="success" icon={CircleCheck}>
                          Selesai
                        </Badge>
                      ) : (
                        <Badge tone="neutral" icon={Undo2}>
                          Dibatalkan
                        </Badge>
                      )}
                      {r.has_oversell ? (
                        <Badge tone="warning" icon={TriangleAlert}>
                          Melebihi stok
                        </Badge>
                      ) : null}
                    </div>
                  </Td>
                  {combined ? (
                    <Td>
                      <Link
                        className="underline"
                        to={`/transaksi/${r.id}`}
                        aria-label={`Detail ${r.receipt_no}`}
                      >
                        Detail
                      </Link>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Sebelumnya
            </Button>
            <Button variant="secondary" disabled={!state.hasMore} onClick={() => setPage(page + 1)}>
              Berikutnya
            </Button>
            {combined ? (
              <span className="self-center text-caption text-ink-muted">Halaman {page + 1}</span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
