import Lenis from 'lenis';
import { useEffect, useRef } from 'react';

/** Hanya perangkat dengan mouse/trackpad. Layar sentuh tetap memakai scroll native. */
const POINTER_FINE_QUERY = '(hover: hover) and (pointer: fine)';

/** Area scroll internal yang harus tetap native: dialog, drawer/sidebar, dan penanda manual. */
const NESTED_SCROLL_SELECTOR = 'dialog, [role="dialog"], aside, [data-lenis-prevent]';

/**
 * Smooth scroll halaman dengan Lenis.
 * - `enabled`: false -> instance dihancurkan (mis. rute POS atau reduced motion).
 * - `paused`: true -> scroll dihentikan sementara (mis. drawer mobile terbuka).
 * Aman untuk StrictMode: setiap instance dihancurkan di cleanup.
 */
export function useLenis(enabled: boolean, paused: boolean): void {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia(POINTER_FINE_QUERY).matches) return;

    const lenis = new Lenis({
      autoRaf: true,
      prevent: (node) => node.closest(NESTED_SCROLL_SELECTOR) !== null,
    });
    lenisRef.current = lenis;

    return () => {
      lenis.destroy();
      if (lenisRef.current === lenis) lenisRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const lenis = lenisRef.current;
    if (!enabled || !paused || !lenis) return;
    lenis.stop();
    return () => {
      if (lenisRef.current === lenis) lenis.start();
    };
  }, [enabled, paused]);
}
