import { can, formatIDR } from '@wahidiyah/shared';
import { CheckCircle2, Clock, RefreshCw, TriangleAlert, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../app/auth/AuthContext';
import { Badge, Button, Dialog, Input } from '../components/ui';
import { formatDateTimeWIB } from '../lib/format';
import { showToast } from '../lib/toast';
import {
  cancelLocalTransaction,
  resolveOversellConflict,
  resolvePriceConflictAcceptServer,
  retryConflictedTransaction,
} from './conflictResolution';
import { listPendingOrConflictSales } from './posStore';
import type { LocalSaleWithItems } from './posStore';
import { refreshSyncSnapshot, runSyncCycle } from './syncEngine';
import type { SyncEngineState } from './syncEngine';

export function SyncStatusDialog({
  open,
  state,
  onClose,
}: {
  open: boolean;
  state: SyncEngineState;
  onClose: () => void;
}) {
  const { context } = useAuth();
  const [queueItems, setQueueItems] = useState<LocalSaleWithItems[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [oversellReasonByTx, setOversellReasonByTx] = useState<Record<string, string>>({});
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const userId = context?.profile.id ?? '';
  const orgIds = context?.memberships.map((m) => m.organization_id) ?? [];

  const reloadQueue = useCallback(async () => {
    const items = await listPendingOrConflictSales().catch(() => []);
    setQueueItems(items.filter((x) => !userId || x.transaction.user_id === userId));
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    void reloadQueue();
    void refreshSyncSnapshot(userId);
  }, [open, reloadQueue, userId, state.totalUnsynced, state.phase]);

  async function handleManualSync() {
    if (manualBusy || !userId) return;
    setManualBusy(true);
    setActionError(null);
    try {
      const res = await runSyncCycle({
        userId,
        organizationIds: orgIds,
        manual: true,
        syncMaster: true,
      });
      await reloadQueue();
      if (res.conflicts > 0) {
        showToast('error', `${res.conflicts} transaksi membutuhkan penyelesaian konflik.`);
      } else if (res.synced > 0) {
        showToast('success', `${res.synced} transaksi berhasil disinkronkan.`);
      } else if (res.failed > 0) {
        showToast('error', 'Sebagian transaksi belum dapat disinkronkan.');
      } else {
        showToast('info', 'Data lokal dan server sudah mutakhir.');
      }
    } finally {
      setManualBusy(false);
    }
  }

  async function handleResolveOversell(txId: string) {
    setBusyId(txId);
    setActionError(null);
    const res = await resolveOversellConflict(txId, oversellReasonByTx[txId] ?? '', userId, orgIds);
    setBusyId(null);
    if (!res.ok) setActionError(res.message);
    await reloadQueue();
  }

  async function handleAcceptServerPrice(txId: string) {
    setBusyId(txId);
    setActionError(null);
    const res = await resolvePriceConflictAcceptServer(txId, userId, orgIds);
    setBusyId(null);
    if (!res.ok) setActionError(res.message);
    await reloadQueue();
  }

  async function handleRetry(txId: string) {
    setBusyId(txId);
    setActionError(null);
    await retryConflictedTransaction(txId, userId, orgIds);
    setBusyId(null);
    await reloadQueue();
  }

  async function handleConfirmCancel(txId: string) {
    setBusyId(txId);
    setActionError(null);
    const res = await cancelLocalTransaction(txId, cancelReason);
    setBusyId(null);
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    setCancelTargetId(null);
    setCancelReason('');
    await refreshSyncSnapshot(userId);
    await reloadQueue();
  }

  const failureLogs = state.logs.filter((l) => l.level === 'error' || l.level === 'warn');

  return (
    <Dialog open={open} title="Status Sinkronisasi & Offline" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 p-3">
          <div className="flex items-center gap-2">
            {state.isOnline ? (
              <Badge tone="success" icon={Wifi}>
                Online
              </Badge>
            ) : (
              <Badge tone="warning" icon={WifiOff}>
                Offline
              </Badge>
            )}
            {state.phase === 'syncing' ? (
              <Badge tone="info" icon={RefreshCw}>
                Menyinkronkan
              </Badge>
            ) : state.conflictCount > 0 ? (
              <Badge tone="danger" icon={TriangleAlert}>
                Konflik data
              </Badge>
            ) : state.failedCount > 0 || state.authRequiredCount > 0 ? (
              <Badge tone="danger" icon={TriangleAlert}>
                Sinkronisasi gagal
              </Badge>
            ) : state.pendingCount > 0 ? (
              <Badge tone="warning" icon={Clock}>
                Menunggu sinkronisasi
              </Badge>
            ) : (
              <Badge tone="success" icon={CheckCircle2}>
                Tersinkron
              </Badge>
            )}
          </div>
          <Button
            size="md"
            variant="secondary"
            loading={manualBusy}
            disabled={!state.isOnline || !userId}
            onClick={() => void handleManualSync()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Sinkronkan sekarang
          </Button>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-caption">
          <dt className="text-ink-muted">Transaksi tertunda</dt>
          <dd className="tabular text-right font-semibold">{state.totalUnsynced}</dd>
          <dt className="text-ink-muted">Konflik perlu tindakan</dt>
          <dd className="tabular text-right font-semibold">{state.conflictCount}</dd>
          <dt className="text-ink-muted">Sinkronisasi sukses terakhir</dt>
          <dd className="text-right">
            {state.lastSuccessfulSyncAt
              ? formatDateTimeWIB(state.lastSuccessfulSyncAt)
              : 'Belum pernah'}
          </dd>
          <dt className="text-ink-muted">Pembaruan katalog terakhir</dt>
          <dd className="text-right">
            {state.lastMasterSyncAt ? formatDateTimeWIB(state.lastMasterSyncAt) : 'Belum pernah'}
          </dd>
        </dl>

        {!state.storageHealth.available || state.storageHealth.isFull ? (
          <div role="alert" className="rounded-md bg-danger-soft p-3 text-caption text-danger">
            Penyimpanan lokal browser penuh atau tidak tersedia. Segera sinkronkan transaksi atau
            bebaskan ruang penyimpanan Windows/Chrome.
          </div>
        ) : state.storageHealth.isLowSpace ? (
          <div role="status" className="rounded-md bg-warning-soft p-3 text-caption text-warning">
            Kapasitas penyimpanan lokal hampir penuh (
            {Math.round((state.storageHealth.percentUsed ?? 0) * 100)}%).
          </div>
        ) : null}

        {state.lastError ? (
          <div role="alert" className="rounded-md bg-danger-soft p-3 text-caption text-danger">
            {state.lastError}
          </div>
        ) : null}

        {actionError ? (
          <div role="alert" className="rounded-md bg-danger-soft p-3 text-caption text-danger">
            {actionError}
          </div>
        ) : null}

        {queueItems.length > 0 ? (
          <section aria-label="Antrean dan konflik">
            <h3 className="mb-2 text-body font-semibold">
              Antrean & Konflik ({queueItems.length})
            </h3>
            <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto">
              {queueItems.map(({ transaction: tx }) => {
                const canOversell = Boolean(
                  context && can(context, tx.organization_id, 'pos.oversell'),
                );
                const isConflict = tx.sync_status === 'conflict';
                const isBusy = busyId === tx.id;
                return (
                  <li
                    key={tx.id}
                    className="rounded-md border border-border bg-surface p-3 text-caption"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {tx.local_receipt_no} · {formatIDR(tx.total_minor)}
                      </span>
                      <Badge tone={isConflict ? 'danger' : 'warning'}>
                        {isConflict ? 'Konflik' : tx.sync_status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-ink-muted">{formatDateTimeWIB(tx.client_created_at)}</p>
                    {tx.last_error ? <p className="mt-1 text-danger">{tx.last_error}</p> : null}

                    {tx.conflict_detail?.price_mismatches?.length ? (
                      <ul className="mt-1 list-disc pl-4 text-ink-muted">
                        {tx.conflict_detail.price_mismatches.map((m) => (
                          <li key={m.product_id}>
                            {m.product_name}: lokal {m.expected_price} → server {m.server_price}
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {tx.conflict_detail?.stock_shortfalls?.length ? (
                      <ul className="mt-1 list-disc pl-4 text-ink-muted">
                        {tx.conflict_detail.stock_shortfalls.map((s) => (
                          <li key={s.product_id}>
                            {s.product_name ?? s.product_id}: diminta {s.requested_qty ?? '?'},
                            tersedia di server {s.available_qty ?? '?'}
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {isConflict ? (
                      <div className="mt-2 flex flex-col gap-2">
                        {(tx.conflict_type === 'oversell_reason_required' ||
                          tx.conflict_type === 'insufficient_stock') &&
                        canOversell ? (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="flex-1">
                              <Input
                                label="Alasan oversell"
                                value={oversellReasonByTx[tx.id] ?? ''}
                                onChange={(e) =>
                                  setOversellReasonByTx((prev) => ({
                                    ...prev,
                                    [tx.id]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <Button
                              size="md"
                              loading={isBusy}
                              disabled={!state.isOnline}
                              onClick={() => void handleResolveOversell(tx.id)}
                            >
                              Kirim Oversell
                            </Button>
                          </div>
                        ) : null}

                        <div className="flex flex-wrap gap-2">
                          {tx.conflict_type === 'price_changed' ? (
                            <Button
                              size="md"
                              loading={isBusy}
                              disabled={!state.isOnline}
                              onClick={() => void handleAcceptServerPrice(tx.id)}
                            >
                              Ikuti Harga Server & Sinkron
                            </Button>
                          ) : null}
                          {/* Sesi tertutup tidak bisa dibuka lagi: mengulang pasti ditolak. */}
                          {tx.conflict_type === 'sales_session_closed' ||
                          tx.conflict_type === 'sales_session_missing' ? null : (
                            <Button
                              size="md"
                              variant="secondary"
                              loading={isBusy}
                              disabled={!state.isOnline}
                              onClick={() => void handleRetry(tx.id)}
                            >
                              Coba Sinkron Ulang
                            </Button>
                          )}
                          <Button
                            size="md"
                            variant="destructive"
                            disabled={isBusy}
                            onClick={() => {
                              setCancelTargetId(tx.id);
                              setCancelReason('');
                            }}
                          >
                            Batalkan Antrean Lokal
                          </Button>
                        </div>

                        {cancelTargetId === tx.id ? (
                          <div className="mt-1 flex flex-col gap-2 rounded bg-danger-soft p-2">
                            <Input
                              label="Alasan pembatalan antrean lokal *"
                              value={cancelReason}
                              onChange={(e) => setCancelReason(e.target.value)}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                size="md"
                                variant="secondary"
                                onClick={() => setCancelTargetId(null)}
                              >
                                Tutup
                              </Button>
                              <Button
                                size="md"
                                variant="destructive"
                                loading={isBusy}
                                onClick={() => void handleConfirmCancel(tx.id)}
                              >
                                Konfirmasi Hapus Lokal
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {failureLogs.length > 0 ? (
          <section aria-label="Riwayat kegagalan sinkronisasi">
            <h3 className="mb-1 text-caption font-semibold text-ink-muted">
              Riwayat Kegagalan Sinkronisasi ({failureLogs.length})
            </h3>
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border bg-bg p-2 text-caption">
              {failureLogs.slice(0, 15).map((log, idx) => (
                <li key={log.id ?? idx} className="border-b border-border/60 pb-1 last:border-b-0">
                  <span className="text-ink-muted">{formatDateTimeWIB(log.created_at)}</span>{' '}
                  <span className={log.level === 'error' ? 'text-danger' : 'text-warning'}>
                    {log.message}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
