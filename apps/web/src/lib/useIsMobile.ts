import { useEffect, useState } from 'react';

/** True di layar di bawah `lg` (1024 px). Tanpa matchMedia (mis. jsdom) dianggap desktop. */
const QUERY = '(max-width: 1023px)';

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia?.(QUERY).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(QUERY);
    if (!media) return;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return mobile;
}
