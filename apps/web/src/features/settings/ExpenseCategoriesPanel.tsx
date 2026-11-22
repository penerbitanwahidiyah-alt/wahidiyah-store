import { CircleCheck, CircleOff, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Badge, Button, Dialog, Input, Skeleton, Table, Td, Th } from '../../components/ui';
import {
  createExpenseCategory,
  listExpenseCategories,
  updateExpenseCategory,
} from '../../services/finance';
import type { ExpenseCategory } from '../../services/finance';

type State =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; categories: ExpenseCategory[] };

/** Kategori pengeluaran (FIN-6): dikelola Super Admin; tidak dihapus, hanya dinonaktifkan. */
export function ExpenseCategoriesPanel() {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [dialog, setDialog] = useState<
    { mode: 'create' } | { mode: 'rename'; category: ExpenseCategory } | null
  >(null);
  const [notice, setNotice] = useState<string>();
  const [rowError, setRowError] = useState<string>();

  const load = useCallback(async () => {
    const res = await listExpenseCategories();
    setState(
      res.ok
        ? { phase: 'ready', categories: res.categories }
        : { phase: 'error', message: res.message },
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(c: ExpenseCategory) {
    setRowError(undefined);
    const res = await updateExpenseCategory(c.id, { is_active: !c.is_active });
    if (res.ok) {
      setNotice(c.is_active ? 'Kategori dinonaktifkan.' : 'Kategori diaktifkan.');
      void load();
    } else setRowError(res.message);
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-h3">Kategori pengeluaran</h2>
        <Button onClick={() => setDialog({ mode: 'create' })}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Kategori baru
        </Button>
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
        <Skeleton className="h-32" />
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
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Nama</Th>
              <Th>Status</Th>
              <Th>Aksi</Th>
            </tr>
          </thead>
          <tbody>
            {state.categories.map((c) => (
              <tr key={c.id}>
                <Td className="font-medium">{c.name}</Td>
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
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {dialog && state.phase === 'ready' ? (
        <NameDialog
          title={
            dialog.mode === 'create'
              ? 'Kategori pengeluaran baru'
              : `Ubah nama: ${dialog.category.name}`
          }
          initial={dialog.mode === 'rename' ? dialog.category.name : ''}
          onClose={() => setDialog(null)}
          onSubmit={(name) =>
            dialog.mode === 'create'
              ? createExpenseCategory(
                  name,
                  Math.max(0, ...state.categories.map((c) => c.sort_order)) + 1,
                )
              : updateExpenseCategory(dialog.category.id, { name })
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
