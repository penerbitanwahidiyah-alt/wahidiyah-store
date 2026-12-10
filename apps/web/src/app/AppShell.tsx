import { canUseCombined, visibleMenus } from '@wahidiyah/shared';
import { LogOut } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Button } from '../components/ui';
import { cn } from '../lib/cn';
import { useAuth } from './auth/AuthContext';
import { MENU } from './menu';
import { SessionChip } from './SessionChip';

/** Kerangka umum: sidebar sadar izin + top bar dengan pemilih organisasi (UI/UX 1.4). */
export function AppShell() {
  const { context, selectedOrgId, setSelectedOrgId, signOut } = useAuth();
  const { pathname } = useLocation();
  if (!context) return null;
  const kasirMode = pathname.startsWith('/kasir');

  const combinedAllowed = canUseCombined(context);
  const menus = visibleMenus(context, selectedOrgId);

  return (
    <div className="flex min-h-screen">
      {kasirMode ? null : (
        <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col bg-surface sidebar-dark p-4">
          <p className="mb-6 px-2 text-h3">Wahidiyah Store</p>
          <nav aria-label="Navigasi utama" className="flex flex-1 flex-col gap-1 overflow-y-auto">
            {menus.map((id) => {
              const item = MENU[id];
              const Icon = item.icon;
              return (
                <NavLink
                  key={id}
                  to={item.path}
                  className={({ isActive }) =>
                    cn(
                      'flex h-10 items-center gap-3 rounded-full px-4 text-body',
                      'transition-colors duration-fast ease-soft',
                      isActive
                        ? 'bg-primary font-medium text-primary-fg'
                        : 'text-ink-muted hover:bg-surface-2',
                    )
                  }
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
          <div className="mt-4 flex items-center gap-3 rounded-full bg-surface-2 p-2 pr-4">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-body font-medium text-primary-fg"
            >
              {context.profile.full_name.charAt(0).toUpperCase()}
            </span>
            <span className="truncate text-caption text-ink-muted">Akun aktif</span>
          </div>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-border bg-bg px-6">
          <div className="flex items-center gap-3">
            {context.memberships.length > 1 || combinedAllowed ? (
              <label className="flex items-center gap-2 text-caption text-ink-muted">
                Organisasi
                <select
                  className="h-10 rounded-sm border border-border-strong bg-surface px-3 text-body text-ink"
                  value={selectedOrgId ?? '__all__'}
                  onChange={(e) =>
                    setSelectedOrgId(e.target.value === '__all__' ? null : e.target.value)
                  }
                >
                  {combinedAllowed ? <option value="__all__">Gabungan</option> : null}
                  {context.memberships.map((m) => (
                    <option key={m.organization_id} value={m.organization_id}>
                      {m.code}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="text-body font-medium">
                {context.memberships[0]?.code ?? 'Tanpa organisasi'}
              </span>
            )}
            <SessionChip />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-body">{context.profile.full_name}</span>
            <Button variant="ghost" onClick={() => void signOut()}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Keluar
            </Button>
          </div>
        </header>
        <main className="flex-1 p-8">
          {/* key = path: konten baru memudar-naik halus saat berpindah halaman (umpan balik navigasi). */}
          <div key={pathname} className="motion-rise-in">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
