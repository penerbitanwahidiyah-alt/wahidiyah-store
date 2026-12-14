
import { useEffect, useMemo, useState } from 'react';
import { canUseCombined, visibleMenus } from '@wahidiyah/shared';
import {
  LogOut,
  Menu as MenuIcon,
  X,
  ChevronRight,
} from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Button } from '../components/ui';
import { cn } from '../lib/cn';
import { SyncStatusChip } from '../offline/SyncStatusChip';
import { startSyncEngine } from '../offline/syncEngine';
import { useAuth } from './auth/AuthContext';
import { MENU } from './menu';
import { SessionChip } from './SessionChip';
import storeLogo from '../assets/logo-wahidiyah-store.png';
import { ToastContainer } from '../components/ui/ToastContainer';

/**
 * Kerangka aplikasi:
 * - Sidebar desktop
 * - Sidebar geser untuk mobile
 * - Topbar dengan breadcrumb
 * - Pemilih organisasi
 * - Profil dan logout
 */
export function AppShell() {
  const {
    context,
    selectedOrgId,
    setSelectedOrgId,
    signOut,
  } = useAuth();

  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const orgIdsKey = context?.memberships.map((m) => m.organization_id).join(',') ?? '';
  const orgIds = useMemo(() => (orgIdsKey ? orgIdsKey.split(',') : []), [orgIdsKey]);
  const userId = context?.profile.id ?? '';

  useEffect(() => {
    if (!userId) return;
    return startSyncEngine({ userId, organizationIds: orgIds });
  }, [userId, orgIds]);

  if (!context) return null;

  const kasirMode = pathname.startsWith('/kasir');
  const combinedAllowed = canUseCombined(context);
  const menus = visibleMenus(context, selectedOrgId);

  const activeItem = Object.values(MENU).find(
    (item) =>
      pathname === item.path ||
      pathname.startsWith(`${item.path}/`),
  );

  const fullName = context.profile.full_name || 'Admin';
  const initial = fullName.charAt(0).toUpperCase();

  const renderSidebar = (mobile = false) => (
    <aside
      className={cn(
        'flex h-full w-72 shrink-0 flex-col',
        'bg-neutral-950 text-white',
        mobile ? 'shadow-2xl' : 'sticky top-0 h-screen w-64',
      )}
    >
      {/* Identitas toko */}
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-6">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white p-0">
        <img
          src={storeLogo}
          alt="Logo Wahidiyah Store"
          className="h-full w-full rounded-2xl object-cover"
          />
      </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold tracking-tight">
            Wahidiyah Store
          </h2>
          <p className="mt-1 text-xs text-neutral-400">
            Sistem Kasir Digital
          </p>
        </div>

        {mobile && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-2 text-neutral-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Tutup menu"
          >
            <X size={20} />
          </button>
        )}
      </div>

      {/* Navigasi */}
      <nav
        aria-label="Navigasi utama"
        className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-5"
      >
        <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[.18em] text-neutral-500">
          Menu utama
        </p>

        {menus.map((id) => {
          const item = MENU[id];
          const Icon = item.icon;

          return (
            <NavLink
              key={id}
              to={item.path}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 items-center gap-3 rounded-xl px-4 py-2.5',
                  'text-sm font-medium transition-all duration-200',
                  isActive
                    ? 'bg-white text-neutral-950 shadow-sm'
                    : 'text-neutral-300 hover:bg-white/10 hover:text-white',
                )
              }
            >
              <Icon
                className="h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <span className="flex-1">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Profil dan informasi akun */}
      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-neutral-950">
            {initial}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">
              {fullName}
            </p>
            <p className="text-xs text-neutral-400">
              Akun aktif
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-3 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-neutral-300 transition hover:bg-red-500/10 hover:text-red-400"
        >
          <LogOut size={18} aria-hidden="true" />
          Keluar dari akun
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex min-h-screen bg-bg">

      {/* Sidebar desktop */}
      {!kasirMode && (
        <div className="hidden lg:block">
          {renderSidebar()}
        </div>
      )}

      {/* Area utama */}
      <div className="flex min-w-0 flex-1 flex-col">

        {/* Topbar */}
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-border bg-bg px-4 pt-[env(safe-area-inset-top)] sm:gap-3 sm:px-6">

          <div className="flex min-w-0 flex-1 items-center gap-3">

            {!kasirMode && (
              <Button
                variant="secondary"
                size="icon"
                onClick={() => setMobileMenuOpen(true)}
                className="shrink-0 lg:hidden"
                aria-label="Buka menu navigasi"
                aria-expanded={mobileMenuOpen}
              >
                <MenuIcon size={20} aria-hidden="true" />
              </Button>
            )}

            {/* Breadcrumb */}
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-ink-muted sm:inline">
                Wahidiyah Store
              </span>

              <ChevronRight
                size={15}
                className="hidden shrink-0 text-ink-muted sm:block"
              />

              <span className="truncate font-semibold text-ink">
                {activeItem?.label ?? 'Dashboard'}
              </span>
            </div>
          </div>

          {/* Informasi organisasi dan akun */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">

            <div className="hidden sm:block">
              {context.memberships.length > 1 || combinedAllowed ? (
                <label className="flex items-center gap-2 text-xs text-ink-muted">
                  Organisasi

                  <select
                    className="h-9 max-w-36 rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink"
                    value={selectedOrgId ?? '__all__'}
                    onChange={(e) =>
                      setSelectedOrgId(
                        e.target.value === '__all__'
                          ? null
                          : e.target.value,
                      )
                    }
                  >
                    {combinedAllowed && (
                      <option value="__all__">Gabungan</option>
                    )}

                    {context.memberships.map((m) => (
                      <option
                        key={m.organization_id}
                        value={m.organization_id}
                      >
                        {m.code}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="text-sm font-medium text-ink">
                  {context.memberships[0]?.code ?? 'Tanpa organisasi'}
                </span>
              )}
            </div>

            <SyncStatusChip />

            <SessionChip />

            <span className="hidden max-w-36 truncate text-sm font-medium text-ink md:block">
              {fullName}
            </span>

            <div
              aria-hidden="true"
              className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-neutral-950 text-sm font-semibold text-white max-[380px]:hidden sm:hidden"
            >
              {initial}
            </div>

            <Button
              variant="ghost"
              aria-label="Keluar"
              onClick={() => void signOut()}
              className="shrink-0 max-sm:h-[44px] max-sm:w-[44px] max-sm:p-0"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Keluar</span>
            </Button>
          </div>
        </header>

        {/* Pemilih organisasi pada HP */}
        {(context.memberships.length > 1 || combinedAllowed) && (
          <div className="border-b border-border px-4 py-2 sm:hidden">
            <label className="flex items-center justify-between gap-3 text-xs text-ink-muted">
              Organisasi

              <select
                className="h-9 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink"
                value={selectedOrgId ?? '__all__'}
                onChange={(e) =>
                  setSelectedOrgId(
                    e.target.value === '__all__'
                      ? null
                      : e.target.value,
                  )
                }
              >
                {combinedAllowed && (
                  <option value="__all__">Gabungan</option>
                )}

                {context.memberships.map((m) => (
                  <option
                    key={m.organization_id}
                    value={m.organization_id}
                  >
                    {m.code}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Isi halaman */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div
            key={pathname}
            className="motion-rise-in"
          >
            <Outlet />
          </div>
        </main>
      </div>

      {/* Sidebar mobile */}
      {!kasirMode && mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu navigasi"
            className="relative z-10 h-full animate-in slide-in-from-left duration-200"
          >
            {renderSidebar(true)}
          </div>
        </div>
      )}

<ToastContainer />

    </div>
  );
}
