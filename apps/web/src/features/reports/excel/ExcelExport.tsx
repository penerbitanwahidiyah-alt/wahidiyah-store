import { can, canUseCombined, type Gender } from '@wahidiyah/shared';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../../app/auth/AuthContext';
import { Button } from '../../../components/ui';
import { showToast } from '../../../lib/toast';
import { listAllTransactions } from '../../../services/reportExport';
import { wibRangeToIso } from '../../inventory/logic';

const field =
  'h-10 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-body text-ink';
const label = 'flex min-w-0 flex-col gap-1.5 text-caption font-medium text-ink-muted';

/** Ekspor Excel: periode dari halaman Laporan, ditambah filter khusus ekspor. */
export function ExcelExport({ from, to }: { from: string; to: string }) {
  const { context, selectedOrgId } = useAuth();
  const [status, setStatus] = useState('');
  const [gender, setGender] = useState<Gender | 'unset' | ''>('');
  const [receipt, setReceipt] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!context) return null;

  const isSuper = context.profile.role === 'super_admin';
  const accessible = context.memberships
    .filter((m) => can(context, m.organization_id, 'report.view'))
    .map((m) => ({ id: m.organization_id, code: m.code, name: m.name }));
  const combined = !selectedOrgId && canUseCombined(context);
  const selected = accessible.filter((o) =>
    selectedOrgId ? o.id === selectedOrgId : combined && !excluded.includes(o.id),
  );

  async function run() {
    const range = wibRangeToIso(from, to);
    if (!range.fromIso || !range.toIso || from > to)
      return showToast('error', 'Periksa tanggal dari dan sampai.');
    setBusy(true);
    try {
      const result = await listAllTransactions({
        orgIds: accessible.map((o) => o.id),
        fromIso: range.fromIso,
        toIso: range.toIso,
        status: status || undefined,
        gender: (isSuper && gender) || undefined,
        receiptQuery: receipt,
      });
      if (!result.ok) return showToast('error', `Ekspor gagal: ${result.message}`);
      const { buildWorkbook } = await import('./buildWorkbook');
      const logo = await fetch('/icon-192.png')
        .then((r) => (r.ok ? r.arrayBuffer() : undefined))
        .catch(() => undefined);
      const labels = { male: 'Laki-laki', female: 'Perempuan', unset: 'Belum diisi' };
      const workbook = buildWorkbook({
        rows: result.rows,
        orgs: accessible,
        selectedIds: selected.map((o) => o.id),
        from,
        to,
        filters: `Status: ${status ? (status === 'voided' ? 'Void' : 'Selesai') : 'Semua'}; Gender kasir: ${gender && isSuper ? labels[gender] : 'Semua'}; Nomor struk: ${receipt.trim() || 'Semua'}`,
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
    <section
      aria-labelledby="excel-export-title"
      className="mb-5 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="excel-export-title" className="text-h3">
        Ekspor Excel
      </h2>
      <p className="mb-4 mt-1 text-caption text-ink-muted">
        Memakai periode di atas. Filter berikut hanya berlaku untuk file Excel.
      </p>
      {combined ? (
        <fieldset className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
          <legend className="mb-1.5 text-caption font-medium text-ink-muted">Organisasi</legend>
          {accessible.map((o) => (
            <label key={o.id} className="flex min-h-8 items-center gap-2 text-body">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--primary)]"
                checked={!excluded.includes(o.id)}
                onChange={(e) =>
                  setExcluded(
                    e.target.checked ? excluded.filter((x) => x !== o.id) : [...excluded, o.id],
                  )
                }
              />
              {o.name}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className={`${label} sm:w-44`}>
          Status
          <select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Semua</option>
            <option value="completed">Selesai</option>
            <option value="voided">Void</option>
          </select>
        </label>
        {isSuper ? (
          <label className={`${label} sm:w-44`}>
            Gender kasir
            <select
              className={field}
              value={gender}
              onChange={(e) => setGender(e.target.value as Gender | '')}
            >
              <option value="">Semua</option>
              <option value="male">Laki-laki</option>
              <option value="female">Perempuan</option>
              <option value="unset">Belum diisi</option>
            </select>
          </label>
        ) : null}
        <label className={`${label} sm:min-w-48 sm:max-w-sm sm:flex-1`}>
          Nomor struk
          <input
            className={field}
            placeholder="Semua struk"
            value={receipt}
            onChange={(e) => setReceipt(e.target.value)}
          />
        </label>
        <Button
          variant="secondary"
          className="border-primary sm:ml-auto"
          loading={busy}
          disabled={!selected.length}
          onClick={() => void run()}
        >
          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          Unduh Excel
        </Button>
      </div>
    </section>
  );
}
