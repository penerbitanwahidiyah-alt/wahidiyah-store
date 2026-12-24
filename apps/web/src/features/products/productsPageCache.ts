import type { CategoryRow, ProductRow } from '../../services/products';

/** Data terakhir per organisasi, supaya daftar langsung tampil saat halaman dibuka lagi. */
export const productsPageCache = new Map<
  string,
  { products: ProductRow[]; categories: CategoryRow[] }
>();
