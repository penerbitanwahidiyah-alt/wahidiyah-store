import type { SaleBundle, SaleItemInput } from '../services/pos';
import type { LocalTransactionItem } from './types';

/** Bentuk baris untuk create_sale. Harga hanya dikirim untuk deteksi konflik, bukan untuk ditagihkan. */
export function toSaleItem(
  line: Pick<
    LocalTransactionItem,
    'kind' | 'product_id' | 'quantity' | 'components' | 'unit_price_decimal'
  >,
  expectPrice: boolean,
): SaleItemInput {
  const price = expectPrice ? { expected_unit_price: line.unit_price_decimal } : {};
  if (line.kind !== 'bundle') {
    return { product_id: line.product_id, quantity: line.quantity, ...price };
  }
  return {
    bundle_id: line.product_id,
    quantity: line.quantity,
    ...price,
    expected_components: (line.components ?? []).map((c) => ({
      product_id: c.product_id,
      quantity: c.quantity_per_bundle,
    })),
  };
}

/** Struk untuk paket yang masih tersimpan lokal. */
export function localBundles(items: LocalTransactionItem[]): SaleBundle[] {
  return items
    .filter((i) => i.kind === 'bundle')
    .map((i) => ({
      bundle_id: i.product_id,
      bundle_name: i.product_name,
      unit_price: i.unit_price_decimal,
      quantity: i.quantity,
      subtotal: (i.subtotal_minor / 100).toFixed(2),
      components: (i.components ?? []).map((c) => ({
        ...c,
        total_quantity: c.quantity_per_bundle * i.quantity,
      })),
    }));
}
