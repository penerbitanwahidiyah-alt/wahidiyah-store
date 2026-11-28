import { Navigate } from 'react-router-dom';
import { Card } from '../components/ui';
import { useAuth } from './auth/AuthContext';
import { MENU } from './menu';
import type { MenuId } from '@wahidiyah/shared';

export function ComingSoonPage({ menu }: { menu: MenuId }) {
  const item = MENU[menu];
  return (
    <div>
      <h1 className="text-h1">{item.label}</h1>
      <Card className="mt-6 max-w-xl">
        <p className="text-ink-muted">
          Halaman ini belum tersedia. Direncanakan di {item.availableIn ?? 'milestone berikutnya'}.
        </p>
      </Card>
    </div>
  );
}

export function ForbiddenPage() {
  return (
    <div>
      <h1 className="text-h1">Tidak ada akses</h1>
      <p className="mt-2 text-ink-muted">Anda tidak memiliki akses ke halaman ini.</p>
    </div>
  );
}

export function NotFoundRedirect() {
  return <Navigate to="/dashboard" replace />;
}
