import { useCallback, useEffect, useRef, useState } from 'react';
import { OfflineError, readCache, writeCache } from '../services/api';

export type PublicState<T> =
  | { phase: 'loading' }
  | { phase: 'ready'; data: T; stale: boolean; savedAt?: string }
  | { phase: 'error'; message: string };

/** Memuat data publik; bila jaringan gagal tampilkan cache terakhir (stale) dengan banner, tanpa cache tampilkan error + Coba lagi. */
export function usePublicData<T>(cacheKey: string, fetcher: () => Promise<T>) {
  const [state, setState] = useState<PublicState<T>>({ phase: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const load = useCallback(async () => {
    try {
      const data = await fetcherRef.current();
      console.log('[PUBLIC DATA]', {
        cacheKey,
        data,
        fetchedAt: new Date().toISOString(),
      });
      setState({ phase: 'ready', data, stale: false });
      void writeCache(cacheKey, data);
    } catch (e) {
      const cached = await readCache<T>(cacheKey);
      if (cached)
        setState({ phase: 'ready', data: cached.data, stale: true, savedAt: cached.savedAt });
      else
        setState({
          phase: 'error',
          message:
            e instanceof OfflineError ? 'Tidak terhubung ke internet.' : (e as Error).message,
        });
    }
  }, [cacheKey]);

  useEffect(() => {
    setState({ phase: 'loading' });
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  return { state, refresh, refreshing, retry: load };
}
