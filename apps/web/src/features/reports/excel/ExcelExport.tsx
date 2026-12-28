import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../../app/auth/AuthContext';
import { Button } from '../../../components/ui';
import { showToast } from '../../../lib/toast';
import { listAllTransactions } from '../../../services/reportExport';
import { filterLabel, transactionQuery, type ReportFilters } from '../../../services/reportFilters';

interface Props {
  filters: ReportFilters;
  orgs: Array<{ id: string; code: string; name: string }>;
  disabled: boolean;
}

/** Ekspor Excel memakai filter laporan yang sudah diterapkan. */
export function ExcelExport({ filters, orgs, disabled }: Props) {
  const { context } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!context) return null;
  const isSuper = context.profile.role === 'super_admin';
  const selected = orgs.filter((o) => filters.orgIds.includes(o.id));
  const { from, to } = filters;

  async function run() {
    setBusy(true);
    try {
      // Semua organisasi yang boleh diakses: dipakai grafik perbandingan.
      const result = await listAllTransactions(
        transactionQuery(
          filters,
          orgs.map((o) => o.id),
        ),
      );
      if (!result.ok) return showToast('error', `Ekspor gagal: ${result.message}`);
      const { buildWorkbook } = await import('./buildWorkbook');
      const logo = await fetch('/icon-192.png')
        .then((r) => (r.ok ? r.arrayBuffer() : undefined))
        .catch(() => undefined);
      const workbook = buildWorkbook({
        rows: result.rows,
        orgs,
        selectedIds: selected.map((o) => o.id),
        from,
        to,
        filters: filterLabel(filters),
        genderVisible: isSuper,
        generatedAt: new Date(),
        logo,
      });
      const url = URL.createObjectURL(
        new Blob([await workbook.xlsx.writeBuffer()], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      const name = selected.length === 1 ? selected[0]!.code : 'Gabungan';
      link.download = `Laporan_Transaksi_${name}_${from}_${to}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      showToast('error', 'Ekspor Excel gagal dibuat. Coba persempit periode.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="secondary"
      loading={busy}
      disabled={disabled || !selected.length}
      onClick={() => void run()}
    >
      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
      Unduh Excel
    </Button>
  );
}
