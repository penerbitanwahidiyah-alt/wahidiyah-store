import { formatIDR, parseDecimalString } from '@wahidiyah/shared';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { Badge, Button, Card, MetricCard, Skeleton } from '../components/ui';

/**
 * Halaman fondasi Milestone 1: memeriksa token desain, komponen dasar, dan paket shared.
 * Angka di bawah adalah contoh format, bukan data. Halaman ini diganti di Milestone 2 (Login/Dashboard).
 */
export function HomePage() {
  return (
    <main className="mx-auto max-w-5xl p-8">
      <h1 className="text-h1">Wahidiyah Store</h1>
      <p className="mt-1 text-ink-muted">Fondasi proyek (Milestone 1)</p>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label="Contoh format uang"
          value={formatIDR(parseDecimalString('150000'))}
          note="Dihitung dalam sen, tanpa floating point"
        />
        <Card>
          <p className="text-caption text-ink-muted">Status (ikon + teks)</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="success" icon={CircleCheck}>
              Kas Terbuka
            </Badge>
            <Badge tone="warning" icon={CircleAlert}>
              Stok menipis
            </Badge>
          </div>
        </Card>
        <Card>
          <p className="text-caption text-ink-muted">Aksi</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button>Simpan</Button>
            <Button variant="secondary">Batal</Button>
            <Button variant="destructive">Batalkan</Button>
          </div>
        </Card>
      </section>

      <section className="mt-8">
        <p className="mb-2 text-caption text-ink-muted">Keadaan loading</p>
        <Skeleton className="h-10 w-64" />
      </section>
    </main>
  );
}
