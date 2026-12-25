import type { MinorUnits } from '@wahidiyah/shared';
import { formatIDR, multiplyMoney } from '@wahidiyah/shared';
import { priceToMinor } from '../../lib/price';
import type { SaleBundle } from '../../services/pos';

export const MAX_LINE_QTY = 9999;

export interface CartComponent {
  productId: string;
  name: string;
  /** Jumlah per satu paket. */
  quantity: number;
  stock: number;
}

export interface CartLine {
  /** Id produk, atau id paket bila kind = 'bundle'. */
  productId: string;
  kind?: 'product' | 'bundle';
  /** Hanya untuk paket: snapshot komposisi saat ditambahkan. */
  components?: CartComponent[];
  /** Organisasi pemilik produk (mode Gabungan memuat produk lintas organisasi). */
  orgId: string;
  orgCode: string;
  name: string;
  price: MinorUnits; // sen
  qty: number;
  stock: number;
}

export function addToCart(lines: CartLine[], product: Omit<CartLine, 'qty'>): CartLine[] {
  const existing = lines.find((l) => l.productId === product.productId);
  if (!existing) return [...lines, { ...product, qty: 1 }];
  return lines.map((l) => (l === existing ? { ...l, qty: Math.min(MAX_LINE_QTY, l.qty + 1) } : l));
}

/** Kuantitas <= 0 menghapus baris; batas atas 9999 (cermin create_sale). */
export function setQty(lines: CartLine[], productId: string, qty: number): CartLine[] {
  if (!Number.isFinite(qty) || qty <= 0) return lines.filter((l) => l.productId !== productId);
  const capped = Math.min(MAX_LINE_QTY, Math.floor(qty));
  return lines.map((l) => (l.productId === productId ? { ...l, qty: capped } : l));
}

export const lineSubtotal = (l: CartLine): MinorUnits => multiplyMoney(l.price, l.qty);
export const cartTotal = (lines: CartLine[]): MinorUnits =>
  lines.reduce((s, l) => s + lineSubtotal(l), 0);

/** Produk stok yang dipakai satu baris keranjang (paket diurai menjadi komponennya). */
export const stockUsage = (l: CartLine): CartComponent[] =>
  l.kind === 'bundle'
    ? (l.components ?? [])
    : [{ productId: l.productId, name: l.name, quantity: 1, stock: l.stock }];

/** Produk yang kebutuhannya (satuan + seluruh paket) melebihi stok. */
export function shortProducts(
  lines: CartLine[],
): Map<string, { name: string; need: number; stock: number }> {
  const demand = new Map<string, { name: string; need: number; stock: number }>();
  for (const l of lines) {
    for (const c of stockUsage(l)) {
      const d = demand.get(c.productId) ?? { name: c.name, need: 0, stock: c.stock };
      d.need += c.quantity * l.qty;
      d.stock = Math.min(d.stock, c.stock);
      demand.set(c.productId, d);
    }
  }
  return new Map([...demand].filter(([, d]) => d.need > d.stock));
}

export function shortfallLines(lines: CartLine[]): CartLine[] {
  const short = shortProducts(lines);
  return lines.filter((l) => stockUsage(l).some((c) => short.has(c.productId)));
}

/** Jumlah paket yang dapat dirakit dari stok: dibatasi komponen dengan kapasitas terkecil. */
export function availableBundles(components: Array<{ quantity: number; stock: number }>): number {
  if (components.length === 0) return 0;
  return Math.max(0, Math.min(...components.map((c) => Math.floor(c.stock / c.quantity))));
}

export const changeFor = (total: MinorUnits, received: MinorUnits): MinorUnits => received - total;

/** Kelompok baris keranjang per organisasi, urut kode organisasi (satu penjualan per organisasi saat bayar). */
export interface OrgGroup {
  orgId: string;
  orgCode: string;
  lines: CartLine[];
  total: MinorUnits;
}
export function groupByOrg(lines: CartLine[]): OrgGroup[] {
  const map = new Map<string, OrgGroup>();
  for (const l of lines) {
    const g = map.get(l.orgId) ?? { orgId: l.orgId, orgCode: l.orgCode, lines: [], total: 0 };
    g.lines.push(l);
    g.total += lineSubtotal(l);
    map.set(l.orgId, g);
  }
  return [...map.values()].sort((a, b) => a.orgCode.localeCompare(b.orgCode));
}

/**
 * Membagi uang diterima ke tiap penjualan: setiap organisasi menerima persis subtotalnya, dan sisa
 * (kembalian) dicatat pada organisasi terakhir. Mengembalikan null bila uang kurang dari jumlah semua subtotal.
 * Jumlah hasil selalu sama dengan uang diterima, sehingga tidak ada rupiah yang hilang atau berlebih.
 */
