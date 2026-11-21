import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Badge, Button, Dialog, Input, Skeleton, Table, Td, Th } from '../../components/ui';
import { renameOrganization } from '../../services/admin';
import { loadUsers } from '../../services/users';
import type { OrgRow, UsersData } from '../../services/users';

type State =
  { phase: 'loading' } | { phase: 'error'; message: string } | ({ phase: 'ready' } & UsersData);

/** W-18. Pembuatan organisasi baru di luar BTWP dan BUWP bukan bagian MVP (ORG-1). */
export function OrganizationsPage() {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [renaming, setRenaming] = useState<OrgRow | null>(null);
  const [notice, setNotice] = useState<string>();

  const reload = useCallback(async () => {
    const res = await loadUsers();
    setState(
      res.ok
        ? { phase: 'ready', admins: res.admins, members: res.members, orgs: res.orgs }
        : { phase: 'error', message: res.message },
    );
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div>
      <h1 className="mb-6 text-h1">Organisasi</h1>
      {notice ? (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-4 py-2 text-success">
          {notice}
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
          <Button variant="secondary" onClick={() => void reload()}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Kode</Th>
              <Th>Nama tampilan</Th>
              <Th>Admin dengan akses</Th>
              <Th>Sesi kas</Th>
              <Th>Aksi</Th>
            </tr>
          </thead>
          <tbody>
            {state.orgs.map((org) => {
              const rows = state.members.filter((m) => m.organization_id === org.id);
              return (
                <tr key={org.id}>
                  <Td className="font-medium">{org.code}</Td>
                  <Td>{org.name}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {rows.length === 0 ? <span className="text-ink-muted">Belum ada</span> : null}
                      {rows.map((m) => {
                        const admin = state.admins.find((a) => a.id === m.user_id);
                        return (
                          <Badge
                            key={m.user_id}
                            tone={m.access_level === 'manage' ? 'info' : 'neutral'}
                          >
                            {`${admin?.full_name ?? '?'}: ${m.access_level === 'manage' ? 'Kelola' : 'Lihat'}`}
                          </Badge>
                        );
                      })}
                    </div>
                  </Td>
                  <Td className="text-ink-muted">Tersedia di Milestone 7</Td>
                  <Td>
                    <Button variant="secondary" onClick={() => setRenaming(org)}>
                      Ubah nama
                    </Button>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {renaming ? (
        <RenameDialog
          org={renaming}
          onClose={() => setRenaming(null)}
          onDone={() => {
            setRenaming(null);
            setNotice('Nama organisasi diperbarui dan tercatat di audit log.');
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}

function RenameDialog({
  org,
  onClose,
  onDone,
}: {
  org: OrgRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(org.name);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 80)
      return setError('Nama wajib diisi (maksimal 80 karakter).');
    if (trimmed === org.name) return onClose();
    setBusy(true);
    const res = await renameOrganization(org.id, trimmed);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title={`Ubah nama ${org.code}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input
          label="Nama tampilan"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error}
        />
        <p className="text-caption text-ink-muted">Kode ({org.code}) tidak dapat diubah.</p>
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
