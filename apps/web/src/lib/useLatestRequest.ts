import { useCallback, useEffect, useRef } from 'react';

/**
 * Menjaga agar hanya respons permintaan TERBARU yang boleh mengubah state.
 * Panggil `begin()` sebelum request; setelah `await`, cek `isCurrent()` sebelum `setState`.
 * Respons basi (filter/organisasi sudah berganti) dan respons setelah unmount diabaikan.
 */
export function useLatestRequest(): () => () => boolean {
  const latest = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback(() => {
    latest.current += 1;
    const id = latest.current;
    return () => mounted.current && id === latest.current;
  }, []);
}