export function allocateReceived(totals: MinorUnits[], received: MinorUnits): MinorUnits[] | null {
  if (totals.length === 0) return null;
  const sum = totals.reduce((s, t) => s + t, 0);
  if (!Number.isInteger(received) || received < sum) return null;
  const result = totals.slice();
  result[result.length - 1] = received - (sum - totals[totals.length - 1]!);
  return result;
}

/**
 * Tombol cepat pembayaran: uang pas, lalu pembulatan ke atas ke kelipatan pecahan umum
 * (Rp5.000, 10.000, 20.000, 50.000, 100.000); urut naik, tanpa duplikat, maksimal empat.
 */
export function quickAmounts(total: MinorUnits): MinorUnits[] {
  if (total <= 0) return [];
  const candidates = new Set<number>();
  for (const denomRupiah of [5_000, 10_000, 20_000, 50_000, 100_000]) {
    const denom = denomRupiah * 100;
    const rounded = Math.ceil(total / denom) * denom;
    if (rounded !== total) candidates.add(rounded);
  }
  return [total, ...[...candidates].sort((x, y) => x - y)].slice(0, 4);
}

/** Tanda tangan isi keranjang: kunci idempotency baru dibuat bila isi berubah, dipertahankan bila mencoba ulang. */
export function cartSignature(lines: CartLine[], reason: string): string {
  return JSON.stringify(
    [...lines]
      .map((l) => [l.productId, l.qty])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .concat([[reason.trim(), 0]]),
  );
}

export interface KeyState {
  key: string;
  signature: string;
  localTxId?: string;
  queueId?: string;
  /** Sesi penjualan antrean lokal tersebut; percobaan ulang memakai sesi yang sama. */
  salesSessionId?: string;
}
export function nextKey(
  current: KeyState | null,
  signature: string,
  generate: () => string,
): KeyState {
  return current && current.signature === signature ? current : { key: generate(), signature };
}

export const STORE_INFO = {
  name: 'WAHIDIYAH STORE',
  address:
    'Pesantren Attahdzib (PA, Jombang, Grenggeng, Rejoagung, Kec. Ngoro, Kabupaten Jombang, Jawa Timur 61473',
  phone: '+62 815-2922-1710',
  footer: 'Terima kasih telah berbelanja',
};

export interface ReceiptData {
  receiptNo: string;
  createdAt: string;
  cashier: string | null;
  items: Array<{
    name: string;
    qty: number;
    unitPrice: MinorUnits;
    subtotal: MinorUnits;
    source?: string;
    /** Rincian isi paket (jumlah total yang diserahkan). */
    components?: Array<{ name: string; qty: number }>;
  }>;
  total: MinorUnits;
  received: MinorUnits;
  change: MinorUnits;
  voided?: boolean;
  pendingSync?: boolean;
}

export function receiptText(r: ReceiptData): string {
  const lines = [
    STORE_INFO.name,
    STORE_INFO.address,
    STORE_INFO.phone ? `Telp: ${STORE_INFO.phone}` : '',
    `No. ${r.receiptNo}`,
    r.voided ? '*** DIBATALKAN ***' : '',
    r.createdAt,
    r.cashier ? `Kasir: ${r.cashier}` : '',
    '----------------',
  ];

  for (const i of r.items) {
    lines.push(
      `${i.name}${i.source ? ` (${i.source})` : ''}  ${i.qty} x ${formatIDR(i.unitPrice)} = ${formatIDR(i.subtotal)}`,
    );
    for (const c of i.components ?? []) lines.push(`  ${c.name} x ${c.qty}`);
  }

  lines.push(
    '----------------',
    `Total: ${formatIDR(r.total)}`,
    `Tunai: ${formatIDR(r.received)}`,
    `Kembali: ${formatIDR(r.change)}`,
    '----------------',
    STORE_INFO.footer,
  );

  return lines.filter((l) => l !== '').join('\n');
}

type ReceiptLine = {
  product_name: string;
  unit_price: number | string;
  quantity: number;
  subtotal: number | string;
};

/** Baris struk: produk satuan, lalu paket sebagai satu baris komersial beserta isinya. */
export function receiptItems(
  items: ReceiptLine[],
  bundles: SaleBundle[] = [],
  source?: string,
): ReceiptData['items'] {
  return [
    ...items.map((i) => ({
      name: i.product_name,
      qty: i.quantity,
      unitPrice: priceToMinor(i.unit_price),
      subtotal: priceToMinor(i.subtotal),
      source,
    })),
    ...bundles.map((b) => ({
      name: b.bundle_name,
      qty: b.quantity,
      unitPrice: priceToMinor(b.unit_price),
      subtotal: priceToMinor(b.subtotal),
      source,
      components: b.components.map((c) => ({ name: c.product_name, qty: c.total_quantity })),
    })),
  ];
}
