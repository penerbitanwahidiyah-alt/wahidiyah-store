import { can } from '@wahidiyah/shared';
import { CircleCheck, CircleOff, History, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, ButtonLink, Card, Skeleton, Table, Td, Th } from '../../components/ui';
import { cn } from '../../lib/cn';
import { listStock } from '../../services/inventory';
import type { StockRow } from '../../services/inventory';
import { listCategories } from '../../services/products';
import type { CategoryRow } from '../../services/products';
import { AdjustDialog } from './AdjustDialog';
import { STATUS_LABELS } from './logic';
import { showToast } from '../../lib/toast';

type Filter = 'all' | 'low' | 'out' | 'deficit';
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'low', label: 'Menipis' },
  { id: 'out', label: 'Habis' },
  { id: 'deficit', label: 'Selisih' },
];

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: StockRow[]; categories: CategoryRow[] };

/** W-07. Tombol Sesuaikan hanya untuk pemilik inventory.adjust; backend menegakkan izin. */
export function InventoryPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const canAdjust = Boolean(context && orgId && can(context, orgId, 'inventory.adjust'));
  const orgCode = context?.memberships.find((m) => m.organization_id === orgId)?.code;

  const [state, setState] = useState<State>({ phase: 'loading' });
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [adjusting, setAdjusting] = useState<StockRow | null>(null);

  const load = useCallback(async () => {
    if (!orgId) return;
    setState({ phase: 'loading' });
    const [s, c] = await Promise.all([listStock(orgId), listCategories(orgId)]);
    if (!s.ok) return setState({ phase: 'error', message: s.message });
    if (!c.ok) return setState({ phase: 'error', message: c.message });
    // Hanya produk yang diaktifkan di menu Produk. MovementsPage tetap memakai semua produk.
    const rows = s.rows.filter((r) => r.is_active);
    setState({ phase: 'ready', rows, categories: c.categories });
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    if (state.phase !== 'ready') return [];
    const term = search.trim().toLowerCase();
    return state.rows.filter(
      (r) =>
        (term === '' || r.name.toLowerCase().includes(term)) &&
        (categoryFilter === '' || r.category_id === categoryFilter) &&
        (filter === 'all' || (filter === 'deficit' ? r.has_deficit : r.status === filter)),
    );
  }, [state, search, categoryFilter, filter]);

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Inventori</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat stok.
        </p>
      </div>
    );
  }

  const categoryName = (id: string | null) =>
    state.phase === 'ready' ? (state.categories.find((c) => c.id === id)?.name ?? '—') : '—';

  return (
    <div>
      <div className="page-head mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1">
          Inventori {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>
        <ButtonLink to="/inventori/pergerakan">
          <History className="h-4 w-4" aria-hidden="true" />
          Riwayat pergerakan
        </ButtonLink>
      </div>

      <div className="filters mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption">
          Cari
          <input
            type="search"
            className="h-10 w-56 max-sm:w-full rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nama produk"
          />
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Kategori
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">Semua</option>
            {state.phase === 'ready'
              ? state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              : null}
          </select>
        </label>
        <div role="group" aria-label="Filter status stok" className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                'h-10 rounded-full border px-4 text-body',
                filter === f.id
                  ? 'border-primary bg-primary text-primary-fg'
                  : 'border-border-strong bg-surface hover:bg-surface-2',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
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
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <p className="text-h3">Belum ada produk aktif</p>
          <p className="mt-1 text-ink-muted">
            Tambahkan atau aktifkan produk di menu Produk, lalu atur stoknya di sini.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="text-ink-muted">Tidak ada produk yang cocok dengan filter.</p>
      ) : (
        <Card className="overflow-hidden p-0 max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
          <Table bare>
            <thead>
              <tr>
                <Th>Produk</Th>
                <Th>Kategori</Th>
                <Th className="text-right">Stok</Th>
                <Th>Status</Th>
                {canAdjust ? <Th>Aksi</Th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.product_id}>
                  <Td
                    className="font-medium"
                    m="title"
                    tone={
                      r.status === 'available'
                        ? 'success'
                        : r.status === 'low'
                          ? 'warning'
                          : 'danger'
                    }
                  >
                    {r.name}
                  </Td>
                  <Td m="stat">{categoryName(r.category_id)}</Td>
                  <Td className="tabular text-right" m="stat">
                    {r.stock_qty}
                  </Td>
                  <Td m="stat">
                    <div className="flex flex-wrap gap-1">
                      {r.status === 'available' ? (
                        <Badge tone="success" icon={CircleCheck}>
                          {STATUS_LABELS.available}
                        </Badge>
                      ) : r.status === 'low' ? (
                        <Badge tone="warning" icon={TriangleAlert}>
                          {STATUS_LABELS.low}
                        </Badge>
                      ) : (
                        <Badge tone="danger" icon={CircleOff}>
                          {STATUS_LABELS.out}
                        </Badge>
                      )}
                      {r.has_deficit ? (
                        <span title="Stok negatif akibat penjualan melebihi stok; perlu penyesuaian.">
                          <Badge tone="warning" icon={TriangleAlert}>
                            Selisih
                          </Badge>
                        </span>
                      ) : null}
                    </div>
                  </Td>
                  {canAdjust ? (
                    <Td>
                      <Button variant="secondary" onClick={() => setAdjusting(r)}>
                        Sesuaikan
                      </Button>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {adjusting ? (
        <AdjustDialog
          product={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={(after) => {
            showToast('success', `Stok ${adjusting.name} diperbarui menjadi ${after}.`);
            setAdjusting(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
