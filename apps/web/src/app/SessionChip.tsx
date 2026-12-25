import { CircleCheck, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Badge } from '../components/ui';
import { getOfflineDb, isIndexedDbSupported } from '../offline/db';
import { cacheSessionStatus } from '../offline/masterSync';
import type { LocalCashSessionSnapshot } from '../offline/types';
import { currentSessionStatus } from '../services/finance';
import { useAuth } from './auth/AuthContext';

/** Chip status sesi kas dan sesi penjualan organisasi aktif di top bar (UI/UX 1.4); hanya status, tanpa saldo. */
export function SessionChip() {
  const { selectedOrgId } = useAuth();
  const { pathname } = useLocation();
  const [status, setStatus] = useState<'open' | 'closed' | null>(null);
  const [sales, setSales] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setSales(undefined);
    if (!selectedOrgId) {
      setStatus(null);
      return;
    }
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline && isIndexedDbSupported()) {
      void getOfflineDb()
        .reference_data.get(`cash_session:${selectedOrgId}`)
        .then((row) => {
          if (!cancelled && row && row.key.startsWith('cash_session:')) {
            const snapshot = row.value as LocalCashSessionSnapshot;
            setStatus(snapshot.status);
            setSales(snapshot.sales_session_id);
          } else if (!cancelled) {
            setStatus(null);
          }
        })
        .catch(() => {
          if (!cancelled) setStatus(null);
        });
      return () => {
        cancelled = true;
      };
    }

    void currentSessionStatus(selectedOrgId).then(async (res) => {
      if (cancelled) return;
      if (res.ok) {
        setStatus(res.status);
        setSales(res.salesSessionId);
        await cacheSessionStatus(selectedOrgId, res.status, res.openedAt, res.salesSessionId).catch(
          () => undefined,
        );
        return;
      }
      // Fallback ke snapshot lokal bila jaringan terputus di tengah request.
      if (isIndexedDbSupported() && typeof navigator !== 'undefined' && !navigator.onLine) {
        const row = await getOfflineDb()
          .reference_data.get(`cash_session:${selectedOrgId}`)
          .catch(() => undefined);
        if (!cancelled && row && row.key.startsWith('cash_session:')) {
          const snapshot = row.value as LocalCashSessionSnapshot;
          setStatus(snapshot.status);
          setSales(snapshot.sales_session_id);
          return;
        }
      }
      if (!cancelled) setStatus(null);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedOrgId, pathname]);

  if (status === 'open') {
    return (
      <>
        <Badge tone="success" icon={CircleCheck}>
          Kas Terbuka
        </Badge>
        {sales === undefined ? null : sales ? (
          <Badge tone="success" icon={CircleCheck}>
            Penjualan Terbuka
          </Badge>
        ) : (
          <Badge tone="warning" icon={Lock}>
            Penjualan Tertutup
          </Badge>
        )}
      </>
    );
  }
  if (status === 'closed') {
    return (
      <Badge tone="warning" icon={Lock}>
        Kas Tertutup
      </Badge>
    );
  }
  return null;
}
