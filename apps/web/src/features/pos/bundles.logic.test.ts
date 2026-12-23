import { describe, expect, it } from 'vitest';
import {
  addToCart,
  availableBundles,
  cartTotal,
  receiptItems,
  receiptText,
  setQty,
  shortfallLines,
  shortProducts,
} from './logic';
import type { CartLine } from './logic';

const teh: Omit<CartLine, 'qty'> = {
  productId: 'teh',
  orgId: 'o',
  orgCode: 'BTWP',
  name: 'Es Teh',
  price: 500000,
  stock: 5,
};
const paket: Omit<CartLine, 'qty'> = {
  productId: 'b1',
  kind: 'bundle',
  orgId: 'o',
  orgCode: 'BTWP',
  name: 'Paket Hemat A',
  price: 2000000,
  stock: 3,
  components: [
    { productId: 'nasi', name: 'Nasi Ayam', quantity: 1, stock: 10 },
    { productId: 'teh', name: 'Es Teh', quantity: 2, stock: 5 },
  ],
};

describe('logika keranjang paket', () => {
  it('ketersediaan mengikuti komponen paling terbatas', () => {
    expect(availableBundles(paket.components!)).toBe(2);
    expect(availableBundles([{ quantity: 1, stock: -3 }])).toBe(0);
    expect(availableBundles([])).toBe(0);
  });

  it('paket tetap satu baris; jumlah dan total memakai harga paket', () => {
    let cart = addToCart(addToCart([], paket), paket);
    expect(cart).toHaveLength(1);
    expect(cartTotal(cart)).toBe(4000000);
    cart = setQty(cart, 'b1', 3);
    expect(cartTotal(cart)).toBe(6000000);
  });

  it('kebutuhan stok menjumlahkan produk satuan dan komponen paket', () => {
    const cart = addToCart(setQty(addToCart([], paket), 'b1', 2), teh);
    expect(shortProducts(cart).size).toBe(0);
    const over = setQty(cart, 'teh', 2);
    expect(shortProducts(over).get('teh')).toMatchObject({ need: 6, stock: 5 });
    expect(shortfallLines(over)).toHaveLength(2);
  });

  it('struk: satu baris komersial dengan rincian isi', () => {
    const items = receiptItems(
      [],
      [
        {
          bundle_id: 'b1',
          bundle_name: 'Paket Hemat A',
          unit_price: '20000.00',
          quantity: 1,
          subtotal: '20000.00',
          components: [
            {
              product_id: 'nasi',
              product_name: 'Nasi Ayam',
              quantity_per_bundle: 1,
              total_quantity: 1,
            },
            {
              product_id: 'teh',
              product_name: 'Es Teh',
              quantity_per_bundle: 1,
              total_quantity: 1,
            },
          ],
        },
      ],
    );
    expect(items).toHaveLength(1);
    const text = receiptText({
      receiptNo: 'BTWP-00001',
      createdAt: '23/12/2026',
      cashier: null,
      items,
      total: 2000000,
      received: 2000000,
      change: 0,
    });
    expect(text).toContain('Paket Hemat A  1 x');
    expect(text).toContain('  Nasi Ayam x 1');
    expect(text).toContain('  Es Teh x 1');
  });
});
