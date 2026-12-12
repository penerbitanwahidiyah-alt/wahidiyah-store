import { formatIDR } from '@wahidiyah/shared';
import { CircleCheck, TriangleAlert, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { wibRangeToIso } from '../inventory/logic';
import { listTransactions } from '../../services/pos';
import type { TransactionRow } from '../../services/pos';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: TransactionRow[]; hasMore: boolean };

/** W-09. Riwayat penjualan; pembatalan tampil sebagai status, bukan menghilang. */
export function TransactionsPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [status, setStatus] = useState('');
  const [oversell, setOversell] = useState(false);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    if (!orgId) return;
    setState({ phase: 'loading' });
    const res = await listTransactions({
      organizationId: orgId,
      status: status || undefined,
      oversellOnly: oversell,
      receiptQuery: query.trim() || undefined,
      ...wibRangeToIso(from, to),
      page,
    });
    setState(
      res.ok
        ? { phase: 'ready', rows: res.rows, hasMore: res.hasMore }
        : { phase: 'error', message: res.message },
    );
  }, [orgId, status, oversell, query, from, to, page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) {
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
        Transaksi {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>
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
                <Th>No.</Th>
                <Th>Waktu (WIB)</Th>
                <Th>Penginput</Th>
                <Th className="text-right">Item</Th>
                <Th className="text-right">Total</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((r) => (
                <tr key={r.id}>
                  <Td className="font-medium">
                    <Link className="underline" to={`/transaksi/${r.id}`}>
                      {r.receipt_no}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(r.created_at)}</Td>
                  <Td>{r.created_by_name ?? '—'}</Td>
                  <Td className="tabular text-right">{r.item_count}</Td>
                  <Td className="tabular text-right">{formatIDR(priceToMinor(r.total_amount))}</Td>
                  <Td>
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
          </div>
        </>
      )}
    </div>
  );
}
