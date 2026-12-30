import { useEffect, useMemo, useRef, useState } from 'react';
import { canUseCombined, visibleMenus } from '@wahidiyah/shared';
import type { MenuId } from '@wahidiyah/shared';
import {
  LogOut,
  Menu as MenuIcon,
  X,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { AnimatePresence, motion, useAnimate, useReducedMotion } from 'motion/react';
import { useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { Button } from '../components/ui';
import RubberSegment from '../components/ui/RubberSegment';
import { cn } from '../lib/cn';
import { useIsMobile } from '../lib/useIsMobile';
import { useLenis } from '../lib/useLenis';
import { SyncStatusChip } from '../offline/SyncStatusChip';
import { startSyncEngine } from '../offline/syncEngine';
import { useAuth } from './auth/AuthContext';
import { MENU } from './menu';
import { MobileDock } from './MobileNav';
import { SessionChip } from './SessionChip';
import storeLogo from '../assets/logo-wahidiyah-store.png';
import { ToastContainer } from '../components/ui/ToastContainer';

/** Padanan `--ease-soft` di index.css: cubic-bezier(0.2, 0, 0, 1). */
const EASE_SOFT: [number, number, number, number] = [0.2, 0, 0, 1];

/**
 * Membekukan elemen rute saat dipasang, supaya halaman yang sedang keluar tetap menampilkan
 * kontennya sendiri, bukan konten halaman tujuan.
 */
function FrozenOutlet() {
  const outlet = useOutlet();
  const [frozen] = useState(outlet);
  return frozen;
}

/** Transisi ciut/lebar sidebar desktop: satu durasi dan easing untuk semua bagian. */
const SIDEBAR_TRANSITION =
  'duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none';

/** Label yang memudar dan menyempit (bukan dicabut dari DOM) saat sidebar diciutkan. */
const SIDEBAR_LABEL =
  'overflow-hidden whitespace-nowrap transition-[opacity,max-width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none';

/** Elemen yang boleh menerima fokus di dalam drawer (untuk perangkap Tab). */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Rute aktif untuk sebuah menu: halaman itu sendiri atau turunannya. */
const isMenuActive = (pathname: string, id: MenuId) =>
  pathname === MENU[id].path || pathname.startsWith(`${MENU[id].path}/`);

/** Label menu pada segmen: memudar dan menyempit (tetap di DOM) saat sidebar diciutkan. */
const SEGMENT_LABEL =
  'overflow-hidden whitespace-nowrap transition-[opacity,max-width,margin] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none';

/** Logo toko: meregang lalu memantul (efek rubber) setiap sidebar diciutkan atau dilebarkan. */
function SidebarLogo({ compact, rubber }: { compact: boolean; rubber: boolean }) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const reduceMotion = useReducedMotion();
  const previous = useRef(compact);

  useEffect(() => {
    if (previous.current === compact) return;
    previous.current = compact;
    if (!rubber || reduceMotion || !scope.current) return;
    const squeeze = [1, 0.88, 1.06, 0.98, 1];
    const stretch = [1, 1.12, 0.95, 1.02, 1];
    // Menciut: tertekan dari samping lalu memanjang; melebar: kebalikannya.
    void animate(
      scope.current,
      { scaleX: compact ? squeeze : stretch, scaleY: compact ? stretch : squeeze },
      { duration: 0.5, ease: EASE_SOFT },
    );
  }, [compact, rubber, reduceMotion, animate, scope]);

  return (
    <div
      ref={scope}
      className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white p-0"
    >
      <img
        src={storeLogo}
        alt="Logo Wahidiyah Store"
        className="h-full w-full rounded-2xl object-cover"
      />
    </div>
  );
}

/**
 * Kerangka aplikasi:
 * - Sidebar desktop
 * - Sidebar geser untuk mobile
 * - Topbar dengan breadcrumb
 * - Pemilih organisasi
 * - Profil dan logout
 */
export function AppShell() {
  const { context, selectedOrgId, setSelectedOrgId, signOut } = useAuth();

  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const reduceMotion = useReducedMotion();
  const orgIdsKey = context?.memberships.map((m) => m.organization_id).join(',') ?? '';
  const orgIds = useMemo(() => (orgIdsKey ? orgIdsKey.split(',') : []), [orgIdsKey]);
  const userId = context?.profile.id ?? '';

  useEffect(() => {
    if (!userId) return;
    return startSyncEngine({ userId, organizationIds: orgIds });
  }, [userId, orgIds]);

  // Drawer tertutup otomatis saat rute berubah (termasuk tombol Back/Forward browser).
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Selama drawer mobile terbuka: kunci scroll latar, Escape menutup, Tab terjebak di dalam drawer,
  // fokus dipindah ke drawer lalu dikembalikan ke pemicu saat ditutup, dan drawer menutup bila
  // layar melebar ke desktop. Semua dibersihkan di cleanup (aman untuk StrictMode).
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const panel = drawerRef.current;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel?.focus();

    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panel) return;

      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const active = document.activeElement;
      if (!panel.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const desktopQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)') : null;
    const onDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileMenuOpen(false);
    };
    desktopQuery?.addEventListener('change', onDesktop);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      desktopQuery?.removeEventListener('change', onDesktop);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      previouslyFocused?.focus();
    };
  }, [mobileMenuOpen]);

  // Smooth scroll hanya untuk mouse/trackpad, di luar POS (/kasir), dan bila reduced motion mati.
  // Dipanggil setelah efek drawer supaya lebar scrollbar terbaca sebelum Lenis dihentikan.
  useLenis(!reduceMotion && !pathname.startsWith('/kasir'), mobileMenuOpen);

  const drawerEnter = { duration: reduceMotion ? 0 : 0.2, ease: EASE_SOFT };
  const drawerExit = { duration: reduceMotion ? 0 : 0.16, ease: EASE_SOFT };
  const pageEnter = { duration: reduceMotion ? 0 : 0.18, ease: EASE_SOFT };
  const pageExit = { duration: reduceMotion ? 0 : 0.12, ease: EASE_SOFT };

  if (!context) return null;

  const kasirMode = pathname.startsWith('/kasir');
  const combinedAllowed = canUseCombined(context);
  const menus = visibleMenus(context, selectedOrgId);

  const activeItem = Object.values(MENU).find(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
  );

  const fullName = context.profile.full_name || 'Admin';
  const initial = fullName.charAt(0).toUpperCase();

  const renderSidebar = (mobile = false, collapsed = false) => {
    // Hanya sidebar desktop yang bisa diciutkan; drawer mobile selalu penuh.
    const compact = collapsed && !mobile;
    const labelState = compact ? 'max-w-0 opacity-0' : 'max-w-48 opacity-100';

    // Seluruh menu utama dipilih lewat satu RubberSegment vertikal; thumb bergerak atas–bawah.
    // Item aktif mengikuti rute, jadi tetap benar saat halaman dibuka langsung lewat URL.
    const segmentValue = menus.find((id) => isMenuActive(pathname, id)) ?? '';
    const segmentItems = menus.map((id) => {
      const item = MENU[id];
      const Icon = item.icon;
      return {
        value: id,
        icon: (
          <span
            aria-hidden="true"
            title={compact ? item.label : undefined}
            className="inline-flex shrink-0"
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          </span>
        ),
        label: (
          <span
            className={cn(
              SEGMENT_LABEL,
              compact ? 'ml-0 max-w-0 opacity-0' : 'ml-3 max-w-48 opacity-100',
            )}
          >
            {item.label}
          </span>
        ),
      };
    });

    return (
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col overflow-hidden bg-neutral-950 text-white',
          mobile
            ? 'w-[84vw] max-w-xs rounded-r-3xl pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl'
            : 'sticky top-0 h-screen w-full',
        )}
      >
        {/* Identitas toko */}
        <div
          className={cn(
            // Padding tetap (sama dengan nav, px-3) agar logo tidak bergeser saat ciut/lebar,
            // dan sumbunya sejajar dengan ikon menu di bawahnya.
            'flex h-20 shrink-0 items-center gap-3 overflow-hidden border-b border-white/10 px-3 py-3',
          )}
        >
          <SidebarLogo compact={compact} rubber={!mobile} />
          <div className={cn('min-w-0 flex-1', SIDEBAR_LABEL, labelState)}>
            <h2 className="truncate text-base font-bold tracking-tight">Wahidiyah Store</h2>
            <p className="mt-1 text-xs text-neutral-400">Sistem Kasir Digital</p>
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
          className="flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-3 py-5"
        >
          {/* Ciutkan / lebarkan sidebar (hanya desktop) */}
          {!mobile && (
            <button
              type="button"
              onClick={() => setDesktopSidebarCollapsed((current) => !current)}
              aria-label={collapsed ? 'Perlebar sidebar' : 'Ciutkan sidebar'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Perlebar sidebar' : undefined}
              className="mb-2 flex min-h-11 w-full items-center gap-3 overflow-hidden rounded-xl px-[18px] py-2.5 text-sm font-medium text-neutral-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <span className={cn('flex-1 text-left', SIDEBAR_LABEL, labelState)}>
                Ciutkan sidebar
              </span>
            </button>
          )}

          <p
            className={cn(
              'px-3 text-[10px] font-semibold uppercase tracking-[.18em] text-neutral-500',
              'overflow-hidden whitespace-nowrap transition-[opacity,max-height,margin]',
              SIDEBAR_TRANSITION,
              compact ? 'mb-0 max-h-0 opacity-0' : 'mb-3 max-h-6 opacity-100',
            )}
          >
            Menu utama
          </p>

          <RubberSegment
            aria-label="Menu utama"
            items={segmentItems}
            value={segmentValue}
            onChange={(value) => {
              setMobileMenuOpen(false);
              navigate(MENU[value as MenuId].path);
            }}
            orientation="vertical"
            size="lg"
            radius={12}
            inset={0}
            trackColor="transparent"
            thumbColor="var(--primary)"
            textColor="var(--text)"
            activeTextColor="var(--primary-fg)"
            className="sidebar-dark !bg-transparent !shadow-none w-full [--rs-gap:4px] [--rs-item-gap:0px]"
          />
        </nav>

        {/* Profil dan informasi akun */}
        <div className="border-t border-white/10 p-3">
          <div
            className={cn(
              // Padding horizontal tetap agar avatar sejajar dengan logo dan ikon menu.
              'flex items-center gap-3 overflow-hidden rounded-xl bg-white/5 px-2 py-3',
            )}
          >
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-neutral-950"
              title={compact ? fullName : undefined}
            >
              {initial}
            </div>

            <div className={cn('min-w-0 flex-1', SIDEBAR_LABEL, labelState)}>
              <p className="truncate text-sm font-medium text-white">{fullName}</p>
              <p className="text-xs text-neutral-400">Akun aktif</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Keluar dari akun"
            title={compact ? 'Keluar dari akun' : undefined}
            className="mt-3 flex w-full items-center gap-3 overflow-hidden rounded-xl px-[19px] py-3 text-sm font-medium text-neutral-300 transition-colors hover:bg-red-500/10 hover:text-red-400"
          >
            <LogOut size={18} className="shrink-0" aria-hidden="true" />
            <span className={cn(SIDEBAR_LABEL, labelState)}>Keluar dari akun</span>
          </button>
        </div>
      </aside>
    );
  };

  return (
    <div className="flex min-h-screen bg-bg">
      {/* Sidebar desktop */}
      {!kasirMode && (
        <div
          className={cn(
            'hidden shrink-0 lg:block',
            'transition-[width]',
            SIDEBAR_TRANSITION,
            desktopSidebarCollapsed ? 'w-20' : 'w-64',
          )}
        >
          {renderSidebar(false, desktopSidebarCollapsed)}
        </div>
      )}
      {/* Area utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}

        <header
          className={cn(
            'sticky top-0 z-30 flex shrink-0 flex-wrap items-center',
            'gap-x-2 gap-y-2 border-b border-border bg-bg px-4',
            'pt-[env(safe-area-inset-top)] pb-2',
            'sm:px-6 sm:py-2',
            'lg:h-20 lg:min-h-20 lg:flex-nowrap lg:gap-3 lg:py-0',
          )}
        >
          {/* Baris pertama: navigasi dan akun */}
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
              <span className="hidden text-ink-muted sm:inline">Wahidiyah Store</span>

              <ChevronRight size={15} className="hidden shrink-0 text-ink-muted sm:block" />

              <span className="truncate font-semibold text-ink">
                {activeItem?.label ?? 'Dashboard'}
              </span>
            </div>
          </div>

          {/* Identitas akun */}
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden max-w-36 truncate text-sm font-medium text-ink md:block">
              {fullName}
            </span>

            <div
              aria-hidden="true"
              className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-neutral-950 text-sm font-semibold text-white sm:hidden"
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

          {/* Status dan informasi organisasi */}
          <div
            className={cn(
              'flex w-full min-w-0 flex-wrap items-center gap-2',
              'lg:ml-auto lg:w-auto lg:flex-nowrap lg:justify-end',
            )}
          >
            <div className="hidden sm:block">
              {context.memberships.length > 1 || combinedAllowed ? (
                <label className="flex items-center gap-2 text-xs text-ink-muted">
                  Organisasi
                  <select
                    className="h-9 max-w-36 rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink"
                    value={selectedOrgId ?? '__all__'}
                    onChange={(e) =>
                      setSelectedOrgId(e.target.value === '__all__' ? null : e.target.value)
                    }
                  >
                    {combinedAllowed && <option value="__all__">Gabungan</option>}

                    {context.memberships.map((m) => (
                      <option key={m.organization_id} value={m.organization_id}>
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
                  setSelectedOrgId(e.target.value === '__all__' ? null : e.target.value)
                }
              >
                {combinedAllowed && <option value="__all__">Gabungan</option>}

                {context.memberships.map((m) => (
                  <option key={m.organization_id} value={m.organization_id}>
                    {m.code}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Isi halaman */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pathname}
              data-page-transition=""
              // Tanpa geser di POS: transform akan menggeser bilah "fixed" di dalam halaman.
              initial={{ opacity: 0, y: reduceMotion || kasirMode ? 0 : 6 }}
              animate={{ opacity: 1, y: 0, transition: pageEnter }}
              exit={{ opacity: 0, transition: pageExit }}
            >
              <FrozenOutlet />
            </motion.div>
          </AnimatePresence>

          {/* Ruang kosong agar isi paling bawah tidak tertutup dock melayang. */}
          {!kasirMode && isMobile ? (
            <div aria-hidden="true" className="h-[calc(5rem+env(safe-area-inset-bottom))]" />
          ) : null}
        </main>
      </div>

      {/* Sidebar mobile */}
      <AnimatePresence>
        {!kasirMode && mobileMenuOpen && (
          <motion.div
            key="mobile-drawer"
            className="fixed inset-0 z-50 flex overflow-hidden lg:hidden"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: drawerExit }}
          >
            <motion.button
              type="button"
              aria-label="Tutup menu navigasi"
              tabIndex={-1}
              className="absolute inset-0 bg-black/60"
              onClick={() => setMobileMenuOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: drawerExit }}
              transition={drawerEnter}
            />

            <motion.div
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Menu navigasi"
              tabIndex={-1}
              className="relative z-10 h-full outline-none"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%', transition: drawerExit }}
              transition={drawerEnter}
            >
              {renderSidebar(true)}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dock menu melayang (khusus ponsel); di Kasir disembunyikan karena layar penuh */}
      {!kasirMode && isMobile && <MobileDock menus={menus} />}

      <ToastContainer />
    </div>
  );
}
