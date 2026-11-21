import { useCallback, useEffect, useState } from 'react';
import { Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { loadAuditLogs } from '../../services/admin';
import type { AuditRow } from '../../services/admin';
import { AUDIT_ACTION_LABELS, auditActionLabel, summarizeChange } from './auditLabels';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | {
      phase: 'ready';
      rows: AuditRow[];
      hasMore: boolean;
      actorNames: Record<string, string>;
      loadingMore: boolean;
    };

/** Audit log hanya-baca (AUD-3). Tidak ada aksi ubah atau hapus. */
export function AuditLogPanel() {
  const [action, setAction] = useState('');
  const [state, setState] = useState<State>({ phase: 'loading' });

  const load = useCallback(async (filter: string) => {
    setState({ phase: 'loading' });
    const res = await loadAuditLogs({ action: filter || undefined });
    setState(
      res.ok
        ? {
            phase: 'ready',
            rows: res.rows,
            hasMore: res.hasMore,
            actorNames: res.actorNames,
            loadingMore: false,
          }
        : { phase: 'error', message: res.message },
    );
  }, []);

  useEffect(() => {
    void load(action);
  }, [action, load]);

  async function loadMore() {
    if (state.phase !== 'ready' || state.loadingMore) return;
    const last = state.rows[state.rows.length - 1];
    if (!last) return;
    setState({ ...state, loadingMore: true });
    const res = await loadAuditLogs({ action: action || undefined, before: last.id });
    if (!res.ok) return setState({ ...state, loadingMore: false });
    setState({
      phase: 'ready',
      rows: [...state.rows, ...res.rows],
      hasMore: res.hasMore,
      actorNames: { ...state.actorNames, ...res.actorNames },
      loadingMore: false,
    });
  }

  return (
    <div>
      <label className="mb-4 flex items-center gap-2 text-body">
        Jenis aksi
        <select
          className="h-10 rounded-sm border border-border-strong bg-surface px-3"
          value={action}
          onChange={(e) => setAction(e.target.value)}
        >
          <option value="">Semua</option>
          {Object.entries(AUDIT_ACTION_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>

      {state.phase === 'loading' ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : state.phase === 'error' ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
        >
          {state.message}{' '}
          <Button variant="secondary" onClick={() => void load(action)}>
            Coba lagi
          </Button>
        </div>
      ) : state.rows.length === 0 ? (
        <p className="text-ink-muted">Belum ada catatan audit.</p>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Waktu (WIB)</Th>
                <Th>Pelaku</Th>
                <Th>Aksi</Th>
                <Th>Ringkasan</Th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={row.id}>
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(row.created_at)}</Td>
                  <Td>
                    {row.actor_id
                      ? (state.actorNames[row.actor_id] ?? 'Pengguna dihapus')
                      : 'Sistem'}
                  </Td>
                  <Td>{auditActionLabel(row.action)}</Td>
                  <Td className="max-w-md">
                    <details>
                      <summary className="cursor-pointer truncate">
                        {summarizeChange(row.old_values, row.new_values) || '(tanpa rincian)'}
                      </summary>
                      <pre className="mt-2 overflow-x-auto rounded-sm bg-surface-2 p-2 text-caption">
                        {JSON.stringify(
                          { sebelum: row.old_values, sesudah: row.new_values },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {state.hasMore ? (
            <div className="mt-4">
              <Button
                variant="secondary"
                loading={state.loadingMore}
                onClick={() => void loadMore()}
              >
                Muat lebih banyak
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
