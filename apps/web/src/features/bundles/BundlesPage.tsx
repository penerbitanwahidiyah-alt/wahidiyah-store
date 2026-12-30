import { formatIDR, toDecimalString } from '@wahidiyah/shared';
import { CircleCheck, CircleOff, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  ButtonLink,
  Dialog,
  Input,
  MoneyInput,
  Skeleton,
  Switch,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { priceToMinor } from '../../lib/price';
import { showToast } from '../../lib/toast';
import { listBundles, saveBundle, setBundleActive } from '../../services/bundles';
import type { BundleRow } from '../../services/bundles';
import { listProducts } from '../../services/products';
import type { ProductRow } from '../../services/products';
import { availableBundles } from '../pos/logic';
import { useCatalogAccess } from '../products/useOrgGuard';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; bundles: BundleRow[]; products: ProductRow[] };

/** Produk > Paket Bundling. Ubah hanya untuk product.manage (ditegakkan lagi di server). */
export function BundlesPage() {
  const { orgId } = useCatalogAccess();
  return <BundlesScreen key={orgId ?? 'gabungan'} />;
}

function BundlesScreen() {
  const { orgId, orgCode, canManage } = useCatalogAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<BundleRow | 'new' | null>(null);
  const [rowError, setRowError] = useState<string>();

  const load = useCallback(async () => {
    if (!orgId) return;
    const [b, p] = await Promise.all([listBundles([orgId]), listProducts(orgId)]);
    if (!b.ok) return setState({ phase: 'error', message: b.message });
    if (!p.ok) return setState({ phase: 'error', message: p.message });
    setState({ phase: 'ready', bundles: b.bundles, products: p.products });
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Paket Bundling</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat paket.
        </p>
      </div>
    );
  }

  async function toggle(b: BundleRow) {
    setRowError(undefined);
    const res = await setBundleActive(b.id, !b.is_active);
    if (!res.ok) return setRowError(res.message);
    showToast('success', b.is_active ? 'Paket dinonaktifkan.' : 'Paket diaktifkan.');
    void load();
  }

  const term = search.trim().toLowerCase();
  const products = new Map(
    state.phase === 'ready' ? state.products.map((p) => [p.id, p] as const) : [],
  );
  const filtered =
    state.phase === 'ready'
      ? state.bundles.filter(
          (b) =>
            term === '' ||
            b.name.toLowerCase().includes(term) ||
            (b.sku ?? '').toLowerCase().includes(term),
        )
      : [];

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/produk">
          Produk
        </Link>{' '}
        / Paket Bundling
      </nav>
      <div className="page-head mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1">
          Paket Bundling {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>

        <div className="page-actions flex items-center gap-2">
          <ButtonLink to="/produk">Kembali ke Produk</ButtonLink>

          {canManage && state.phase === 'ready' ? (
            <Button onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Paket baru
            </Button>
          ) : null}
        </div>
      </div>

      <label className="mb-4 flex w-fit flex-col gap-1 text-caption max-sm:w-full">
        Cari paket
        <input
          type="search"
          className="h-10 w-56 rounded-sm border border-border-strong bg-surface px-3 text-body max-sm:w-full"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Nama atau SKU"
        />
      </label>

      {rowError ? (
        <p role="alert" className="mb-4 text-danger">
          {rowError}
        </p>
      ) : null}

      {state.phase === 'loading' ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="hidden grid-cols-5 gap-4 border-b border-border bg-surface-2 p-4 sm:grid">
            {['w-20', 'w-24', 'w-16', 'w-20', 'w-16'].map((width, i) => (
              <Skeleton key={i} className={`h-4 ${width}`} />
            ))}
          </div>

          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="grid grid-cols-2 gap-3 border-b border-border p-4 last:border-b-0 sm:grid-cols-5 sm:gap-4"
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-16" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-12" />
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
      ) : state.bundles.length === 0 ? (
        <p className="text-ink-muted">Belum ada paket bundling.</p>
      ) : filtered.length === 0 ? (
        <p className="text-ink-muted">Tidak ada paket yang cocok.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Nama</Th>
              <Th>Isi dan stok</Th>
              <Th className="text-right">Harga</Th>
              <Th className="text-right">Tersedia</Th>
              <Th>Status</Th>
              {canManage ? <Th>Aksi</Th> : null}
            </tr>
          </thead>
          <tbody>
            {filtered.map((b) => (
              <tr key={b.id}>
                <Td className="font-medium">
                  {b.name}
                  {b.sku ? <p className="text-caption text-ink-muted">{b.sku}</p> : null}
                </Td>
                <Td>
                  <ul className="text-caption">
                    {b.components.map((c) => {
                      const p = products.get(c.product_id);
                      return (
                        <li key={c.product_id}>
                          {c.quantity}× {c.product_name} (stok {p?.stock_qty ?? 0}
                          {p && !p.is_active ? ', nonaktif' : ''})
                        </li>
                      );
                    })}
                  </ul>
                </Td>
                <Td className="tabular text-right">{formatIDR(priceToMinor(b.price))}</Td>
                <Td className="tabular text-right">
                  {availableBundles(
                    b.components.map((c) => ({
                      quantity: c.quantity,
                      stock: products.get(c.product_id)?.is_active
                        ? products.get(c.product_id)!.stock_qty
                        : 0,
                    })),
                  )}
                </Td>
                <Td>
                  {b.is_active ? (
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
                    <div className="flex gap-1">
                      <Button
                        variant="secondary"
                        aria-label={`Ubah ${b.name}`}
                        onClick={() => setEditing(b)}
                      >
                        Ubah
                      </Button>
                      <Button
                        variant={b.is_active ? 'destructive' : 'secondary'}
                        aria-label={`${b.is_active ? 'Nonaktifkan' : 'Aktifkan'} ${b.name}`}
                        onClick={() => void toggle(b)}
                      >
                        {b.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                    </div>
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {editing && state.phase === 'ready' ? (
        <BundleDialog
          organizationId={orgId}
          bundle={editing === 'new' ? null : editing}
          products={state.products}
          onClose={() => setEditing(null)}
          onDone={() => {
            showToast('success', editing === 'new' ? 'Paket dibuat.' : 'Paket diperbarui.');
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function BundleDialog({
  organizationId,
  bundle,
  products,
  onClose,
  onDone,
}: {
  organizationId: string;
  bundle: BundleRow | null;
  products: ProductRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(bundle?.name ?? '');
  const [sku, setSku] = useState(bundle?.sku ?? '');
  const [price, setPrice] = useState(bundle ? priceToMinor(bundle.price) : 0);
  const [isActive, setIsActive] = useState(bundle?.is_active ?? true);
  const [rows, setRows] = useState(
    bundle
      ? bundle.components.map((c) => ({ productId: c.product_id, qty: String(c.quantity) }))
      : [
          { productId: '', qty: '1' },
          { productId: '', qty: '1' },
        ],
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const byId = new Map(products.map((p) => [p.id, p]));

  const chosen = rows.filter((r) => r.productId !== '' && Number(r.qty) > 0);
  const available =
    chosen.length === rows.length
      ? availableBundles(
          chosen.map((r) => ({
            quantity: Number(r.qty),
            stock: byId.get(r.productId)?.stock_qty ?? 0,
          })),
        )
      : null;

  const patch = (index: number, value: Partial<(typeof rows)[number]>) =>
    setRows((current) => current.map((r, i) => (i === index ? { ...r, ...value } : r)));

  function validate(): string | null {
    if (name.trim().length === 0 || name.trim().length > 120)
      return 'Nama paket wajib diisi (maksimal 120 karakter).';
    if (sku.trim() !== '' && !/^[A-Za-z0-9._-]{1,64}$/.test(sku.trim()))
      return 'SKU hanya boleh huruf, angka, titik, garis bawah, dan strip.';
    if (price <= 0) return 'Harga paket wajib lebih dari nol.';
    if (rows.length < 2) return 'Paket minimal berisi dua produk berbeda.';
    if (rows.some((r) => r.productId === '')) return 'Pilih produk untuk setiap komponen.';
    if (new Set(rows.map((r) => r.productId)).size !== rows.length)
      return 'Produk yang sama tidak boleh dipilih dua kali.';
    if (rows.some((r) => !/^[1-9]\d{0,2}$/.test(r.qty)))
      return 'Jumlah komponen harus bilangan bulat 1 sampai 999.';
    if (isActive && rows.some((r) => !byId.get(r.productId)?.is_active))
      return 'Paket aktif tidak boleh memakai produk nonaktif.';
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const invalid = validate();
    if (invalid) return setError(invalid);
    setError(undefined);
    setBusy(true);
    const res = await saveBundle({
      organizationId,
      bundleId: bundle?.id ?? null,
      name: name.trim(),
      sku: sku.trim() || null,
      price: toDecimalString(price),
      isActive,
      components: rows.map((r) => ({ product_id: r.productId, quantity: Number(r.qty) })),
    });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog
      open
      wide
      title={bundle ? `Ubah paket: ${bundle.name}` : 'Paket baru'}
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input label="Nama paket" value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="SKU (opsional)" value={sku} onChange={(e) => setSku(e.target.value)} />
        <MoneyInput label="Harga paket" value={price} onChange={setPrice} />

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body font-medium">Komponen</legend>
          {rows.map((row, i) => {
            const p = byId.get(row.productId);
            return (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-caption">
                  Produk {i + 1}
                  <select
                    className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body"
                    value={row.productId}
                    onChange={(e) => patch(i, { productId: e.target.value })}
                  >
                    <option value="">Pilih produk</option>
                    {products
                      .filter((x) => x.is_active || x.id === row.productId)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                          {x.is_active ? '' : ' (nonaktif)'}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex w-20 flex-col gap-1 text-caption">
                  Jumlah {i + 1}
                  <input
                    inputMode="numeric"
                    className="tabular h-10 rounded-sm border border-border-strong bg-surface text-center text-body"
                    value={row.qty}
                    onChange={(e) => patch(i, { qty: e.target.value.replace(/\D/g, '') })}
                  />
                </label>
                <span className="w-20 pb-2 text-caption text-ink-muted">
                  {p ? `stok ${p.stock_qty}` : ''}
                </span>
                <Button
                  variant="ghost"
                  aria-label={`Hapus komponen ${i + 1}`}
                  disabled={rows.length <= 2}
                  onClick={() => setRows((current) => current.filter((_, n) => n !== i))}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            );
          })}
          <Button
            variant="secondary"
            className="self-start"
            disabled={rows.length >= 20}
            onClick={() => setRows((current) => [...current, { productId: '', qty: '1' }])}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah komponen
          </Button>
        </fieldset>

        <p className="text-caption text-ink-muted" aria-live="polite">
          Paket yang dapat dijual dari stok saat ini: <strong>{available ?? '—'}</strong>
        </p>
        <div className="flex items-center justify-between gap-2">
          <span className="text-body">Status paket</span>
          <Switch
            label="Paket aktif"
            checked={isActive}
            onChange={setIsActive}
            offText="Nonaktif"
          />
        </div>

        {error ? (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        ) : null}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy}>
            Simpan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
