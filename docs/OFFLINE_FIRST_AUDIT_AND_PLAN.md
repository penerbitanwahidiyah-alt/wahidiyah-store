# Wahidiyah Store — Offline-First PWA Audit Report & Implementation Plan

## 1. Repository Audit Summary

### 1.1 Monorepo & Tech Stack
- **Web App (`apps/web`)**: React 18, TypeScript 5, Vite `8.3.8`, Tailwind CSS 3, `react-router-dom` 6, `@supabase/supabase-js` `2.119.2`, `lucide-react`, `motion`. Tested with Vitest `5.1.1` + Testing Library (`jsdom`).
- **Shared Package (`packages/shared`)**: Pure TypeScript domain helpers (`MinorUnits` integer-cent money arithmetic, permissions, navigation, `MyContext` helpers).
- **Backend (`supabase/`)**: 10 sequential SQL migrations (`M2`–`M11`), Edge Functions (`admin-user-management`, `public-api`), and PGlite / PostgreSQL test suite (`packages/backend-tests`, 370 PGlite tests).
- **Mobile (`apps/mobile`)**: Expo read-only public aggregate viewer (outside Windows desktop PWA POS scope).

### 1.2 Verified Database Schema & RPCs
| Domain | Tables / Views | Key Columns & Constraints | RPCs / Access Model |
|---|---|---|---|
| Auth & Orgs (`M2`, `M11`) | `profiles`, `organizations`, `organization_members` | `profiles.role` (`super_admin` \| `admin`), `is_active`, `can_view_combined`; `organization_members (user_id, organization_id, access_level, permissions[])`; `organizations (id, code, name, logo_path, is_active, created_at)` | `get_my_context()`, `set_member_access()`, `set_combined_access()`. RLS enforced on all tables (`force row level security`). |
| Catalog (`M4`) | `categories`, `products` | `products (id, organization_id, category_id, name, price numeric(14,2), image_path, is_active, stock_qty integer, low_stock_threshold, updated_at)`. `stock_qty` cannot be modified directly by clients. | RLS `can_view_org` for SELECT; `has_perm(org, 'product.manage')` for INSERT/UPDATE. |
| Inventory (`M5`) | `stock_movements`, `v_stock_status`, `v_stock_movements` | Append-only ledger (`stock_in`, `stock_out`, `adjustment`, `sale`, `void_return`). | `adjust_stock(p_product_id, p_movement_type, p_quantity, p_reason)`. |
| POS (`M6`) | `transactions`, `transaction_items`, `receipt_counters`, `v_transactions` | `transactions` has `idempotency_key uuid`, `unique(organization_id, idempotency_key)`, `cash_session_id`, `receipt_no`, `status` (`completed` \| `voided`), `has_oversell`, `oversell_reason`. `transaction_items` snapshots `product_name`, `unit_price`, `quantity`, `subtotal`. | `create_sale(p_organization_id, p_idempotency_key, p_items, p_amount_received, p_oversell_reason)`, `void_sale(p_transaction_id, p_reason)`. Server computes prices/totals strictly from `public.products`. |
| Finance (`M7`, `M8`) | `cash_sessions`, `fund_sources`, `expense_categories`, `cash_transactions`, `cash_transaction_allocations` | One `open` cash session per `organization_id` (`cash_sessions_one_open_key`). Every sale writes a `sale` `cash_transaction` allocated to `sales_proceeds`. | `current_session_status()`, `open_cash_session()`, `submit_cash_count()`, `close_cash_session()`. |
| Audit (`M3`) | `audit_logs` | Append-only immutable audit log (`sale.create`, `sale.void`, `stock.adjust`, etc.). | `write_audit()` (`SECURITY DEFINER`, internal only). |

Note: There is **no `customers` table** in the Wahidiyah Store schema; POS handles cash transactions only (`D-004`).

### 1.3 Auth, Authorization & RLS Audit
- Every table has `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` and explicit `REVOKE ALL ... FROM public, anon, authenticated`.
- `create_sale` verifies `auth.uid()`, `can_view_org(p_organization_id)`, `has_perm(p_organization_id, 'pos.sell')`, open `cash_sessions`, and `pos.oversell` (with mandatory `oversell_reason` if `stock_qty < qty`).
- `admin-user-management` Edge Function holds `SUPABASE_SERVICE_ROLE_KEY` exclusively on the server; `scripts/check-no-secrets.mjs` guards the built frontend bundle against secret leaks.

### 1.4 Existing POS Workflow & Online-Only Gaps Identified
1. **No Local Persistence (`IndexedDB`)**: `PosPage.tsx` keeps cart and `idempotencyKey` only in React memory/refs (`keysRef`). Closing Chrome or restarting Windows loses in-flight transactions and local catalog snapshots.
2. **Auth Fails Offline**: `AuthProvider.tsx` unconditionally calls `sb.rpc('get_my_context')`. When offline, this fails and renders an error screen instead of allowing authenticated cached POS access.
3. **No Master Data Caching**: `listSaleProducts`, `listCategories`, and `currentSessionStatus` fail immediately offline.
4. **No Offline Transaction Queue / Sync Engine**: `createSale` is called directly; no persistent sync queue, backoff retry, cross-tab sync lock, or conflict tracking exists.
5. **Timestamp & Conflict Metadata Gaps**:
   - `transactions` records server `created_at`, but lacks `client_created_at` (when created offline), `synced_at`, and `device_id`.
   - `categories` and `organizations` lack `updated_at` timestamps for incremental master-data sync versioning.
   - `create_sale` does not currently flag price changes (`PRICE_CONFLICT`) when an offline sale was rung up at a stale local price.
