import { can, canUseCombined } from '@wahidiyah/shared';
import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../../app/auth/AuthContext';
import { Button } from '../../../components/ui';
import { showToast } from '../../../lib/toast';
import {
  reportFinance,
  reportSales,
  type FinanceReport,
  type SalesReport,
} from '../../../services/reports';
import { listAllTransactions } from '../../../services/reportExport';
import { wibRangeToIso } from '../../inventory/logic';

export function PdfExport({
  from,
  to,
  canFinance,
}: {
  from: string;
  to: string;
  canFinance: boolean;
}) {
  const { context, selectedOrgId } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!context) return null;
  const combined = !selectedOrgId && canUseCombined(context);
  const orgs = context.memberships
    .filter((m) => can(context, m.organization_id, 'report.view'))
    .filter((m) => (selectedOrgId ? m.organization_id === selectedOrgId : combined))
    .map((m) => ({ id: m.organization_id, code: m.code, name: m.name }));

  async function run() {
    const range = wibRangeToIso(from, to);
    if (!range.fromIso || !range.toIso || from > to)
      return showToast('error', 'Periksa tanggal dari dan sampai.');
    setBusy(true);
    try {
      const [sales, finance, tx] = await Promise.all([
        reportSales(selectedOrgId, range.fromIso, range.toIso),
        canFinance ? reportFinance(selectedOrgId, from, to) : null,
        listAllTransactions({
          orgIds: orgs.map((o) => o.id),
          fromIso: range.fromIso,
          toIso: range.toIso,
        }),
      ]);
      if (!sales.ok) return showToast('error', `PDF gagal: ${sales.message}`);
      if (finance && !finance.ok) return showToast('error', `PDF gagal: ${finance.message}`);
      if (!tx.ok) return showToast('error', `PDF gagal: ${tx.message}`);
      const [{ buildPdf }, { buildSections }] = await Promise.all([
        import('./buildPdf'),
        import('./sections'),
      ]);
      const sections = buildSections({
        sales: sales.report as SalesReport,
        finance: finance ? (finance.report as FinanceReport) : null,
        rows: tx.rows,
        orgs,
        genderVisible: context!.profile.role === 'super_admin',
      });
      const name = orgs.length === 1 ? orgs[0]!.code : 'Gabungan';
      buildPdf(sections, [
        `Periode: ${from} s.d. ${to} (WIB)`,
        `Organisasi: ${orgs.map((o) => o.name).join(', ')}`,
        `Dibuat: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`,
      ]).save(`Laporan_${name}_${from}_${to}.pdf`);
    } catch {
      showToast('error', 'PDF gagal dibuat. Coba persempit periode.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" loading={busy} disabled={!orgs.length} onClick={() => void run()}>
      <BookOpen className="h-4 w-4" aria-hidden="true" />
      Unduh PDF
    </Button>
  );
}
