import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../../app/auth/AuthContext';
import { Button } from '../../../components/ui';
import { showToast } from '../../../lib/toast';
import { reportFinance, type FinanceReport } from '../../../services/reports';
import { listAllTransactions } from '../../../services/reportExport';
import {
  filterLabel,
  isCustom,
  loadSales,
  transactionQuery,
  type ReportFilters,
} from '../../../services/reportFilters';

interface Props {
  filters: ReportFilters;
  orgs: Array<{ id: string; code: string; name: string }>;
  canFinance: boolean;
  disabled: boolean;
}

export function PdfExport({ filters, orgs: accessible, canFinance, disabled }: Props) {
  const { context } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!context) return null;
  const orgs = accessible.filter((o) => filters.orgIds.includes(o.id));
  const { from, to, orgId: selectedOrgId } = filters;

  async function run() {
    setBusy(true);
    try {
      const [sales, finance, tx] = await Promise.all([
        loadSales(filters),
        canFinance ? reportFinance(selectedOrgId, from, to) : null,
        listAllTransactions(transactionQuery(filters)),
      ]);
      if (!sales.ok) return showToast('error', `PDF gagal: ${sales.message}`);
      if (finance && !finance.ok) return showToast('error', `PDF gagal: ${finance.message}`);
      if (!tx.ok) return showToast('error', `PDF gagal: ${tx.message}`);
      const [{ buildPdf }, { buildSections }] = await Promise.all([
        import('./buildPdf'),
        import('./sections'),
      ]);
      const sections = buildSections({
        sales: sales.report,
        finance: finance ? (finance.report as FinanceReport) : null,
        rows: tx.rows,
        orgs,
        genderVisible: context!.profile.role === 'super_admin',
      });
      const name = orgs.length === 1 ? orgs[0]!.code : 'Gabungan';
      buildPdf(sections, [
        `Periode: ${from} s.d. ${to} (WIB)`,
        `Organisasi: ${orgs.map((o) => o.name).join(', ')}`,
        `Filter: ${filterLabel(filters)}`,
        ...(finance && isCustom(filters)
          ? ['Bagian keuangan tidak memakai filter transaksi maupun pilihan organisasi.']
          : []),
        `Dibuat: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`,
      ]).save(`Laporan_${name}_${from}_${to}.pdf`);
    } catch {
      showToast('error', 'PDF gagal dibuat. Coba persempit periode.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="secondary"
      loading={busy}
      disabled={disabled || !orgs.length}
      onClick={() => void run()}
    >
      <BookOpen className="h-4 w-4" aria-hidden="true" />
      Unduh PDF
    </Button>
  );
}
