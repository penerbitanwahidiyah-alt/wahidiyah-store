import { CircleCheck } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Button, Card, Input } from '../../components/ui';
import { useAuth } from '../../app/auth/AuthContext';

/** W-01. Tanpa registrasi (AUTH-2); pesan error generik agar akun tidak terbocor. */
export function LoginPage() {
  const { status, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'ready') return <Navigate to="/dashboard" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const next: typeof errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Masukkan email yang valid.';
    if (password.length === 0) next.password = 'Kata sandi wajib diisi.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    const res = await signIn(email, password);
    setSubmitting(false);
    if (!res.ok) setErrors({ form: res.message });
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="sidebar-dark hidden flex-col justify-between p-12 lg:flex">
        <p className="text-h3">Wahidiyah Store</p>
        <div>
          <p className="mb-4 text-caption uppercase tracking-wide text-ink-muted">
            Sistem kasir digital
          </p>
          <p className="text-5xl font-semibold leading-tight">
            Kelola toko.
            <br />
            Lebih mudah.
          </p>
          <p className="mt-4 max-w-md text-body-lg text-ink-muted">
            Solusi sederhana untuk membantu mengelola penjualan, produk, dan persediaan toko dalam
            satu sistem.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {[
              'Pengelolaan penjualan lebih praktis',
              'Pemantauan stok barang lebih mudah',
              'Data tersusun berdasarkan organisasi',
            ].map((t) => (
              <li key={t} className="flex items-center gap-3 text-body">
                <CircleCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-caption text-ink-muted">Sistem Manajemen Penjualan</p>
      </section>
      <div className="flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-sm">
          <h1 className="mb-6 text-center text-h1 lg:hidden">Wahidiyah Store</h1>
          <Card>
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
              <h2 className="text-h2">Masuk</h2>
              <Input
                label="Email"
                type="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={errors.email}
              />
              <Input
                label="Kata sandi"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={errors.password}
              />
              {errors.form ? (
                <p role="alert" className="text-caption text-danger">
                  {errors.form}
                </p>
              ) : null}
              <Button type="submit" size="lg" loading={submitting}>
                Masuk
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </main>
  );
}