6. **PWA Gaps**:
   - `apps/web/public/manifest.webmanifest` exists (`display: standalone`), **but no Service Worker (`sw.js`) exists**—the app cannot load offline.
   - **Critical asset defect discovered**: `apps/web/public/icon-192.png` and `apps/web/public/icon-512.png` are both `150x113` pixels instead of `192x192` and `512x512` pixels, which breaks Windows/Chromium PWA installability requirements.

### 1.5 Multi-Device Conflict Scenarios Identified
1. **Concurrent Inventory Depletion**: Two PCs offline sell the remaining stock of the same product -> first syncs, second triggers `INSUFFICIENT_STOCK` or `OVERSELL_REASON_REQUIRED` on server. Must never silently succeed or overwrite server `stock_qty`.
2. **Master Data / Price Changes**: Super Admin/Manager updates price or deactivates a product on PC 1 while PC 2 is offline -> PC 2 syncs a sale created under the old snapshot price -> server detects `PRICE_CONFLICT` or `PRODUCT_INACTIVE`.
3. **Cash Session Closed Remotely**: Super Admin closes `cash_session` while a cashier PC is offline -> sync returns `SESSION_CLOSED` and parks the transaction in `conflict` until a session is reopened.
4. **Duplicate Submission / Retry**: Network drops after server commits `create_sale` before client receives response -> client retries with identical `idempotency_key` -> server returns `replayed: true` without double-deducting stock.
5. **Session Expiry / Revocation**: Refresh token expires or user is deactivated while offline -> pending transactions remain preserved in IndexedDB (`auth_required`) scoped to `user_id` until valid re-authentication.

---

## 2. Phased Implementation Plan

- **Phase 2 (Local Persistence Infrastructure)**: Install `dexie` (and `fake-indexeddb` for tests). Create `apps/web/src/offline/db.ts` and `apps/web/src/offline/storage.ts` with stores for `products`, `categories`, `reference_data`, `sales_transactions`, `transaction_items`, `payment_records`, `sync_queue`, `sync_metadata`, and `sync_logs`, plus atomic Dexie write transactions and `navigator.storage` quota monitoring.
- **Phase 3 (Offline Transaction Workflow & Session Policy)**: Add `apps/web/src/offline/authCache.ts`, `apps/web/src/offline/policy.ts`, and `apps/web/src/offline/posStore.ts`. Update `AuthProvider.tsx` to support cached `MyContext` for previously authenticated sessions while enforcing offline limits and preserving queued transactions on session expiry. Update `PosPage.tsx` and `TransactionsPage.tsx` / `TransactionDetailPage.tsx` to persist transactions to IndexedDB first and clearly distinguish local-pending vs server-synced receipts.
- **Phase 4 (Automatic Synchronization Engine)**: Implement `apps/web/src/offline/masterSync.ts` and `apps/web/src/offline/syncEngine.ts` with online/offline listeners, startup sync, periodic sync, exponential backoff, Web Locks + IndexedDB lease cross-tab mutex, idempotency-key submission, and sync failure logging.
- **Phase 5 (SQL Migration & Conflict Resolution)**: Add minimal migration `supabase/migrations/20261215000100_m12_offline_sync.sql` (`updated_at` on `categories`/`organizations`, `client_created_at`, `synced_at`, `device_id` on `transactions`, backwards-compatible `create_sale` conflict detection for `PRICE_CONFLICT`, enriched details, and PGlite tests). Add UI conflict resolution actions (oversell reason, accept updated price, retry, or explicit cancel).
- **Phase 6 (Synchronization Status UI)**: Build non-intrusive status indicator in `AppShell.tsx` + `SyncStatusDrawer.tsx` showing Online/Offline/Pending/Syncing/Synced/Failed/Conflict counts, last sync time, manual sync trigger, error history, storage quota warnings, and conflict resolution modal.
- **Phase 7 (PWA & Service Worker)**: Regenerate valid square `192x192` and `512x512` icons, add `apps/web/public/sw.js` + Vite build precache manifest injection, strict exclusion of Supabase/auth/API routes from caching, cache versioning, waiting-SW update notification banner, and optional Background Sync trigger.
- **Phase 8 (Testing & Verification)**: Add unit/integration tests for Dexie storage, offline checkout, crash/reload persistence, idempotent retry, inventory & price conflicts, session expiry, storage quota failure, and SW/PWA build validation (`typecheck`, `lint`, `build`, `check-no-secrets`, web tests, and PGlite backend tests).
