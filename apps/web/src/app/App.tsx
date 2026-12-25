import { can, canUseCombined, visibleMenus } from '@wahidiyah/shared';
import type { MenuId } from '@wahidiyah/shared';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { CashFlowPage } from '../features/finance/CashFlowPage';
import { SessionPage } from '../features/finance/SessionPage';
import { ExpenseFormPage } from '../features/finance/ExpenseFormPage';
import { ExpensesPage } from '../features/finance/ExpensesPage';
import { FinanceOverviewPage } from '../features/finance/FinanceOverviewPage';
import { FundsPage } from '../features/finance/FundsPage';
import { IncomePage } from '../features/finance/IncomePage';
import { SalesSessionPage } from '../features/sales-sessions/SalesSessionPage';
import { SalesSessionReportPage } from '../features/sales-sessions/SalesSessionReportPage';
import { PosPage } from '../features/pos/PosPage';
import { BundlesPage } from '../features/bundles/BundlesPage';
import { TransactionDetailPage } from '../features/transactions/TransactionDetailPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { InventoryPage } from '../features/inventory/InventoryPage';
import { MovementsPage } from '../features/inventory/MovementsPage';
import { CategoriesPage } from '../features/products/CategoriesPage';
import { ProductFormPage } from '../features/products/ProductFormPage';
import { ProductsPage } from '../features/products/ProductsPage';
import { OrganizationsPage } from '../features/organizations/OrganizationsPage';
import { SecurityGate } from '../features/security/SecurityGate';
import { SettingsPage } from '../features/settings/SettingsPage';
import { UsersPage } from '../features/users/UsersPage';
import { AppShell } from './AppShell';
import { useAuth } from './auth/AuthContext';
import { MENU } from './menu';
import { ForbiddenPage, NotFoundRedirect } from './pages';
import { isRouteBlockedOffline } from '../offline/policy';
import { LoadingPage } from './LoadingPage';
import { useDelayedFlag } from '../lib/useDelayedFlag';

/** Jeda sebelum layar loading awal ditampilkan. */
const SPLASH_DELAY_MS = 350;

function FullPageMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-h2">{title}</h1>
      {children ? <div className="max-w-md text-ink-muted">{children}</div> : null}
    </main>
  );
}

/** Guard tampilan; penegakan izin sebenarnya ada di backend (AUTH-4) dan batas mode offline. */
function RequireMenu({ menu, children }: { menu: MenuId; children: ReactNode }) {
  const { context, selectedOrgId } = useAuth();
  const { pathname } = useLocation();

  if (!context) return null;

  if (!visibleMenus(context, selectedOrgId).includes(menu)) {
    return <ForbiddenPage />;
  }

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (offline) {
    const check = isRouteBlockedOffline(pathname);

    if (check.blocked) {
      return (
        <div
          role="alert"
          className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-6"
        >
          <h1 className="text-h2">Memerlukan Koneksi Internet</h1>
          <p className="mt-2 text-body text-ink-muted">{check.reason}</p>
          <p className="mt-2 text-caption text-ink-muted">
            Menu Kasir dan Transaksi Lokal tetap dapat digunakan selama offline.
          </p>
        </div>
      );
    }
  }

  return <>{children}</>;
}

