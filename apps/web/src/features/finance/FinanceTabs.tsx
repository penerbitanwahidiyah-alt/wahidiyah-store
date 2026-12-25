import { can } from '@wahidiyah/shared';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../app/auth/AuthContext';
import { cn } from '../../lib/cn';

const TABS = [
  { to: '/keuangan', label: 'Ringkasan', end: true },
  { to: '/keuangan/pemasukan', label: 'Pemasukan', end: false },
  { to: '/keuangan/pengeluaran', label: 'Pengeluaran', end: false },
  { to: '/keuangan/sumber-dana', label: 'Sumber Dana', end: false },
  { to: '/keuangan/cash-flow', label: 'Cash Flow', end: false },
  { to: '/keuangan/sesi-kas', label: 'Sesi Kas', end: false },
  { to: '/keuangan/sesi-penjualan', label: 'Sesi Penjualan', end: false },
];
/** Pintasan ke laporan; hanya tampil bagi pemegang report.view. */
const REPORT_TAB = { to: '/laporan/sesi-penjualan', label: 'Laporan Sesi Penjualan', end: false };

export function FinanceTabs() {
  const { context, selectedOrgId } = useAuth();
  const canReport = Boolean(context && selectedOrgId && can(context, selectedOrgId, 'report.view'));
  const tabs = canReport ? [...TABS, REPORT_TAB] : TABS;
  return (
    <nav
      aria-label="Bagian keuangan"
      className="tabs-scroll mb-6 flex flex-wrap gap-1 border-b border-border"
    >
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cn(
              'h-10 rounded-t-md px-4 py-2 text-body transition-colors duration-fast ease-soft',
              isActive
                ? 'border-b-2 border-primary font-medium text-ink'
                : 'text-ink-muted hover:bg-surface-2',
            )
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function NeedOrganization({ title }: { title: string }) {
  return (
    <div>
      <h1 className="text-h1">{title}</h1>
      <p className="mt-2 text-ink-muted">
        Pilih salah satu organisasi di bagian atas untuk melihat data keuangan.
      </p>
    </div>
  );
}
