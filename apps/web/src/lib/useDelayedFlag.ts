import { useEffect, useState } from 'react';

/** Bernilai true hanya jika `active` sudah menyala terus-menerus selama `delayMs`. */
export function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return;
    }
    const id = setTimeout(() => setElapsed(true), delayMs);
    return () => clearTimeout(id);
  }, [active, delayMs]);

  return active && elapsed;
}
