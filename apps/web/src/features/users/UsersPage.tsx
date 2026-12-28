import { GENDERS, GENDER_LABELS, PERMISSIONS, genderLabel } from '@wahidiyah/shared';
import type { Gender, Permission } from '@wahidiyah/shared';
import { CircleCheck, CircleOff, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Badge, Button, Dialog, Input, Skeleton, Table, Td, Th } from '../../components/ui';
import {
  adminAction,
  loadUsers,
  setCombinedAccess,
  setMemberAccess,
  setUserGender,
} from '../../services/users';
import type { AdminRow, UsersData } from '../../services/users';
import {
  PERMISSION_LABELS,
  buildAccessCalls,
  changeLevel,
  isWritePermission,
  togglePermission,
} from './access';
import type { LevelChoice, OrgEdit } from './access';
import { showToast } from '../../lib/toast';

type Loaded =
  { state: 'loading' } | { state: 'error'; message: string } | ({ state: 'ready' } & UsersData);

/** W-17. Hanya Super Admin (diperiksa oleh rute dan, yang utama, oleh RLS/RPC/Edge Function). */
export function UsersPage() {
  const [data, setData] = useState<Loaded>({ state: 'loading' });
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<AdminRow | null>(null);
  const [editing, setEditing] = useState<AdminRow | null>(null);
  const [resetting, setResetting] = useState<AdminRow | null>(null);
  const [toggling, setToggling] = useState<AdminRow | null>(null);
  const [error, setError] = useState<string>();
  const [combinedBusy, setCombinedBusy] = useState<string | null>(null);

  async function toggleCombined(admin: AdminRow) {
    if (combinedBusy) return;
    setCombinedBusy(admin.id);
    setError(undefined);
    const res = await setCombinedAccess(admin.id, !admin.can_view_combined);
    setCombinedBusy(null);
    if (res.ok) {
      showToast(
        'success',
        admin.can_view_combined
          ? `Akses mode Gabungan ${admin.full_name} dicabut.`
          : `Akses mode Gabungan ${admin.full_name} diizinkan.`,
      );
      void reload();
    } else {
      setError(res.message);
    }
  }

  const reload = useCallback(async () => {
    const res = await loadUsers();
    setData(
      res.ok
        ? {
            state: 'ready',
            admins: res.admins,
            members: res.members,
            orgs: res.orgs,
            superAdmins: res.superAdmins,
          }
        : { state: 'error', message: res.message },
    );
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div>
      <div className="page-head mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h1">Pengguna</h1>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Admin baru
        </Button>
      </div>

      {error ? (
        <p role="alert" className="mb-4 rounded-md bg-danger-soft px-4 py-2 text-danger">
          {error}
        </p>
      ) : null}

      {data.state === 'loading' ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : data.state === 'error' ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-danger"
        >
          {data.message}{' '}
          <Button variant="secondary" onClick={() => void reload()}>
            Coba lagi
          </Button>
        </div>
      ) : data.admins.length === 0 ? (
        <p className="text-ink-muted">
          Belum ada akun Admin. Klik &quot;Admin baru&quot; untuk membuat.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Nama</Th>
              <Th>Email</Th>
              <Th>Gender</Th>
              <Th>Akses organisasi</Th>
              <Th>Status</Th>
              <Th>Aksi</Th>
            </tr>
          </thead>
          <tbody>
            {data.admins.map((admin) => {
              const rows = data.members.filter((m) => m.user_id === admin.id);
              return (
                <tr key={admin.id}>
                  <Td>{admin.full_name}</Td>
                  <Td>{admin.email}</Td>
                  <Td>{genderLabel(admin.gender)}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {rows.length === 0 ? <span className="text-ink-muted">Tidak ada</span> : null}
                      {admin.can_view_combined ? <Badge tone="warning">Gabungan</Badge> : null}
                      {rows.map((m) => {
                        const org = data.orgs.find((o) => o.id === m.organization_id);
                        return (
                          <Badge
                            key={m.organization_id}
                            tone={m.access_level === 'manage' ? 'info' : 'neutral'}
                          >
                            {`${org?.code ?? '?'}: ${m.access_level === 'manage' ? 'Kelola' : 'Lihat'}`}
                          </Badge>
                        );
                      })}
                    </div>
                  </Td>
                  <Td>
                    {admin.is_active ? (
                      <Badge tone="success" icon={CircleCheck}>
                        Aktif
                      </Badge>
                    ) : (
                      <Badge tone="danger" icon={CircleOff}>
                        Nonaktif
                      </Badge>
                    )}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Button variant="secondary" onClick={() => setDetail(admin)}>
                        Detail
                      </Button>
                      <Button variant="secondary" onClick={() => setEditing(admin)}>
                        Atur akses
                      </Button>
                      <Button
                        variant="ghost"
                        loading={combinedBusy === admin.id}
                        aria-pressed={admin.can_view_combined}
                        onClick={() => void toggleCombined(admin)}
                      >
                        {admin.can_view_combined ? 'Cabut Gabungan' : 'Izinkan Gabungan'}
                      </Button>
                      <Button variant="ghost" onClick={() => setResetting(admin)}>
                        Reset sandi
                      </Button>
                      <Button
                        variant={admin.is_active ? 'destructive' : 'secondary'}
                        onClick={() => setToggling(admin)}
                      >
                        {admin.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {data.state === 'ready' && data.superAdmins?.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-h3">Super Admin</h2>
          <ul className="flex flex-col gap-2">
            {data.superAdmins.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-4 py-2"
              >
                <span>
                  {user.full_name}{' '}
                  <span className="text-ink-muted">· {genderLabel(user.gender)}</span>
                </span>
                <Button variant="secondary" onClick={() => setDetail(user)}>
                  Detail {user.full_name}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {detail ? (
        <UserDetailDialog
          user={detail}
          onClose={() => setDetail(null)}
          onDone={() => {
            setDetail(null);
            showToast('success', 'Gender diperbarui.');
            void reload();
          }}
        />
      ) : null}
      {creating ? (
        <CreateAdminDialog
          onClose={() => setCreating(false)}
          onDone={(msg) => {
            setCreating(false);
            showToast('success', msg);
            void reload();
          }}
        />
      ) : null}
      {editing && data.state === 'ready' ? (
        <AccessDialog
          admin={editing}
          data={data}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            showToast('success', 'Akses diperbarui.');
            void reload();
          }}
        />
      ) : null}
      {resetting ? (
        <ResetPasswordDialog
          admin={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            showToast(
              'success',
              'Kata sandi diatur ulang. Pengguna wajib menggantinya saat masuk.',
            );
          }}
        />
      ) : null}
      {toggling ? (
        <ToggleActiveDialog
          admin={toggling}
          onClose={() => setToggling(null)}
          onDone={(msg) => {
            setToggling(null);
            showToast('success', msg);
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}

function CreateAdminDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [errors, setErrors] = useState<{
    email?: string;
    name?: string;
    password?: string;
    form?: string;
  }>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: typeof errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Masukkan email yang valid.';
    if (name.trim().length === 0) next.name = 'Nama wajib diisi.';
    if (password.length < 10 || password.length > 72)
      next.password = 'Kata sandi sementara 10 sampai 72 karakter.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const res = await adminAction({
      action: 'create',
      email,
      full_name: name,
      password,
      ...(gender ? { gender } : {}),
    });
    setBusy(false);
    if (res.ok)
      onDone(
        'Akun Admin dibuat. Atur akses organisasinya, lalu sampaikan kata sandi sementara secara aman.',
      );
    else setErrors({ form: res.message });
  }

  return (
    <Dialog open title="Admin baru" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input
          label="Nama lengkap"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <GenderSelect value={gender} onChange={setGender} emptyLabel="Tidak diisi" />
        <Input
          label="Kata sandi sementara"
          type="password"
          autoComplete="new-password"
          hint="Pengguna wajib menggantinya saat masuk pertama kali."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        {errors.form ? (
          <p role="alert" className="text-caption text-danger">
            {errors.form}
          </p>
        ) : null}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy}>
            Buat akun
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function GenderSelect({
  value,
  onChange,
  emptyLabel,
  emptyDisabled,
}: {
  value: Gender | '';
  onChange: (value: Gender | '') => void;
  emptyLabel: string;
  emptyDisabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-body">
      Gender
      <select
        className="h-10 rounded-sm border border-border-strong bg-surface px-3"
        value={value}
        onChange={(e) => onChange(e.target.value as Gender | '')}
      >
        <option value="" disabled={emptyDisabled}>
          {emptyLabel}
        </option>
        {GENDERS.map((g) => (
          <option key={g} value={g}>
            {GENDER_LABELS[g]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Detail profil sekaligus ubah gender (halaman ini hanya untuk Super Admin). */
function UserDetailDialog({
  user,
  onClose,
  onDone,
}: {
  user: AdminRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [gender, setGender] = useState<Gender | ''>(user.gender ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (!gender || gender === user.gender) return onClose();
    setBusy(true);
    setError(undefined);
    const res = await setUserGender(user.id, gender);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title={`Detail pengguna: ${user.full_name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-body">
          <dt className="text-ink-muted">Nama</dt>
          <dd>{user.full_name}</dd>
          <dt className="text-ink-muted">Email</dt>
          <dd className="break-all">{user.email}</dd>
          <dt className="text-ink-muted">Status</dt>
          <dd>{user.is_active ? 'Aktif' : 'Nonaktif'}</dd>
        </dl>
        <GenderSelect value={gender} onChange={setGender} emptyLabel="Belum diisi" emptyDisabled />
        {error ? (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Simpan
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function AccessDialog({
  admin,
  data,
  onClose,
  onDone,
}: {
  admin: AdminRow;
  data: UsersData;
  onClose: () => void;
  onDone: () => void;
}) {
  const original: Record<string, OrgEdit> = {};
  for (const org of data.orgs) {
    const m = data.members.find((x) => x.user_id === admin.id && x.organization_id === org.id);
    original[org.id] = m
      ? { level: m.access_level, permissions: m.permissions }
      : { level: 'none', permissions: [] };
  }
  const [edits, setEdits] = useState<Record<string, OrgEdit>>(original);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const built = buildAccessCalls(edits, original);
    if (!built.ok) return setError(built.reason);
    if (built.calls.length === 0) return onClose();
    setBusy(true);
    for (const call of built.calls) {
      const res = await setMemberAccess(
        admin.id,
        call.organizationId,
        call.accessLevel,
        call.permissions,
      );
      if (!res.ok) {
        setBusy(false);
        return setError(res.message);
      }
    }
    setBusy(false);
    onDone();
  }

  return (
    <Dialog open title={`Atur akses: ${admin.full_name}`} onClose={onClose} wide>
      <div className="flex max-h-[60vh] flex-col gap-6 overflow-y-auto pr-1">
        {data.orgs.map((org) => {
          const edit = edits[org.id]!;
          return (
            <fieldset key={org.id} className="rounded-md border border-border p-4">
              <legend className="px-1 text-h3">{org.code}</legend>
              <label className="mb-3 flex items-center gap-2 text-body">
                Akses
                <select
                  className="h-10 rounded-sm border border-border-strong bg-surface px-3"
                  value={edit.level}
                  onChange={(e) =>
                    setEdits({
                      ...edits,
                      [org.id]: changeLevel(edit, e.target.value as LevelChoice),
                    })
                  }
                >
                  <option value="none">Tidak ada</option>
                  <option value="view">Lihat</option>
                  <option value="manage">Kelola</option>
                </select>
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {PERMISSIONS.map((p: Permission) => {
                  const disabled =
                    edit.level === 'none' || (edit.level === 'view' && isWritePermission(p));
                  return (
                    <label
                      key={p}
                      className={`flex items-start gap-2 text-body ${disabled ? 'opacity-50' : ''}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        disabled={disabled}
                        checked={edit.permissions.includes(p)}
                        onChange={() => setEdits({ ...edits, [org.id]: togglePermission(edit, p) })}
                      />
                      <span>
                        {PERMISSION_LABELS[p].label}
                        {PERMISSION_LABELS[p].hint ? (
                          <span className="block text-caption text-ink-muted">
                            {PERMISSION_LABELS[p].hint}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-caption text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Batal
        </Button>
        <Button loading={busy} onClick={() => void save()}>
          Simpan
        </Button>
      </div>
    </Dialog>
  );
}

function ResetPasswordDialog({
  admin,
  onClose,
  onDone,
}: {
  admin: AdminRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < 10 || password.length > 72)
      return setError('Kata sandi sementara 10 sampai 72 karakter.');
    setBusy(true);
    const res = await adminAction({ action: 'reset_password', user_id: admin.id, password });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  return (
    <Dialog open title={`Reset kata sandi: ${admin.full_name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input
          label="Kata sandi sementara baru"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error}
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" loading={busy}>
            Atur ulang
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ToggleActiveDialog({
  admin,
  onClose,
  onDone,
}: {
  admin: AdminRow;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const target = !admin.is_active;

  async function confirm() {
    if (busy) return;
    setBusy(true);
    const res = await adminAction({ action: 'set_active', user_id: admin.id, is_active: target });
    setBusy(false);
    if (res.ok)
      onDone(target ? 'Akun diaktifkan.' : 'Akun dinonaktifkan. Riwayat data tetap tersimpan.');
    else setError(res.message);
  }

  return (
    <Dialog open title={target ? 'Aktifkan akun' : 'Nonaktifkan akun'} onClose={onClose}>
      <p>
        {target
          ? `Akun ${admin.full_name} dapat masuk kembali.`
          : `${admin.full_name} tidak akan dapat masuk. Seluruh riwayat data tetap tersimpan.`}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-caption text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Batal
        </Button>
        <Button
          variant={target ? 'primary' : 'destructive'}
          loading={busy}
          onClick={() => void confirm()}
        >
          {target ? 'Aktifkan' : 'Nonaktifkan'}
        </Button>
      </div>
    </Dialog>
  );
}
