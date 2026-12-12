import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Button, Skeleton, Table, Td, Th } from '../../components/ui';
import { formatDateTimeWIB } from '../../lib/format';
import { loadMovements, listStock } from '../../services/inventory';
import type { MovementRow, StockRow } from '../../services/inventory';
import { MOVEMENT_LABELS, wibRangeToIso } from './logic';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: MovementRow[]; hasMore: boolean; loadingMore: boolean };

/** W-08. Hanya-baca: tidak ada aksi ubah atau hapus pada buku besar stok (BR-7). */
export function MovementsPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;

  const [products, setProducts] = useState<StockRow[]>([]);
  const [productId, setProductId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [state, setState] = useState<State>({ phase: 'loading' });

  useEffect(() => {
    if (!orgId) return;
    void listStock(orgId).then((res) => {
      if (res.ok) setProducts(res.rows);
    });
  }, [orgId]);

  const load = useCallback(async () => {
    if (!orgId) return;
    setState({ phase: 'loading' });
    const res = await loadMovements({
      organizationId: orgId,
      productId: productId || undefined,
      type: type || undefined,
      ...wibRangeToIso(from, to),
    });
    setState(
      res.ok
        ? { phase: 'ready', rows: res.rows, hasMore: res.hasMore, loadingMore: false }
        : { phase: 'error', message: res.message },
    );
  }, [orgId, productId, type, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (state.phase !== 'ready' || state.loadingMore || !orgId) return;
    const last = state.rows[state.rows.length - 1];
    if (!last) return;
    setState({ ...state, loadingMore: true });
    const res = await loadMovements({
      organizationId: orgId,
      productId: productId || undefined,
      type: type || undefined,
      ...wibRangeToIso(from, to),
      before: last.id,
    });
    if (!res.ok) return setState({ ...state, loadingMore: false });
    setState({
      phase: 'ready',
      rows: [...state.rows, ...res.rows],
      hasMore: res.hasMore,
      loadingMore: false,
    });
  }

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Pergerakan Stok</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat riwayat.
        </p>
      </div>
    );
  }

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/inventori">
          Inventori
        </Link>{' '}
        / Pergerakan
      </nav>
      <h1 className="mb-6 text-h1">
        Pergerakan Stok {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
      </h1>

      <div className="filters mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption">
          Produk
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="">Semua</option>
            {products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Jenis
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">Semua</option>
            {Object.entries(MOVEMENT_LABELS).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Dari tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Sampai tanggal
          <input
            type="date"
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>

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
          <Button variant="secondary" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : state.rows.length === 0 ? (
        <p className="text-ink-muted">Belum ada pergerakan stok untuk filter ini.</p>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Waktu (WIB)</Th>
                <Th>Produk</Th>
                <Th>Jenis</Th>
                <Th className="text-right">Jumlah</Th>
                <Th className="text-right">Saldo</Th>
                <Th>Alasan</Th>
                <Th>Penginput</Th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((m) => (
                <tr key={m.id}>
                  <Td className="whitespace-nowrap">{formatDateTimeWIB(m.created_at)}</Td>
                  <Td className="font-medium">{m.product_name}</Td>
                  <Td>{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</Td>
                  <Td className="tabular text-right">
                    {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </Td>
                  <Td className="tabular text-right">{m.balance_after}</Td>
                  <Td className="max-w-xs">
                    {m.reason ?? (m.transaction_id ? 'Transaksi penjualan' : '—')}
                  </Td>
                  <Td>{m.created_by_name ?? '—'}</Td>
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
