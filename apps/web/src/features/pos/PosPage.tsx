import { can, formatIDR } from '@wahidiyah/shared';
import { ImageOff, Lock, Minus, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Card, Skeleton } from '../../components/ui';
import { cn } from '../../lib/cn';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { currentSessionStatus } from '../../services/finance';
import { createSale, listSaleProducts } from '../../services/pos';
import type { SaleProduct, SaleResult } from '../../services/pos';
import { listCategories, signedImageUrls } from '../../services/products';
import type { CategoryRow } from '../../services/products';
import { PaymentDialog } from './PaymentDialog';
import { Receipt } from './Receipt';
import {
  addToCart,
  cartSignature,
  cartTotal,
  lineSubtotal,
  nextKey,
  setQty,
  shortfallLines,
} from './logic';
import type { CartLine, KeyState } from './logic';

type Load =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; products: SaleProduct[]; categories: CategoryRow[] };

/** W-03 Kasir. Tablet-first; harga final selalu dihitung ulang server (POS-6). */
export function PosPage() {
  const { context, selectedOrgId: orgId } = useAuth();
  const org = context?.memberships.find((m) => m.organization_id === orgId) ?? null;
  const canOversell = Boolean(context && orgId && can(context, orgId, 'pos.oversell'));

  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const [images, setImages] = useState<Record<string, string>>({});
  const [sessionOpen, setSessionOpen] = useState<boolean | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState<string>();
  const [done, setDone] = useState<SaleResult | null>(null);
  const keyRef = useRef<KeyState | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    if (!orgId) return;
    const [p, c, s] = await Promise.all([
      listSaleProducts(orgId),
      listCategories(orgId),
      currentSessionStatus(orgId),
    ]);
    if (!p.ok) return setLoad({ phase: 'error', message: p.message });
    setLoad({
      phase: 'ready',
      products: p.products,
      categories: c.ok ? c.categories.filter((x) => x.is_active) : [],
    });
    setSessionOpen(s.ok ? s.status === 'open' : null);
    const paths = p.products.map((x) => x.image_path).filter((x): x is string => x !== null);
    setImages(await signedImageUrls(paths));
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const total = cartTotal(cart);
  const short = shortfallLines(cart);
  const locked = sessionOpen === false;
  const blockedByStock = short.length > 0 && !canOversell;
  const canPay = cart.length > 0 && !locked && !blockedByStock;

  // Pintasan: "/" fokus pencarian, F2 bayar.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing =
        e.target instanceof HTMLElement &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'F2' && canPay && !paying) {
        e.preventDefault();
        setPaying(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canPay, paying]);

  const visible = useMemo(() => {
    if (load.phase !== 'ready') return [];
    const term = search.trim().toLowerCase();
    return load.products.filter(
      (p) =>
        (term === '' || p.name.toLowerCase().includes(term)) &&
        (category === '' || p.category_id === category),
    );
  }, [load, search, category]);

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Kasir</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk berjualan.
        </p>
      </div>
    );
  }

  function add(p: SaleProduct) {
    if (locked) return;
    setCart((c) =>
      addToCart(c, {
        productId: p.id,
        name: p.name,
        price: priceToMinor(p.price),
        stock: p.stock_qty,
      }),
    );
  }

  async function confirm(receivedDecimal: string, reason: string | null) {
    if (busy || !orgId) return;
    setBusy(true);
    setPayError(undefined);
    // Kunci idempotency dipertahankan untuk keranjang yang sama (coba ulang aman), baru bila isi berubah.
    keyRef.current = nextKey(keyRef.current, cartSignature(cart, reason ?? ''), () =>
      crypto.randomUUID(),
    );
    const res = await createSale({
      organizationId: orgId,
      idempotencyKey: keyRef.current.key,
      items: cart.map((l) => ({ product_id: l.productId, quantity: l.qty })),
      amountReceived: receivedDecimal,
      oversellReason: reason,
    });
    setBusy(false);
    if (res.ok) {
      keyRef.current = null;
      setDone(res.sale);
      setPaying(false);
      setCart([]);
      void reload();
    } else {
      setPayError(res.message);
      if (res.definitive) keyRef.current = null;
    }
  }

  if (done) {
    const sale = done;
    return (
      <div className="mx-auto max-w-md">
        <Card className="mb-4 text-center">
          <p className="text-h2 text-success">Transaksi berhasil</p>
          <p className="tabular mt-2 text-pos-total">
            Kembalian {formatIDR(priceToMinor(sale.change_amount))}
          </p>
          <p className="mt-1 text-caption text-ink-muted">No. {sale.receipt_no}</p>
          {sale.has_oversell ? (
            <div className="mt-2">
              <Badge tone="warning">Melebihi stok tercatat</Badge>
            </div>
          ) : null}
        </Card>
        <Receipt
          data={{
            orgName: org?.name ?? '',
            receiptNo: sale.receipt_no,
            createdAt: formatDateTimeWIB(sale.created_at),
            cashier: sale.created_by_name,
            items: sale.items.map((i) => ({
              name: i.product_name,
              qty: i.quantity,
              unitPrice: priceToMinor(i.unit_price),
              subtotal: priceToMinor(i.subtotal),
            })),
            total: priceToMinor(sale.total_amount),
            received: priceToMinor(sale.amount_received),
            change: priceToMinor(sale.change_amount),
          }}
        />
        <div className="mt-4 flex justify-center">
          <Button size="lg" onClick={() => setDone(null)}>
            Transaksi baru
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-h1">
          Kasir {org ? <span className="text-ink-muted">· {org.code}</span> : null}
        </h1>
        <Link to="/dashboard" className="text-body underline">
          ← Keluar dari Kasir
        </Link>
      </div>

      {locked ? (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-md bg-warning-soft px-4 py-3 text-warning"
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          Kas belum dibuka. Hubungi Super Admin untuk membuka kas.
        </div>
      ) : null}

      <div
        className={cn(
          'grid gap-4 lg:grid-cols-[2fr_1fr]',
          locked && 'pointer-events-none opacity-50',
        )}
      >
        <section aria-label="Produk">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Cari produk</span>
              <Search className="absolute left-3 top-3 h-4 w-4 text-ink-muted" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                placeholder="Cari produk ( / )"
                className="h-12 w-64 rounded-md border border-border-strong bg-surface pl-9 pr-3 text-body-lg"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div role="group" aria-label="Kategori" className="flex flex-wrap gap-1">
              {[{ id: '', name: 'Semua' }, ...(load.phase === 'ready' ? load.categories : [])].map(
                (c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={category === c.id}
                    onClick={() => setCategory(c.id)}
                    className={cn(
                      'h-12 rounded-full border px-4 text-body',
                      category === c.id
                        ? 'border-primary bg-primary text-primary-fg'
                        : 'border-border-strong bg-surface hover:bg-surface-2',
                    )}
                  >
                    {c.name}
                  </button>
                ),
              )}
            </div>
          </div>

          {load.phase === 'loading' ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-32" />
              ))}
            </div>
          ) : load.phase === 'error' ? (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
            >
              {load.message}{' '}
              <Button variant="secondary" onClick={() => void reload()}>
                Coba lagi
              </Button>
            </div>
          ) : visible.length === 0 ? (
            <p className="text-ink-muted">
              {load.products.length === 0
                ? 'Belum ada produk aktif.'
                : 'Tidak ada produk yang cocok.'}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {visible.map((p) => {
                const out = p.stock_qty <= 0;
                const disabled = out && !canOversell;
                const url = p.image_path ? images[p.image_path] : undefined;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => add(p)}
                      aria-label={`Tambah ${p.name}`}
                      className="flex min-h-32 w-full flex-col items-start gap-1 rounded-lg border border-border bg-surface p-3 text-left shadow-sm hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {url ? (
                        <img
                          src={url}
                          alt=""
                          className="h-12 w-12 rounded-sm object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <ImageOff className="h-6 w-6 text-ink-muted" aria-hidden="true" />
                      )}
                      <span className="text-body font-medium">{p.name}</span>
                      <span className="tabular text-pos-price">
                        {formatIDR(priceToMinor(p.price))}
                      </span>
                      {out ? (
                        <Badge tone="danger">HABIS</Badge>
                      ) : (
                        <span className="text-caption text-ink-muted">stok {p.stock_qty}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside aria-label="Keranjang" className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-3 text-h3">Keranjang</h2>
          {cart.length === 0 ? (
            <p className="text-ink-muted">Ketuk produk untuk menambah.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {cart.map((l) => (
                <li key={l.productId} className="border-b border-border pb-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{l.name}</span>
                    <span className="tabular">{formatIDR(lineSubtotal(l))}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1">
                    <Button
                      variant="secondary"
                      aria-label={`Kurangi ${l.name}`}
                      onClick={() => setCart((c) => setQty(c, l.productId, l.qty - 1))}
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <input
                      aria-label={`Jumlah ${l.name}`}
                      inputMode="numeric"
                      className="tabular h-10 w-14 rounded-sm border border-border-strong text-center"
                      value={l.qty}
                      onChange={(e) =>
                        setCart((c) =>
                          setQty(c, l.productId, Number(e.target.value.replace(/\D/g, ''))),
                        )
                      }
                    />
                    <Button
                      variant="secondary"
                      aria-label={`Tambah ${l.name} satu`}
                      onClick={() => setCart((c) => setQty(c, l.productId, l.qty + 1))}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label={`Hapus ${l.name}`}
                      onClick={() => setCart((c) => setQty(c, l.productId, 0))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  {l.qty > l.stock ? (
                    <p className="mt-1 text-caption text-warning">
                      {canOversell
                        ? `Melebihi stok (${l.stock}); butuh alasan saat bayar.`
                        : `Stok tidak cukup (${l.stock}).`}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-body">Total</span>
            <span className="tabular text-pos-total" data-testid="cart-total">
              {formatIDR(total)}
            </span>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="secondary"
              size="lg"
              disabled={cart.length === 0}
              onClick={() => setCart([])}
            >
              Kosongkan
            </Button>
            <Button size="lg" className="flex-1" disabled={!canPay} onClick={() => setPaying(true)}>
              Bayar (F2)
            </Button>
          </div>
          {blockedByStock ? (
            <p className="mt-2 text-caption text-danger">
              Kurangi jumlah produk yang melebihi stok untuk melanjutkan.
            </p>
          ) : null}
        </aside>
      </div>

      {paying ? (
        <PaymentDialog
          total={total}
          needsReason={short.length > 0}
          busy={busy}
          error={payError}
          onClose={() => {
            setPaying(false);
            setPayError(undefined);
          }}
          onConfirm={(received, reason) => void confirm(received, reason)}
        />
      ) : null}
    </div>
  );
}
