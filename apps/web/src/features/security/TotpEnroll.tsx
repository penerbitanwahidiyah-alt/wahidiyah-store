import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Input } from '../../components/ui';
import { cancelEnrollment, enrollTotp, verifyTotp } from '../../services/security';
import type { TotpEnrollment } from '../../services/security';

/** Pendaftaran TOTP: pindai QR (atau salin kunci), lalu masukkan kode 6 digit untuk menyelesaikan. */
export function TotpEnroll({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode memanggil efek dua kali
    started.current = true;
    void enrollTotp().then((res) => {
      if (res.ok) setEnrollment(res.enrollment);
      else setError(res.message);
    });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !enrollment) return;
    if (!/^\d{6}$/.test(code.trim())) return setError('Masukkan 6 digit kode dari aplikasi.');
    setError(undefined);
    setBusy(true);
    const res = await verifyTotp(enrollment.factorId, code);
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message);
  }

  async function cancel() {
    if (enrollment) await cancelEnrollment(enrollment.factorId);
    onCancel?.();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <p className="text-ink-muted">
        Pindai kode QR dengan aplikasi authenticator (Google Authenticator, Authy, 1Password, dan
        sejenisnya), lalu masukkan kode 6 digit yang muncul.
      </p>
      {enrollment ? (
        <>
          <img
            src={enrollment.qrCode}
            alt="Kode QR untuk aplikasi authenticator"
            className="h-44 w-44 rounded-md border border-border bg-white p-2"
          />
          <p className="text-caption text-ink-muted">
            Tidak bisa memindai? Masukkan kunci ini secara manual:{' '}
            <code className="break-all select-all">{enrollment.secret}</code>
          </p>
        </>
      ) : error ? null : (
        <p className="text-ink-muted">Menyiapkan kode QR…</p>
      )}
      <Input
        label="Kode 6 digit"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        disabled={!enrollment}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        error={error}
      />
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={!enrollment}>
          Aktifkan MFA
        </Button>
        {onCancel ? (
          <Button variant="ghost" onClick={() => void cancel()}>
            Batal
          </Button>
        ) : null}
      </div>
    </form>
  );
}
