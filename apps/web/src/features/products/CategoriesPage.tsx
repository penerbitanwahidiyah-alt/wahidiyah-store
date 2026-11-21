import { CircleCheck, CircleOff, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Dialog, Input, Skeleton, Table, Td, Th } from '../../components/ui';
import {
  createCategory,
  listCategories,
  listProducts,
  updateCategory,
} from '../../services/products';
import type { CategoryRow } from '../../services/products';
import { useCatalogAccess } from './useOrgGuard';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; categories: CategoryRow[]; counts: Record<string, number> };

/** W-06. Kategori tidak dihapus, hanya dinonaktifkan; kategori nonaktif tidak muncul di pilihan baru. */
export function CategoriesPage() {
  const { orgId, orgCode, canManage } = useCatalogAccess();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [dialog, setDialog] = useState<
    { mode: 'create' } | { mode: 'rename'; category: CategoryRow } | null
  >(null);
  const [notice, setNotice] = useState<string>();
  const [rowError, setRowError] = useState<string>();

  const load = useCallback(async () => {
    if (!orgId) return;
    const [c, p] = await Promise.all([listCategories(orgId), listProducts(orgId)]);
    if (!c.ok) return setState({ phase: 'error', message: c.message });
    if (!p.ok) return setState({ phase: 'error', message: p.message });
    const counts: Record<string, number> = {};
    for (const prod of p.products)
      if (prod.category_id) counts[prod.category_id] = (counts[prod.category_id] ?? 0) + 1;
    setState({ phase: 'ready', categories: c.categories, counts });
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!orgId) {
    return (
      <div>
        <h1 className="text-h1">Kategori</h1>
        <p className="mt-2 text-ink-muted">
          Pilih salah satu organisasi di bagian atas untuk melihat kategori.
        </p>
      </div>
    );
  }

  async function toggle(c: CategoryRow) {
    setRowError(undefined);
    const res = await updateCategory(c.id, { is_active: !c.is_active });
    if (res.ok) {
      setNotice(c.is_active ? 'Kategori dinonaktifkan.' : 'Kategori diaktifkan.');
      void load();
    } else setRowError(res.message);
  }

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-2 text-caption text-ink-muted">
        <Link className="underline" to="/produk">
          Produk
        </Link>{' '}
        / Kategori
      </nav>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-h1">
          Kategori {orgCode ? <span className="text-ink-muted">· {orgCode}</span> : null}
        </h1>
        {canManage ? (
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Kategori baru
          </Button>
        ) : null}
      </div>

      {notice ? (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-4 py-2 text-success">
          {notice}
        </p>
      ) : null}
      {rowError ? (
        <p role="alert" className="mb-4 text-danger">
          {rowError}
        </p>
      ) : null}

      {state.phase === 'loading' ? (
        <Skeleton className="h-24" />
      ) : state.phase === 'error' ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
        >
          {state.message}{' '}
          <Button variant="secondary" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : state.categories.length === 0 ? (
        <p className="text-ink-muted">Belum ada kategori.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Nama</Th>
              <Th className="text-right">Jumlah produk</Th>
              <Th>Status</Th>
              {canManage ? <Th>Aksi</Th> : null}
            </tr>
          </thead>
          <tbody>
            {state.categories.map((c) => (
              <tr key={c.id}>
                <Td className="font-medium">{c.name}</Td>
                <Td className="tabular text-right">{state.counts[c.id] ?? 0}</Td>
                <Td>
                  {c.is_active ? (
                    <Badge tone="success" icon={CircleCheck}>
                      Aktif
                    </Badge>
                  ) : (
                    <Badge tone="neutral" icon={CircleOff}>
                      Nonaktif
                    </Badge>
                  )}
                </Td>
                {canManage ? (
                  <Td>
                    <div className="flex gap-1">
                      <Button
                        variant="secondary"
                        onClick={() => setDialog({ mode: 'rename', category: c })}
                      >
                        Ubah nama
                      </Button>
                      <Button
                        variant={c.is_active ? 'destructive' : 'secondary'}
                        onClick={() => void toggle(c)}
                      >
                        {c.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                    </div>
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {dialog ? (
        <NameDialog
          title={dialog.mode === 'create' ? 'Kategori baru' : `Ubah nama: ${dialog.category.name}`}
          initial={dialog.mode === 'rename' ? dialog.category.name : ''}
          onClose={() => setDialog(null)}
          onSubmit={(name) =>
            dialog.mode === 'create'
              ? createCategory(orgId, name)
              : updateCategory(dialog.category.id, { name })
          }
          onDone={() => {
            setNotice(dialog.mode === 'create' ? 'Kategori dibuat.' : 'Nama kategori diperbarui.');
            setDialog(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function NameDialog({
  title,
  initial,
  onClose,
  onSubmit,
  onDone,
}: {
  title: string;
  initial: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onDone: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 80)
      return setError('Nama wajib diisi (maksimal 80 karakter).');
    setBusy(true);
    const res = await onSubmit(trimmed);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input
          label="Nama kategori"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error}
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy}>
            Simpan
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
