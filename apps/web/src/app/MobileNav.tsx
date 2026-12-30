import type { MenuId } from '@wahidiyah/shared';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { cn } from '../lib/cn';
import { MENU } from './menu';

/** Menu yang diprioritaskan masuk dock (maksimal 5), dari yang paling sering dipakai. */
const DOCK_PRIORITY: MenuId[] = [
  'kasir',
  'dashboard',
  'transaksi',
  'produk',
  'inventori',
  'keuangan',
  'laporan',
  'pengaturan',
  'pengguna',
  'organisasi',
];
/** Urutan tampil di dock: Kasir di tengah bila kelimanya ada. */
const DOCK_ORDER: MenuId[] = [
  'dashboard',
  'transaksi',
  'kasir',
  'produk',
  'inventori',
  'keuangan',
  'laporan',
  'pengaturan',
  'pengguna',
  'organisasi',
];

/** Memilih sampai 5 menu yang boleh dilihat pengguna untuk dock. */
export function dockMenus(menus: MenuId[], max = 5): MenuId[] {
  const allowed = new Set(menus);
  return DOCK_PRIORITY.filter((id) => allowed.has(id))
    .slice(0, max)
    .sort((a, b) => DOCK_ORDER.indexOf(a) - DOCK_ORDER.indexOf(b));
}

const NON_TEXT_INPUTS = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'];

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && !NON_TEXT_INPUTS.includes((target as HTMLInputElement).type);
}

/** True selama kolom isian sedang fokus (keyboard layar terbuka), agar dock tidak menutupi isian. */
function useTextEntryFocus(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onIn = (e: FocusEvent) => {
      if (!isTextEntry(e.target)) return;
      clearTimeout(timer);
      setTyping(true);
    };
    // Jeda singkat: pindah antar isian tidak membuat dock berkedip.
    const onOut = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTyping(false), 120);
    };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, []);
  return typing;
}

/**
 * Dock melayang di bawah layar ponsel (gaya "Dynamic Island"): pil gelap dengan 5 menu utama.
 * Menu aktif melebar dan menampilkan labelnya; yang lain hanya ikon.
 */
export function MobileDock({ menus }: { menus: MenuId[] }) {
  const typing = useTextEntryFocus();
  const items = dockMenus(menus);
  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Navigasi cepat"
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 lg:hidden',
        'pb-[calc(0.75rem+env(safe-area-inset-bottom))]',
        'transition-[transform,opacity] duration-base ease-soft',
        typing && 'translate-y-full opacity-0',
      )}
    >
      <ul className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full bg-neutral-950 p-1.5 shadow-lg ring-1 ring-white/10">
        {items.map((id) => {
          const item = MENU[id];
          const Icon = item.icon;
          return (
            <li key={id}>
              <NavLink
                to={item.path}
                aria-label={item.label}
                className={({ isActive }) =>
                  cn(
                    'flex h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-full',
                    'transition-[background-color,color,padding] duration-base ease-soft',
                    isActive
                      ? 'bg-white px-4 text-neutral-950'
                      : 'text-neutral-300 hover:bg-white/10 hover:text-white',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="hidden text-caption font-semibold min-[360px]:inline"
                      >
                        {item.label}
                      </span>
                    ) : null}
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
