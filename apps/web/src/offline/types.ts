import type { MinorUnits, MyContext } from '@wahidiyah/shared';

export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict' | 'auth_required';

export type ConflictType =
  | 'insufficient_stock'
  | 'oversell_reason_required'
  | 'price_changed'
  | 'product_inactive'
  | 'bundle_changed'
  | 'bundle_inactive'
  | 'session_closed'
  | 'sales_session_closed'
  | 'sales_session_missing'
  | 'forbidden'
  | 'other';

export interface PriceConflictItem {
  product_id: string;
  product_name: string;
  expected_price: string;
  server_price: string;
}

export interface StockConflictItem {
  product_id: string;
  product_name?: string;
  requested_qty?: number;
  available_qty?: number;
}

export interface ConflictDetail {
  code: string;
  message: string;
  price_mismatches?: PriceConflictItem[];
  stock_shortfalls?: StockConflictItem[];
  inactive_product_ids?: string[];
  detected_at: string;
}

export interface LocalProduct {
  id: string;
  organization_id: string;
  category_id: string | null;
  name: string;
  /** Decimal string (e.g. "7500.50") matching numeric(14,2) */
  price: string;
  image_path: string | null;
  is_active: boolean;
  /** Server stock snapshot; never overwritten by local guesses. */
  stock_qty: number;
  low_stock_threshold: number | null;
  updated_at: string;
  synced_at: string;
}

/** Master paket beserta komposisinya (disalin dari server). */
export interface LocalBundle {
  id: string;
  organization_id: string;
  name: string;
  sku: string | null;
  price: string;
  is_active: boolean;
  components: Array<{ product_id: string; product_name: string; quantity: number }>;
  updated_at: string;
  synced_at: string;
}

export interface LocalLineComponent {
  product_id: string;
  product_name: string;
  quantity_per_bundle: number;
}

export interface LocalCategory {
  id: string;
  organization_id: string;
  name: string;
  is_active: boolean;
  updated_at: string;
  synced_at: string;
}

export interface LocalCashSessionSnapshot {
  organization_id: string;
  status: 'open' | 'closed';
  opened_at: string | null;
  session_id: string | null;
  /** string = terbuka, null = tertutup, undefined = snapshot lama (belum diketahui). */
  sales_session_id?: string | null;
  synced_at: string;
}

export interface LocalAuthContextSnapshot {
  user_id: string;
  context: MyContext;
  cached_at: string;
  last_verified_at: string;
}

export type ReferenceDataRecord =
  | { key: `cash_session:${string}`; value: LocalCashSessionSnapshot; updated_at: string }
  | { key: `auth_context:${string}`; value: LocalAuthContextSnapshot; updated_at: string }
  | { key: 'device_id'; value: { device_id: string }; updated_at: string };

export interface LocalSaleTransaction {
  /** Client-generated UUID; also serves as idempotency_key. */
  id: string;
  idempotency_key: string;
  local_receipt_no: string;
  server_transaction_id: string | null;
  server_receipt_no: string | null;
  organization_id: string;
  org_code: string;
  user_id: string;
  cashier_name: string | null;
  /** Sesi penjualan saat dibuat; tidak pernah diubah. Kosong pada antrean sebelum fitur ini. */
  sales_session_id?: string | null;
  total_minor: MinorUnits;
  received_minor: MinorUnits;
  change_minor: MinorUnits;
  has_oversell: boolean;
  oversell_reason: string | null;
  sync_status: SyncStatus;
  client_created_at: string;
  synced_at: string | null;
  device_id: string;
  conflict_type: ConflictType | null;
  conflict_detail: ConflictDetail | null;
  last_error: string | null;
}

export interface LocalTransactionItem {
  /** Composite key: `${transaction_id}:${product_id}` */
  id: string;
  transaction_id: string;
  organization_id: string;
  /** Id produk, atau id paket bila kind = 'bundle'. */
  product_id: string;
  /** Kosong pada antrean lama = produk. */
  kind?: 'product' | 'bundle';
  /** Snapshot komposisi paket saat penjualan dibuat. */
  components?: LocalLineComponent[];
  product_name: string;
  unit_price_minor: MinorUnits;
  unit_price_decimal: string;
  quantity: number;
  subtotal_minor: MinorUnits;
}

export interface LocalPaymentRecord {
  id: string;
  transaction_id: string;
  organization_id: string;
  method: 'cash';
  total_minor: MinorUnits;
  amount_received_minor: MinorUnits;
  change_minor: MinorUnits;
  amount_received_decimal: string;
  client_created_at: string;
}

export interface SyncQueueEntry {
  id: string;
  entity_type: 'sale';
  transaction_id: string;
  idempotency_key: string;
  organization_id: string;
  user_id: string;
  status: SyncStatus;
  attempts: number;
  next_retry_at: number;
  last_attempt_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SyncMetadataEntry {
  key: string;
  value: unknown;
  updated_at: string;
}

export interface SyncLogEntry {
  id?: number;
  created_at: string;
  level: 'info' | 'warn' | 'error';
  transaction_id: string | null;
  local_receipt_no: string | null;
  code: string | null;
  message: string;
}

export interface StorageHealth {
  available: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
  isLowSpace: boolean;
  isFull: boolean;
  persisted: boolean | null;
}
