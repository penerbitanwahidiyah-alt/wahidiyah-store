import { CircleCheck, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Badge } from '../components/ui';
import { currentSessionStatus } from '../services/finance';
import { useAuth } from './auth/AuthContext';

/** Chip status sesi kas organisasi aktif di top bar (UI/UX 1.4); hanya status, tanpa saldo. */
export function SessionChip() {
  const { selectedOrgId } = useAuth();
  const { pathname } = useLocation();
  const [status, setStatus] = useState<'open' | 'closed' | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!selectedOrgId) {
      setStatus(null);
      return;
    }
    void currentSessionStatus(selectedOrgId).then((res) => {
      if (!cancelled) setStatus(res.ok ? res.status : null);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedOrgId, pathname]);

  if (status === 'open') {
    return (
      <Badge tone="success" icon={CircleCheck}>
        Kas Terbuka
      </Badge>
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
