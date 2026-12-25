import { can, formatIDR, toDecimalString } from '@wahidiyah/shared';
import {
  CloudOff,
  Clock,
  ImageOff,
  Lock,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { Badge, Button, Card, Skeleton } from '../../components/ui';
import { cn } from '../../lib/cn';
import { formatDateTimeWIB } from '../../lib/format';
import { priceToMinor } from '../../lib/price';
import { useIsMobile } from '../../lib/useIsMobile';
import {
  cacheBundlesForOrgs,
  cacheCategoriesForOrg,
  cacheProductsForOrgs,
  cacheSessionStatus,
  loadLocalBundles,
  loadLocalPosCatalog,
} from '../../offline/masterSync';
import { localBundles, toSaleItem } from '../../offline/saleLines';
import {
  discardUnsyncedLocalSale,
  getPendingQtyByProduct,
  markSaleFailed,
  markSaleSynced,
  saveSaleAtomically,
} from '../../offline/storage';
import { listBundles } from '../../services/bundles';
import type { BundleRow } from '../../services/bundles';
import { currentSessionStatus } from '../../services/finance';
import { createSale, listAllSaleProducts, listSaleProducts } from '../../services/pos';
import type { SaleProduct, SaleResult } from '../../services/pos';
import { listCategories, signedImageUrls } from '../../services/products';
import { PaymentDialog } from './PaymentDialog';
import { Receipt } from './Receipt';
import {
  addToCart,
  allocateReceived,
  availableBundles,
  cartSignature,
  cartTotal,
  groupByOrg,
  lineSubtotal,
  nextKey,
  receiptItems,
  setQty,
  shortfallLines,
  shortProducts,
  stockUsage,
} from './logic';
import type { CartLine, KeyState } from './logic';

/** Nilai filter khusus; tidak bisa bertabrakan dengan nama kategori buatan pengguna. */
const BUNDLE_FILTER = '\u0000paket';

interface Sellable {
  orgId: string;
  code: string;
  name: string;
}
type Load =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | {
      phase: 'ready';
      products: SaleProduct[];
      usingOfflineSnapshot?: boolean;
      snapshotAt?: string | null;
    };
interface DoneEntry {
  orgCode: string;
  sale: SaleResult;
  pendingSync: boolean;
}
interface Done {
  sales: DoneEntry[];
  receivedMinor: number;
  changeMinor: number;
}

/**
 * W-03 Kasir. Pembungkus ini memasang ulang layar (key) setiap organisasi berganti, sehingga keranjang,
 * dialog pembayaran, struk, dan kunci idempotensi SELALU dimulai dari nol: keranjang satu organisasi
 * tidak pernah terkirim ke organisasi lain.
 */
export function PosPage() {
  const { selectedOrgId } = useAuth();
  return <PosScreen key={selectedOrgId ?? 'gabungan'} orgId={selectedOrgId} />;
}

function PosScreen({ orgId }: { orgId: string | null }) {
  const { context } = useAuth();
  const combined = orgId === null;

  // Organisasi tempat pengguna boleh menjual: satu organisasi, atau (mode Gabungan) semua yang berizin pos.sell.
  const sellable: Sellable[] = useMemo(() => {
    if (!context) return [];
    return context.memberships
      .filter((m) =>
        combined ? can(context, m.organization_id, 'pos.sell') : m.organization_id === orgId,
      )
      .map((m) => ({ orgId: m.organization_id, code: m.code, name: m.name }));
  }, [context, combined, orgId]);
  const orgById = useMemo(() => new Map(sellable.map((o) => [o.orgId, o])), [sellable]);

  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [sessionOpen, setSessionOpen] = useState<Record<string, boolean | null>>({});
  const [salesSession, setSalesSession] = useState<Record<string, string | null | undefined>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState<string>();
  const [done, setDone] = useState<Done | null>(null);
  const [saved, setSaved] = useState<SaleResult[]>([]);
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  const keysRef = useRef<Record<string, KeyState>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const cartRef = useRef<HTMLElement>(null);
  const mobile = useIsMobile();

  const reload = useCallback(async () => {
    if (sellable.length === 0) return setLoad({ phase: 'ready', products: [] });
    const ids = sellable.map((o) => o.orgId);
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    if (!isBrowserOffline) {
      try {
        const [p, cats, statuses, b] = await Promise.all([
          combined ? listAllSaleProducts(ids) : listSaleProducts(ids[0]!),
          Promise.all(ids.map((id) => listCategories(id))),
          Promise.all(ids.map((id) => currentSessionStatus(id))),
          listBundles(ids),
        ]);
        if (p.ok) {
          if (b.ok) {
            await cacheBundlesForOrgs(ids, b.bundles).catch(() => undefined);
            setBundles(b.bundles.filter((x) => x.is_active));
          } else {
            setBundles(await loadLocalBundles(ids).catch(() => []));
          }

          const normalized = p.products.map((x) => ({
            ...x,
            organization_id: x.organization_id ?? ids[0]!,
          }));

          // Cache master snapshot ke IndexedDB tanpa menimpa antrean lokal yang belum sinkron.
          await cacheProductsForOrgs(ids, normalized).catch(() => undefined);
          for (let i = 0; i < ids.length; i++) {
            const c = cats[i];
            if (c?.ok) await cacheCategoriesForOrg(ids[i]!, c.categories).catch(() => undefined);
            const st = statuses[i];
            if (st?.ok)
              await cacheSessionStatus(ids[i]!, st.status, st.openedAt, st.salesSessionId).catch(
                () => undefined,
              );
          }

          const pendingByProduct = await getPendingQtyByProduct(ids).catch(
            () => ({}) as Record<string, number>,
          );
          const effectiveProducts = normalized.map((x) => ({
            ...x,
            stock_qty: x.stock_qty - (pendingByProduct[x.id] ?? 0),
          }));

          setLoad({ phase: 'ready', products: effectiveProducts, usingOfflineSnapshot: false });
          const names: Record<string, string> = {};
          for (const c of cats)
            if (c.ok) for (const x of c.categories) if (x.is_active) names[x.id] = x.name;
          setCategoryNames(names);
          setSessionOpen(
            Object.fromEntries(
              ids.map((id, i) => [id, statuses[i]!.ok ? statuses[i]!.status === 'open' : null]),
            ),
          );
          setSalesSession(
            Object.fromEntries(
              ids.map((id, i) => [id, statuses[i]!.ok ? statuses[i]!.salesSessionId : undefined]),
            ),
          );
          const paths = normalized.map((x) => x.image_path).filter((x): x is string => x !== null);
          setImages(await signedImageUrls(paths));
          return;
        }

        // Gagal memuat dari server: cek apakah ada snapshot lokal di IndexedDB.
        const local = await loadLocalPosCatalog(ids);
        if (local.products.length > 0 || local.lastSyncedAt !== null) {
          setBundles(await loadLocalBundles(ids).catch(() => []));
          const names: Record<string, string> = {};
          for (const c of local.categories) if (c.is_active) names[c.id] = c.name;
          setCategoryNames(names);
          setSessionOpen(
            Object.fromEntries(
              ids.map((id) => [
                id,
                local.sessionStatuses[id] === 'open'
                  ? true
                  : local.sessionStatuses[id] === 'closed'
                    ? false
                    : null,
              ]),
            ),
          );
          setSalesSession(local.salesSessions);
          setLoad({
            phase: 'ready',
            products: local.products,
            usingOfflineSnapshot: true,
            snapshotAt: local.lastSyncedAt,
          });
          return;
        }

        return setLoad({ phase: 'error', message: p.message });
      } catch {
        // Fallback ke snapshot lokal di bawah.
      }
    }

    const local = await loadLocalPosCatalog(ids);
    if (local.products.length > 0 || local.lastSyncedAt !== null) {
      setBundles(await loadLocalBundles(ids).catch(() => []));
      const names: Record<string, string> = {};
      for (const c of local.categories) if (c.is_active) names[c.id] = c.name;
      setCategoryNames(names);
      setSessionOpen(
        Object.fromEntries(
          ids.map((id) => [
            id,
            local.sessionStatuses[id] === 'open'
              ? true
              : local.sessionStatuses[id] === 'closed'
                ? false
                : null,
          ]),
        ),
      );
      setSalesSession(local.salesSessions);
      setLoad({
        phase: 'ready',
        products: local.products,
        usingOfflineSnapshot: true,
        snapshotAt: local.lastSyncedAt,
      });
      return;
    }

    setLoad({
      phase: 'error',
      message:
        'Aplikasi sedang offline dan belum ada snapshot produk lokal. Hubungkan internet sekali untuk memuat katalog.',
    });
  }, [sellable, combined]);

  useEffect(() => {
    void reload();

    const onOnline = () => {
      setIsOnline(true);
      void reload();
    };
    const onOffline = () => setIsOnline(false);
    const onSyncDone = () => void reload();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('wahidiyah:sync-complete', onSyncDone);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('wahidiyah:sync-complete', onSyncDone);
    };
  }, [reload]);

  const canOversellOrg = useCallback(
    (id: string) => Boolean(context && can(context, id, 'pos.oversell')),
    [context],
  );
  // POS hanya aktif bila Sesi Kas DAN Sesi Penjualan aktif; server tetap menegakkan aturan yang sama.
  const lockReason = useCallback(
    (id: string): 'cash' | 'sales' | 'unknown' | null => {
      if (sessionOpen[id] === false) return 'cash';
      if (salesSession[id] === null) return 'sales';
      if (load.phase !== 'ready') return null;
      return sessionOpen[id] === true && typeof salesSession[id] === 'string' ? null : 'unknown';
    },
    [load.phase, sessionOpen, salesSession],
  );
  const isLocked = useCallback((id: string) => lockReason(id) !== null, [lockReason]);

  const total = cartTotal(cart);
  const short = shortfallLines(cart);
  const lockedInCart = cart.filter((l) => isLocked(l.orgId));
  const blockedByStock = isOnline && short.some((l) => !canOversellOrg(l.orgId));

  const canPay = cart.length > 0 && lockedInCart.length === 0 && !blockedByStock;

  const allLocked = sellable.length > 0 && sellable.every((o) => isLocked(o.orgId));
  const someLocked = sellable.some((o) => isLocked(o.orgId));
  const lockedCodes = (reason: 'cash' | 'sales' | 'unknown') =>
    sellable.filter((o) => lockReason(o.orgId) === reason).map((o) => o.code);
  const allFor = (reason: 'cash' | 'sales' | 'unknown') =>
    lockedCodes(reason).length === sellable.length;
  const lockMessage = allFor('cash')
    ? 'Kas belum dibuka. Hubungi Super Admin untuk membuka kas.'
    : allFor('sales')
      ? 'Sesi penjualan belum dibuka. Hubungi Super Admin untuk membuka sesi penjualan.'
      : allFor('unknown')
        ? 'Status sesi kas dan sesi penjualan belum terverifikasi. Hubungkan internet lalu muat ulang.'
        : [
            ['Kas belum dibuka', lockedCodes('cash')] as const,
            ['Sesi penjualan belum dibuka', lockedCodes('sales')] as const,
            ['Sesi belum terverifikasi', lockedCodes('unknown')] as const,
          ]
            .filter(([, codes]) => codes.length > 0)
            .map(([text, codes]) => `${text} untuk: ${codes.join(', ')}.`)
            .join(' ') + ' Produk organisasi itu tidak dapat dijual.';

  const shortStock = shortProducts(cart);
  // Baris produk biasa cukup menampilkan angka stok; bila terkait paket, sebutkan produknya.
  const shortText = (l: CartLine) =>
    l.kind !== 'bundle' && (shortStock.get(l.productId)?.need ?? 0) === l.qty
      ? String(l.stock)
      : stockUsage(l)
          .filter((c) => shortStock.has(c.productId))
          .map((c) => `${c.name}: ${shortStock.get(c.productId)!.stock}`)
          .join(', ');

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

  const categoryChips = useMemo(
    () => [...new Set(Object.values(categoryNames))].sort(),
    [categoryNames],
  );
  const visible = useMemo(() => {
    if (load.phase !== 'ready') return [];
    const term = search.trim().toLowerCase();
    return load.products.filter(
      (p) =>
        (term === '' || p.name.toLowerCase().includes(term)) &&
        (category === '' || (p.category_id !== null && categoryNames[p.category_id] === category)),
    );
  }, [load, search, category, categoryNames]);

  // Stok komponen diambil dari daftar produk (sudah dikurangi antrean lokal). Komponen yang tidak
  // ada di katalog aktif membuat paket tidak dapat dijual.
  const sellableBundles = useMemo(() => {
    if (load.phase !== 'ready') return [];
    const products = new Map(load.products.map((p) => [p.id, p]));
    return bundles
      .filter((b) => orgById.has(b.organization_id))
      .map((b) => {
        const components = b.components.map((c) => ({
          productId: c.product_id,
          name: products.get(c.product_id)?.name ?? c.product_name,
          quantity: c.quantity,
          stock: products.get(c.product_id)?.stock_qty ?? 0,
        }));
        const complete = b.components.every((c) => products.has(c.product_id));
        return { bundle: b, components, complete, available: availableBundles(components) };
      });
  }, [load, bundles, orgById]);
  const visibleBundles = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (category !== '' && category !== BUNDLE_FILTER) return [];
    return sellableBundles.filter(
      ({ bundle }) =>
        term === '' ||
        bundle.name.toLowerCase().includes(term) ||
        (bundle.sku ?? '').toLowerCase().includes(term),
    );
  }, [sellableBundles, search, category]);

  if (sellable.length === 0) {
    return (
      <div>
        <h1 className="text-h1">Kasir</h1>
        <p className="mt-2 text-ink-muted">
          Anda tidak memiliki izin berjualan di organisasi mana pun.
        </p>
      </div>
    );
  }

  function add(p: SaleProduct) {
    const id = p.organization_id!;
    const org = orgById.get(id);
    if (!org || isLocked(id)) return;
    setCart((c) =>
      addToCart(c, {
        productId: p.id,
        orgId: id,
        orgCode: org.code,
        name: p.name,
        price: priceToMinor(p.price),
        stock: p.stock_qty,
      }),
    );
  }

  function addBundle({ bundle, components, available }: (typeof sellableBundles)[number]) {
    const id = bundle.organization_id;
    const org = orgById.get(id);
    if (!org || isLocked(id)) return;
    setCart((c) =>
      addToCart(c, {
        productId: bundle.id,
        kind: 'bundle',
        components,
        orgId: id,
        orgCode: org.code,
        name: bundle.name,
        price: priceToMinor(bundle.price),
        stock: available,
      }),
    );
  }

  async function confirm(receivedMinor: number, reason: string | null) {
    if (busy || !context) return;
    const groups = groupByOrg(cart);
    const allocation = allocateReceived(
      groups.map((g) => g.total),
      receivedMinor,
    );
    if (!allocation) return setPayError('Uang diterima kurang dari total.');
    setBusy(true);
    setPayError(undefined);

    const okSales: DoneEntry[] = [];
    const failed: Array<{ orgCode: string; message: string; canQueueOffline?: boolean }> = [];

    // Satu penjualan per organisasi (organization_id tidak pernah dicampur); berurutan agar pesan jelas.
    for (const [i, g] of groups.entries()) {
      const hasGroupOversell = shortfallLines(g.lines).length > 0;
      const groupReason = hasGroupOversell
        ? (reason ??
          (isOnline ? null : 'Penjualan offline; alasan otomatis saat transaksi dibuat.'))
        : null;
      const key = nextKey(
        keysRef.current[g.orgId] ?? null,
        cartSignature(g.lines, groupReason ?? ''),
        () => crypto.randomUUID(),
      );
      keysRef.current[g.orgId] = key;

      // Identitas sesi penjualan ditetapkan saat transaksi dibuat dan tidak pernah diganti saat sinkron.
      const salesSessionId = key.salesSessionId ?? salesSession[g.orgId];
      if (typeof salesSessionId !== 'string') {
        failed.push({ orgCode: g.orgCode, message: 'Sesi penjualan belum dibuka.' });
        continue;
      }

      // Langkah 1 (Wajib Offline-First): Simpan atomik ke IndexedDB + antrean sinkronisasi terlebih dahulu.
      let localTxId = key.localTxId;
      let queueId = key.queueId;
      let localReceiptNo = '';
      let clientCreatedAt = new Date().toISOString();
      const saleLines = g.lines.map((l) => ({
        kind: l.kind,
        product_id: l.productId,
        quantity: l.qty,
        unit_price_decimal: toDecimalString(l.price),
        components: l.components?.map((c) => ({
          product_id: c.productId,
          product_name: c.name,
          quantity_per_bundle: c.quantity,
        })),
      }));

      if (!localTxId || !queueId) {
        const savedLocal = await saveSaleAtomically({
          transactionId: key.key,
          idempotencyKey: key.key,
          organizationId: g.orgId,
          orgCode: g.orgCode,
          userId: context.profile.id,
          cashierName: context.profile.full_name,
          salesSessionId,
          items: g.lines.map((l, n) => ({
            productId: l.productId,
            productName: l.name,
            unitPriceMinor: l.price,
            quantity: l.qty,
            kind: l.kind,
            components: saleLines[n]!.components,
          })),
          receivedMinor: allocation[i]!,
          hasOversell: hasGroupOversell,
          oversellReason: groupReason,
        });
        if (!savedLocal.ok) {
          failed.push({ orgCode: g.orgCode, message: savedLocal.message });
          continue;
        }
        localTxId = savedLocal.transaction.id;
        queueId = savedLocal.queueEntry.id;
        localReceiptNo = savedLocal.transaction.local_receipt_no;
        clientCreatedAt = savedLocal.transaction.client_created_at;
        keysRef.current[g.orgId] = { ...key, localTxId, queueId, salesSessionId };
      }

      if (!isOnline) {
        // Mode Offline: transaksi aman tersimpan di IndexedDB dan ditandai menunggu sinkronisasi.
        const totalDecimal = toDecimalString(g.total);
        const receivedDecimal = toDecimalString(allocation[i]!);
        const changeDecimal = toDecimalString(allocation[i]! - g.total);
        okSales.push({
          orgCode: g.orgCode,
          pendingSync: true,
          sale: {
            transaction_id: localTxId,
            receipt_no: localReceiptNo || `LOKAL-${g.orgCode}`,
            status: 'pending_sync',
            total_amount: totalDecimal,
            amount_received: receivedDecimal,
            change_amount: changeDecimal,
            has_oversell: hasGroupOversell,
            created_at: clientCreatedAt,
            created_by_name: context.profile.full_name,
            replayed: false,
            items: g.lines
              .filter((l) => l.kind !== 'bundle')
              .map((l) => ({
                product_id: l.productId,
                product_name: l.name,
                unit_price: toDecimalString(l.price),
                quantity: l.qty,
                subtotal: toDecimalString(lineSubtotal(l)),
              })),
            bundles: localBundles(
              g.lines.map((l, n) => ({
                ...saleLines[n]!,
                id: `${localTxId}:${l.productId}`,
                transaction_id: localTxId!,
                organization_id: g.orgId,
                product_name: l.name,
                unit_price_minor: l.price,
                subtotal_minor: lineSubtotal(l),
              })),
            ),
          },
        });
        delete keysRef.current[g.orgId];
        continue;
      }

      // Mode Online: kirim ke Supabase setelah tersimpan lokal, tandai tersinkron hanya bila dikonfirmasi server.
      const res = await createSale({
        organizationId: g.orgId,
        idempotencyKey: key.key,
        items: saleLines.map((l) => toSaleItem(l, false)),
        amountReceived: toDecimalString(allocation[i]!),
        oversellReason: groupReason,
        salesSessionId,
      });

      if (res.ok) {
        await markSaleSynced(queueId, localTxId, {
          serverTransactionId: res.sale.transaction_id,
          serverReceiptNo: res.sale.receipt_no,
          syncedAt: res.sale.synced_at ?? undefined,
        });
        okSales.push({
          orgCode: g.orgCode,
          pendingSync: false,
          sale: res.sale,
        });
        delete keysRef.current[g.orgId];
      } else {
        if (res.definitive) {
          // Penolakan pasti sebelum konfirmasi: hapus draf antrean agar kasir bisa memperbaiki keranjang dengan kunci baru.
          await discardUnsyncedLocalSale(localTxId, res.message);
          delete keysRef.current[g.orgId];
          failed.push({ orgCode: g.orgCode, message: res.message });
        } else {
          // Jaringan putus di tengah pengiriman: pertahankan antrean lokal + kunci idempotency yang sama.
          await markSaleFailed(queueId, localTxId, res.message, Date.now() + 2000, 1);
          failed.push({ orgCode: g.orgCode, message: res.message, canQueueOffline: true });
        }
      }
    }
    setBusy(false);
    window.dispatchEvent(new CustomEvent('wahidiyah:queue-changed'));

    const okOrgIds = new Set(
      groups.filter((g) => okSales.some((s) => s.orgCode === g.orgCode)).map((g) => g.orgId),
    );
    if (failed.length === 0) {
      setDone({
        sales: okSales,
        receivedMinor,
        changeMinor: okSales.reduce((s, x) => s + priceToMinor(x.sale.change_amount), 0),
      });
      setSaved([]);
      setPaying(false);
      setCart([]);
      void reload();
      return;
    }
    // Sebagian gagal: yang sudah tersimpan keluar dari keranjang, sisanya tetap untuk dicoba lagi.
    if (okSales.length > 0) {
      setCart((c) => c.filter((l) => !okOrgIds.has(l.orgId)));
      setSaved((s) => [...s, ...okSales.map((x) => x.sale)]);
    }
    const savedText =
      okSales.length > 0
        ? ` Sudah tersimpan: ${okSales.map((x) => `${x.orgCode} (${x.sale.receipt_no})`).join(', ')}; jangan diulang.`
        : '';
    const failText = failed
      .map((f) => (combined ? `${f.orgCode}: ${f.message}` : f.message))
      .join(' ');
    setPayError(`${failText}${savedText}`);
    // Paket/produk bisa berubah di server: segarkan katalog agar kasir melihat data terbaru.
    void reload();
  }

  if (done) {
    const anyPending = done.sales.some((s) => s.pendingSync);
    return (
      <div className="motion-pop-in mx-auto max-w-md">
        <Card className="mb-4 text-center">
          <p className={cn('text-h2', anyPending ? 'text-warning' : 'text-success')}>
            {anyPending ? 'Transaksi tersimpan lokal' : 'Transaksi berhasil'}
          </p>
          <p className="tabular mt-2 text-pos-total">Kembalian {formatIDR(done.changeMinor)}</p>
          <p className="mt-1 text-caption text-ink-muted">
            {done.sales.map((s) => `No. ${s.sale.receipt_no}`).join(' · ')}
          </p>
          {anyPending ? (
            <div className="mt-2 flex justify-center">
              <Badge tone="warning" icon={Clock}>
                Menunggu sinkronisasi ke server
              </Badge>
            </div>
          ) : null}
          {done.sales.some((s) => s.sale.has_oversell) ? (
            <div className="mt-2">
              <Badge tone="warning">Melebihi stok tercatat</Badge>
            </div>
          ) : null}
        </Card>
        <div className="flex flex-col gap-6">
          <Receipt
            data={{
              receiptNo: done.sales
                .map(({ orgCode, sale }) => `${orgCode}: ${sale.receipt_no}`)
                .join(' / '),

              createdAt: formatDateTimeWIB(
                done.sales.reduce(
                  (latest, entry) =>
                    entry.sale.created_at > latest ? entry.sale.created_at : latest,
                  done.sales[0]!.sale.created_at,
                ),
              ),

              cashier: done.sales[0]?.sale.created_by_name ?? null,

              items: done.sales.flatMap(({ orgCode, sale }) =>
                receiptItems(sale.items, sale.bundles, done.sales.length > 1 ? orgCode : undefined),
              ),

              total: done.sales.reduce(
                (sum, entry) => sum + priceToMinor(entry.sale.total_amount),
                0,
              ),

              received: done.sales.reduce(
                (sum, entry) => sum + priceToMinor(entry.sale.amount_received),
                0,
              ),

              change: done.sales.reduce(
                (sum, entry) => sum + priceToMinor(entry.sale.change_amount),
                0,
              ),
              pendingSync: anyPending,
            }}
          />
        </div>
        <div className="mt-4 flex justify-center">
          <Button size="lg" onClick={() => setDone(null)}>
            Transaksi baru
          </Button>
        </div>
      </div>
    );
  }

  const title = combined ? 'Gabungan' : sellable[0]!.code;
  const usingOfflineSnapshot = load.phase === 'ready' && load.usingOfflineSnapshot === true;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-h1">
          Kasir <span className="text-ink-muted">· {title}</span>
        </h1>
        <Link to="/dashboard" className="text-body underline">
          ← Keluar dari Kasir
        </Link>
      </div>

      {usingOfflineSnapshot ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-2 px-4 py-2.5 text-caption text-ink"
        >
          <CloudOff className="h-4 w-4 text-warning" aria-hidden="true" />
          <span>
            Mode offline aktif — menggunakan snapshot katalog lokal
            {load.snapshotAt ? ` (${formatDateTimeWIB(load.snapshotAt)})` : ''}. Transaksi akan
            disimpan di perangkat dan disinkronkan otomatis saat internet kembali.
          </span>
        </div>
      ) : null}

      {someLocked ? (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-md bg-warning-soft px-4 py-3 text-warning"
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          {lockMessage}
        </div>
      ) : null}
      {saved.length > 0 ? (
        <div role="status" className="mb-4 rounded-md bg-success-soft px-4 py-3 text-success">
          Sudah tersimpan: {saved.map((s) => s.receipt_no).join(', ')}. Sisa keranjang belum
          terbayar.
        </div>
      ) : null}

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-4 lg:grid-cols-[2fr_1fr]',
          mobile && cart.length > 0 && 'pb-24',
          allLocked && 'pointer-events-none opacity-50',
        )}
      >
        <section aria-label="Produk">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="relative max-sm:w-full">
              <span className="sr-only">Cari produk</span>
              <Search className="absolute left-3 top-3 h-4 w-4 text-ink-muted" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                placeholder="Cari produk ( / )"
                className="h-12 w-full sm:w-64 rounded-md border border-border-strong bg-surface pl-9 pr-3 text-body-lg"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div
              role="group"
              aria-label="Kategori"
              className="tabs-scroll flex flex-wrap gap-1 max-sm:w-full"
            >
              {['', ...(sellableBundles.length > 0 ? [BUNDLE_FILTER] : []), ...categoryChips].map(
                (name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={category === name}
                    onClick={() => setCategory(name)}
                    className={cn(
                      'h-12 rounded-full border px-4 text-body',
                      category === name
                        ? 'border-primary bg-primary text-primary-fg'
                        : 'border-border-strong bg-surface hover:bg-surface-2',
                    )}
                  >
                    {name === '' ? 'Semua' : name === BUNDLE_FILTER ? 'Paket Bundling' : name}
                  </button>
                ),
              )}
            </div>
          </div>

          {load.phase === 'loading' ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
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
          ) : visible.length === 0 && visibleBundles.length === 0 ? (
            <p className="text-ink-muted">
              {load.products.length === 0
                ? 'Belum ada produk aktif.'
                : 'Tidak ada produk yang cocok.'}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
              {visibleBundles.map((entry) => {
                const { bundle, components, complete, available } = entry;
                const id = bundle.organization_id;
                const out = available <= 0;
                const locked = isLocked(id);
                const disabled = locked || !complete || (out && !canOversellOrg(id));
                return (
                  <li key={bundle.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => addBundle(entry)}
                      aria-label={`Tambah ${bundle.name}`}
                      className="flex min-h-28 w-full flex-col items-start gap-1 rounded-lg border-2 border-primary bg-surface p-3 text-left shadow-sm transition-[background-color,transform,opacity] duration-fast ease-soft hover:bg-surface-2 enabled:active:scale-[0.97] motion-reduce:enabled:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {combined ? (
                        <Badge tone="neutral">{orgById.get(id)?.code ?? ''}</Badge>
                      ) : null}
                      <Badge tone="info" icon={Package}>
                        Paket
                      </Badge>
                      <span className="text-body font-medium">{bundle.name}</span>
                      <span className="text-caption text-ink-muted">
                        {components.map((c) => `${c.quantity}× ${c.name}`).join(' + ')}
                      </span>
                      <span className="tabular text-pos-price">
                        {formatIDR(priceToMinor(bundle.price))}
                      </span>
                      {locked ? (
                        <Badge tone="warning">Kas tertutup</Badge>
                      ) : !complete ? (
                        <Badge tone="danger">Komponen nonaktif</Badge>
                      ) : out ? (
                        <Badge tone="danger">HABIS</Badge>
                      ) : (
                        <span className="text-caption text-ink-muted">tersedia {available}</span>
                      )}
                    </button>
                  </li>
                );
              })}
              {visible.map((p) => {
                const id = p.organization_id!;
                const out = p.stock_qty <= 0;
                const locked = isLocked(id);
                const disabled = locked || (out && !canOversellOrg(id));
                const url = p.image_path ? images[p.image_path] : undefined;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => add(p)}
                      aria-label={`Tambah ${p.name}`}
                      className="flex min-h-28 w-full flex-col items-start gap-1 rounded-lg border border-border bg-surface p-3 text-left shadow-sm transition-[background-color,transform,opacity] duration-fast ease-soft hover:bg-surface-2 enabled:active:scale-[0.97] motion-reduce:enabled:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {combined ? (
                        <Badge tone="neutral">{orgById.get(id)?.code ?? ''}</Badge>
                      ) : null}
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
                      {locked ? (
                        <Badge tone="warning">Kas tertutup</Badge>
                      ) : out ? (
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

        <aside
          ref={cartRef}
          aria-label="Keranjang"
          className="scroll-mt-24 rounded-lg border border-border bg-surface p-4"
        >
          <h2 className="mb-3 text-h3">Keranjang</h2>
          {cart.length === 0 ? (
            <p className="text-ink-muted">Ketuk produk untuk menambah.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {cart.map((l) => (
                <li key={l.productId} className="motion-fade-in border-b border-border pb-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">
                      {l.name}
                      {combined ? (
                        <span className="ml-1 text-caption text-ink-muted">({l.orgCode})</span>
                      ) : null}
                    </span>
                    <span className="tabular">{formatIDR(lineSubtotal(l))}</span>
                  </div>
                  {l.kind === 'bundle' ? (
                    <p className="text-caption text-ink-muted">
                      {formatIDR(l.price)} · isi:{' '}
                      {(l.components ?? [])
                        .map((c) => `${c.name} ×${c.quantity * l.qty}`)
                        .join(', ')}
                    </p>
                  ) : null}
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
                  {short.includes(l) ? (
                    <p className="mt-1 text-caption text-warning">
                      {canOversellOrg(l.orgId)
                        ? `Melebihi stok (${shortText(l)}); butuh alasan saat bayar.`
                        : `Stok tidak cukup (${shortText(l)}).`}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {combined && cart.length > 0 ? (
            <ul aria-label="Subtotal per organisasi" className="mt-3 text-caption text-ink-muted">
              {groupByOrg(cart).map((g) => (
                <li key={g.orgId} className="flex justify-between">
                  <span>{g.orgCode}</span>
                  <span className="tabular">{formatIDR(g.total)}</span>
                </li>
              ))}
            </ul>
          ) : null}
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
          {combined && cart.length > 0 && groupByOrg(cart).length > 1 ? (
            <p className="mt-2 text-caption text-ink-muted">
              Pembayaran dipecah menjadi satu struk per organisasi.
            </p>
          ) : null}
        </aside>
      </div>

      {mobile && cart.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-lg">
          <Button
            size="lg"
            className="w-full justify-between"
            onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <span>Lihat keranjang ({cart.reduce((n, l) => n + l.qty, 0)})</span>
            <span className="tabular">{formatIDR(total)}</span>
          </Button>
        </div>
      ) : null}

      {paying ? (
        <PaymentDialog
          total={total}
          needsReason={
            short.length > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)
          }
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
