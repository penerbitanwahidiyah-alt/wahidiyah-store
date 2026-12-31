import type { MenuId } from '@wahidiyah/shared';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import RubberSegment from '../components/ui/RubberSegment';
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
 * Memakai RubberSegment yang sama dengan sidebar desktop, jadi thumb putih meregang lalu
 * memantul ke menu tujuan (bisa juga digeser dengan jari).
 */
export function MobileDock({ menus }: { menus: MenuId[] }) {
  const typing = useTextEntryFocus();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const items = dockMenus(menus);
  if (items.length === 0) return null;

  const active =
    items.find((id) => pathname === MENU[id].path || pathname.startsWith(`${MENU[id].path}/`)) ??
    '';
  const segmentItems = items.map((id) => {
    const Icon = MENU[id].icon;
    return {
      value: id,
      icon: <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />,
      label: <span className="sr-only">{MENU[id].label}</span>,
    };
  });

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
      <RubberSegment
        aria-label="Menu cepat"
        items={segmentItems}
        value={active}
        onChange={(value) => navigate(MENU[value as MenuId].path)}
        size="lg"
        radius={28}
        inset={6}
        trackColor="#0a0a0a"
        thumbColor="#ffffff"
        textColor="#d4d4d4"
        activeTextColor="#0a0a0a"
        className="pointer-events-auto max-w-full !shadow-lg ring-1 ring-white/10"
      />
    </nav>
  );
}