/** Guard akses khusus halaman Sesi Penjualan. */
function RequireSalesSessionAccess({ children }: { children: ReactNode }) {
  const { context, selectedOrgId } = useAuth();
  const { pathname } = useLocation();

  if (!context) return null;

  const allowed = selectedOrgId
    ? visibleMenus(context, selectedOrgId).includes('keuangan')
    : canUseCombined(context) &&
      (context.profile.role === 'super_admin' ||
        context.memberships.some(
          (m) =>
            can(context, m.organization_id, 'finance.view') ||
            can(context, m.organization_id, 'finance.record'),
        ));

  if (!allowed) return <ForbiddenPage />;

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (offline) {
    const check = isRouteBlockedOffline(pathname);

    if (check.blocked) {
      return (
        <div
          role="alert"
          className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-6"
        >
          <h1 className="text-h2">Memerlukan Koneksi Internet</h1>
          <p className="mt-2 text-body text-ink-muted">{check.reason}</p>
          <p className="mt-2 text-caption text-ink-muted">
            Menu Kasir dan Transaksi Lokal tetap dapat digunakan selama offline.
          </p>
        </div>
      );
    }
  }

  return <>{children}</>;
}
/** Guard khusus laporan sesi penjualan. */
function RequireSalesSessionReportAccess({ children }: { children: ReactNode }) {
  const { context, selectedOrgId } = useAuth();

  if (!context) return null;

  const allowed = selectedOrgId
    ? can(context, selectedOrgId, 'report.view')
    : canUseCombined(context) &&
      (context.profile.role === 'super_admin' ||
        context.memberships.some((m) => can(context, m.organization_id, 'report.view')));

  if (!allowed) return <ForbiddenPage />;

  return <>{children}</>;
}
export function App() {
  const { status, mustChangePassword, signOut } = useAuth();
  const showSplash = useDelayedFlag(status === 'loading', SPLASH_DELAY_MS);

  if (status === 'config_missing') {
    return (
      <FullPageMessage title="Aplikasi belum dikonfigurasi">
        Isi <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_ANON_KEY</code> (lihat{' '}
        <code>.env.example</code>).
      </FullPageMessage>
    );
  }
  // Tunda splash: pengecekan sesi lokal biasanya selesai dalam hitungan ms, sehingga pengguna
  // yang belum login langsung melihat halaman Masuk tanpa kilatan layar loading.
  if (status === 'loading') {
    return showSplash ? <LoadingPage /> : <div className="min-h-screen bg-bg" aria-hidden="true" />;
  }
  if (status === 'no_profile') {
    return (
      <FullPageMessage title="Akun belum terdaftar">
        Akun Anda belum memiliki profil. Hubungi Super Admin.
        <div className="mt-4">
          <button className="underline" onClick={() => void signOut()}>
            Keluar
          </button>
        </div>
      </FullPageMessage>
    );
  }
  if (status === 'inactive') {
    return (
      <FullPageMessage title="Akun tidak aktif">
        Akun Anda dinonaktifkan. Hubungi Super Admin.
        <div className="mt-4">
          <button className="underline" onClick={() => void signOut()}>
            Keluar
          </button>
        </div>
      </FullPageMessage>
    );
  }
  if (status === 'error') {
    return (
      <FullPageMessage title="Terjadi kesalahan">
        Tidak dapat memuat data akun. Muat ulang halaman.
      </FullPageMessage>
    );
  }
  if (status === 'signed_out') {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // status === 'ready'
  if (mustChangePassword) return <ChangePasswordPage />;

  return (
    <SecurityGate>
      <Routes>
        <Route path="/login" element={<Navigate to="/dashboard" replace />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            path={MENU.dashboard.path}
            element={
              <RequireMenu menu="dashboard">
                <DashboardPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.pengguna.path}
            element={
              <RequireMenu menu="pengguna">
                <UsersPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.inventori.path}
            element={
              <RequireMenu menu="inventori">
                <InventoryPage />
              </RequireMenu>
            }
          />
          <Route
            path="/inventori/pergerakan"
            element={
              <RequireMenu menu="inventori">
                <MovementsPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.keuangan.path}
            element={
              <RequireMenu menu="keuangan">
                <FinanceOverviewPage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/pemasukan"
            element={
              <RequireMenu menu="keuangan">
                <IncomePage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/pengeluaran"
            element={
              <RequireMenu menu="keuangan">
                <ExpensesPage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/pengeluaran/baru"
            element={
              <RequireMenu menu="keuangan">
                <ExpenseFormPage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/cash-flow"
            element={
              <RequireMenu menu="keuangan">
                <CashFlowPage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/sesi-kas"
            element={
              <RequireMenu menu="keuangan">
                <SessionPage />
              </RequireMenu>
            }
          />
          <Route
            path="/keuangan/sesi-penjualan"
            element={
              <RequireSalesSessionAccess>
                <SalesSessionPage />
              </RequireSalesSessionAccess>
            }
          />
          <Route
            path="/keuangan/sumber-dana"
            element={
              <RequireMenu menu="keuangan">
                <FundsPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.kasir.path}
            element={
              <RequireMenu menu="kasir">
                <PosPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.transaksi.path}
            element={
              <RequireMenu menu="transaksi">
                <TransactionsPage />
              </RequireMenu>
            }
          />
          <Route
            path="/transaksi/:id"
            element={
              <RequireMenu menu="transaksi">
                <TransactionDetailPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.laporan.path}
            element={
              <RequireMenu menu="laporan">
                <ReportsPage />
              </RequireMenu>
            }
          />
          <Route
            path="/laporan/sesi-penjualan"
            element={
              <RequireSalesSessionReportAccess>
                <SalesSessionReportPage />
              </RequireSalesSessionReportAccess>
            }
          />
          <Route
            path="/laporan/sesi-penjualan/:id"
            element={
              <RequireSalesSessionReportAccess>
                <SalesSessionReportPage />
              </RequireSalesSessionReportAccess>
            }
          />
          <Route
            path={MENU.produk.path}
            element={
              <RequireMenu menu="produk">
                <ProductsPage />
              </RequireMenu>
            }
          />
          <Route
            path="/produk/kategori"
            element={
              <RequireMenu menu="produk">
                <CategoriesPage />
              </RequireMenu>
            }
          />
          <Route
            path="/produk/paket"
            element={
              <RequireMenu menu="produk">
                <BundlesPage />
              </RequireMenu>
            }
          />
          <Route
            path="/produk/baru"
            element={
              <RequireMenu menu="produk">
                <ProductFormPage />
              </RequireMenu>
            }
          />
          <Route
            path="/produk/:id"
            element={
              <RequireMenu menu="produk">
                <ProductFormPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.organisasi.path}
            element={
              <RequireMenu menu="organisasi">
                <OrganizationsPage />
              </RequireMenu>
            }
          />
          <Route
            path={MENU.pengaturan.path}
            element={
              <RequireMenu menu="pengaturan">
                <SettingsPage />
              </RequireMenu>
            }
          />
          <Route path="*" element={<NotFoundRedirect />} />
        </Route>
      </Routes>
    </SecurityGate>
  );
}
