import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Skeleton } from '../../components/ui';
import { loadVisibility, setVisibility } from '../../services/admin';
import type { VisibilityRow } from '../../services/admin';

const LABELS: Record<string, { label: string; hint: string }> = {
  sales_summary: {
    label: 'Total penjualan dan jumlah transaksi',
    hint: 'Angka agregat per organisasi atau gabungan.',
  },
  sales_chart: { label: 'Grafik penjualan', hint: 'Total per jam (hari ini) atau per hari.' },
  best_sellers: {
    label: 'Produk terlaris',
    hint: 'Nama produk dan jumlah terjual; tanpa harga modal.',
  },
  org_summary: { label: 'Ringkasan per organisasi', hint: 'Kartu BTWP dan BUWP di beranda.' },
  stock_info: {
    label: 'Informasi stok',
    hint: 'Hanya status Tersedia, Menipis, Habis (tanpa angka).',
  },
  finance_summary: {
    label: 'Ringkasan keuangan',
    hint: 'Total penjualan, pengeluaran bersih, saldo kas, dan status kas. Tanpa rincian pengeluaran, nota, atau nama petugas.',
  },
};

/** Sakelar data publik mobile (PUB-7). Perubahan langsung berlaku tanpa rilis ulang aplikasi dan diaudit. */
export function VisibilityPanel() {
  const [rows, setRows] = useState<VisibilityRow[] | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await loadVisibility();
    if (res.ok) setRows(res.rows);
    else setError(res.message);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(row: VisibilityRow) {
    if (busy) return;
    setBusy(row.key);
    setError(undefined);
    const res = await setVisibility(row.key, !row.is_public);
    setBusy(null);
    if (res.ok) void load();
    else setError(res.message);
  }

  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-body text-ink-muted">
        Pilih informasi yang tampil di aplikasi mobile publik (tanpa login). Hanya angka agregat
        yang pernah ditampilkan.
      </p>
      {error ? (
        <p role="alert" className="mb-4 text-danger">
          {error}
        </p>
      ) : null}
      {rows === null ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((r) => (
            <Card key={r.key} className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium">{LABELS[r.key]?.label ?? r.key}</p>
                <p className="text-caption text-ink-muted">{LABELS[r.key]?.hint}</p>
              </div>
              <Button
                variant={r.is_public ? 'secondary' : 'primary'}
                loading={busy === r.key}
                aria-pressed={r.is_public}
                onClick={() => void toggle(r)}
              >
                {r.is_public ? 'Tampil (matikan)' : 'Disembunyikan (tampilkan)'}
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
