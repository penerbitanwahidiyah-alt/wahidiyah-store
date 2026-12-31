import { formatIDR } from '@wahidiyah/shared';
import { CircleCheck, CircleOff, ImageOff, Package, Plus, Tags } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, ButtonLink, Skeleton, Table, Td, Th } from '../../components/ui';
import { priceToMinor } from '../../lib/price';
import { showToast } from '../../lib/toast';
import { listCategories, listProducts, signedImageUrls } from '../../services/products';
import type { CategoryRow, ProductRow } from '../../services/products';
import { ProductFormDialog } from './ProductFormDialog';
import { productsPageCache } from './productsPageCache';
import { useCatalogAccess } from './useOrgGuard';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; products: ProductRow[]; categories: CategoryRow[] };

/** W-04. Daftar produk per organisasi; tombol ubah hanya untuk pengguna dengan product.manage. */
export function ProductsPage() {
  const { orgId, orgCode, canManage } = useCatalogAccess();
  const [state, setState] = useState<State>(() => {
    const cached = orgId ? productsPageCache.get(orgId) : undefined;

    return cached ? { phase: 'ready', ...cached } : { phase: 'loading' };
  });
  const [images, setImages] = useState<Record<string, string>>({});
  const [searchParams, setSearchParams] = useSearchParams();
  // Dialog terikat ke organisasi saat dibuka, sehingga hilang bila organisasi diganti.
  const [editor, setEditor] = useState<{ orgId: string; productId?: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  function openEditor(productId?: string) {
    if (!orgId) return;
    opener.current = document.activeElement as HTMLElement | null;
    setEditor({ orgId, productId });
  }

  function closeEditor() {
    setEditor(null);
    // Kembalikan fokus ke tombol pemicu setelah dialog dilepas.
    requestAnimationFrame(() => opener.current?.focus());
  }

  const search = searchParams.get('search') ?? '';
  const categoryFilter = searchParams.get('category') ?? '';

  const rawStatus = searchParams.get('status');
  const statusFilter: 'all' | 'active' | 'inactive' =
    rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : 'all';

  const updateFilter = useCallback(
    (key: string, value: string, defaultValue = '') => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);

          if (value === defaultValue) {
            next.delete(key);
          } else {
            next.set(key, value);
          }

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const load = useCallback(async () => {
    if (!orgId) return false;

    if (!productsPageCache.has(orgId)) {
      setState({ phase: 'loading' });
    }

    const [p, c] = await Promise.all([listProducts(orgId), listCategories(orgId)]);

    if (!p.ok) {
      if (!productsPageCache.has(orgId)) {
        setState({ phase: 'error', message: p.message });
      }
      return false;
    }

    if (!c.ok) {
      if (!productsPageCache.has(orgId)) {
        setState({ phase: 'error', message: c.message });
      }
      return false;
    }

    const cached = {
      products: p.products,
      categories: c.categories,
    };

    productsPageCache.set(orgId, cached);
    setState({ phase: 'ready', ...cached });

    const paths = p.products.map((x) => x.image_path).filter((x): x is string => x !== null);

    setImages(await signedImageUrls(paths));
    return true;
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (state.phase !== 'ready') return [];
    const term = search.trim().toLowerCase();
    return state.products.filter(
      (p) =>
        (term === '' || p.name.toLowerCase().includes(term)) &&
        (categoryFilter === '' || p.category_id === categoryFilter) &&
        (statusFilter === 'all' || (statusFilter === 'active') === p.is_active),
    );
  }, [state, search, categoryFilter, statusFilter]);

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Produk</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat produk.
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
          Produk {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>
        <div className="page-actions flex gap-2">
          <ButtonLink to="/produk/paket">
            <Package className="h-4 w-4" aria-hidden="true" />
            Paket Bundling
          </ButtonLink>
          <ButtonLink to="/produk/kategori">
            <Tags className="h-4 w-4" aria-hidden="true" />
            Kategori
          </ButtonLink>
          {canManage ? (
            <Button onClick={() => openEditor()}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Produk baru
            </Button>
          ) : null}
        </div>
      </div>

      <div className="filters mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption">
          Cari
          <input
            type="search"
            className="h-10 w-56 max-sm:w-full rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={search}
            onChange={(e) => updateFilter('search', e.target.value)}
            placeholder="Nama produk"
          />
        </label>
        <label className="flex flex-col gap-1 text-caption">
          Kategori
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={categoryFilter}
            onChange={(e) => updateFilter('category', e.target.value)}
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
        <label className="flex flex-col gap-1 text-caption">
          Status
          <select
            className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
            value={statusFilter}
            onChange={(e) => updateFilter('status', e.target.value, 'all')}
          >
            <option value="all">Semua</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </label>
      </div>

      {state.phase === 'loading' ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="grid grid-cols-6 gap-4 border-b border-border bg-surface-2 p-4 max-sm:grid-cols-3">
            {['w-10', 'w-24', 'w-20', 'w-16', 'w-12', 'w-16'].map((width, i) => (
              <Skeleton key={i} className={`h-4 ${width}`} />
            ))}
          </div>

          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="grid grid-cols-6 items-center gap-4 border-b border-border p-4 last:border-b-0 max-sm:grid-cols-3"
            >
              <Skeleton className="h-10 w-10 rounded-sm" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-10" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          ))}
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
      ) : state.products.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <p className="text-h3">Belum ada produk</p>
          <p className="mt-1 text-ink-muted">
            {canManage
              ? 'Tambahkan produk pertama untuk mulai berjualan.'
              : 'Produk akan tampil di sini setelah ditambahkan.'}
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-ink-muted">Tidak ada produk yang cocok dengan filter.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Foto</Th>
              <Th>Nama</Th>
              <Th>Kategori</Th>
              <Th className="text-right">Harga</Th>
              <Th className="text-right">Stok</Th>
              <Th>Status</Th>
              {canManage ? <Th>Aksi</Th> : null}
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const url = p.image_path ? images[p.image_path] : undefined;
              return (
                <tr key={p.id}>
                  <Td m="hide">
                    {url ? (
                      <img
                        src={url}
                        alt=""
                        className="h-10 w-10 rounded-sm object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-2 text-ink-muted">
                        <ImageOff className="h-4 w-4" aria-label="Tanpa foto" />
                      </span>
                    )}
                  </Td>
                  <Td
                    className="font-medium"
                    m="title"
                    tone={!p.is_active ? 'neutral' : p.stock_qty <= 0 ? 'danger' : 'success'}
                  >
                    {p.name}
                  </Td>
                  <Td m="stat">{categoryName(p.category_id)}</Td>
                  <Td className="tabular text-right" m="lead">
                    {formatIDR(priceToMinor(p.price))}
                  </Td>
                  <Td className="tabular text-right" m="sub">
                    {p.stock_qty}
                  </Td>
                  <Td m="stat">
                    {p.is_active ? (
                      <Badge tone="success" icon={CircleCheck}>
                        Aktif
                      </Badge>
                    ) : (
                      <Badge tone="neutral" icon={CircleOff}>
                        Nonaktif
                      </Badge>
                    )}
                  </Td>
                  {canManage ? (
                    <Td>
                      <Button variant="secondary" onClick={() => openEditor(p.id)}>
                        Ubah
                      </Button>
                    </Td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {canManage && editor?.orgId === orgId ? (
        <ProductFormDialog
          key={editor.productId ?? 'baru'}
          productId={editor.productId}
          onClose={closeEditor}
          onSaved={() => {
            closeEditor();
            void load().then((ok) => {
              if (!ok) showToast('error', 'Tersimpan, tetapi daftar gagal dimuat ulang.');
            });
          }}
        />
      ) : null}
    </div>
  );
}
