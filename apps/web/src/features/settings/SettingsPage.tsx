import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Card } from '../../components/ui';
import { cn } from '../../lib/cn';
import { AuditLogPanel } from './AuditLogPanel';
import { GeneralSettings } from './GeneralSettings';

const TABS = [
  { id: 'umum', label: 'Umum' },
  { id: 'visibilitas', label: 'Visibilitas Publik' },
  { id: 'kategori', label: 'Kategori Pengeluaran' },
  { id: 'audit', label: 'Audit Log' },
  { id: 'sesi', label: 'Sesi dan Keamanan' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function Placeholder({ children }: { children: string }) {
  return (
    <Card className="max-w-xl">
      <p className="text-ink-muted">{children}</p>
    </Card>
  );
}

/** W-19. Hanya Super Admin (rute dan backend). Tab yang bergantung modul lain menyebut milestone-nya. */
export function SettingsPage() {
  const [tab, setTab] = useState<TabId>('umum');
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(e: KeyboardEvent, index: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    const target = TABS[next]!;
    setTab(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <div>
      <h1 className="mb-6 text-h1">Pengaturan</h1>
      <div
        role="tablist"
        aria-label="Pengaturan sistem"
        className="mb-6 flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'h-10 rounded-t-md px-4 text-body',
              tab === t.id
                ? 'border-b-2 border-primary font-medium text-ink'
                : 'text-ink-muted hover:bg-surface-2',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'umum' ? <GeneralSettings /> : null}
        {tab === 'visibilitas' ? (
          <Placeholder>
            Pengaturan visibilitas data publik tersedia di Milestone 10 bersama aplikasi mobile.
          </Placeholder>
        ) : null}
        {tab === 'kategori' ? (
          <Placeholder>
            Pengelolaan kategori pengeluaran tersedia di Milestone 7 bersama modul keuangan.
          </Placeholder>
        ) : null}
        {tab === 'audit' ? <AuditLogPanel /> : null}
        {tab === 'sesi' ? (
          <Placeholder>
            Masa berlaku sesi dan kebijakan kata sandi (minimal 10 karakter) saat ini diatur di
            konfigurasi Supabase Auth. Pengaturan dari aplikasi dan MFA untuk Super Admin dikerjakan
            di Milestone 11.
          </Placeholder>
        ) : null}
      </div>
    </div>
  );
}
