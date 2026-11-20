import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Input } from '../../components/ui';
import { useAuth } from '../../app/auth/AuthContext';

/** Wajib setelah akun dibuat atau kata sandi direset Super Admin. Hanya kemudahan, bukan kontrol keamanan. */
export function ChangePasswordPage() {
  const { changePassword, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (password.length < 10) return setError('Kata sandi minimal 10 karakter.');
    if (password.length > 72) return setError('Kata sandi maksimal 72 karakter.');
    if (password !== confirm) return setError('Konfirmasi kata sandi tidak sama.');
    setError(undefined);
    setSubmitting(true);
    const res = await changePassword(password);
    setSubmitting(false);
    if (!res.ok) setError(res.message);
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <h1 className="text-h2">Ganti kata sandi</h1>
          <p className="text-ink-muted">
            Anda harus mengganti kata sandi sementara sebelum melanjutkan.
          </p>
          <Input
            label="Kata sandi baru"
            type="password"
            autoComplete="new-password"
            hint="10 sampai 72 karakter"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Input
            label="Ulangi kata sandi baru"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {error ? (
            <p role="alert" className="text-caption text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="lg" loading={submitting}>
            Simpan
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            Keluar
          </Button>
        </form>
      </Card>
    </main>
  );
}
