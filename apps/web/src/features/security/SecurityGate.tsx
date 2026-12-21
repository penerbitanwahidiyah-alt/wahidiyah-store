import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useAuth } from '../../app/auth/AuthContext';
import { Button, Card, Input } from '../../components/ui';
import { showToast } from '../../lib/toast';
import { getSupabase } from '../../services/supabase';
import { loadMfaState, loadSecurityPolicy, verifyTotp } from '../../services/security';
import type { MfaState, SecurityPolicy } from '../../services/security';
import { TotpEnroll } from './TotpEnroll';

/** Seberapa sering aktivitas diperiksa terhadap batas tidak aktif. */
const CHECK_INTERVAL_MS = 15_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;

function FullPage({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">{children}</Card>
    </main>
  );
}

function ChallengeScreen({ factorId, onVerified }: { factorId: string; onVerified: () => void }) {
  const { signOut } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code.trim())) return setError('Masukkan 6 digit kode dari aplikasi.');
    setError(undefined);
    setBusy(true);
    const res = await verifyTotp(factorId, code);
    setBusy(false);
    if (res.ok) onVerified();
    else setError(res.message);
  }

  return (
    <FullPage>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <h1 className="text-h2">Verifikasi dua langkah</h1>
        <p className="text-ink-muted">Masukkan kode 6 digit dari aplikasi authenticator Anda.</p>
        <Input
          label="Kode 6 digit"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={error}
        />
        <Button type="submit" size="lg" loading={busy}>
          Verifikasi
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          Keluar
        </Button>
      </form>
    </FullPage>
  );
}

/**
 * Lapisan keamanan sesi untuk pengguna yang sudah masuk:
 *  - tantangan MFA (Super Admin yang sudah punya faktor TOTP tetapi sesinya baru AAL1),
 *  - pendaftaran MFA paksa bila diwajibkan dan belum punya faktor,
 *  - keluar otomatis setelah tidak aktif sesuai pengaturan.
 * Penegakan sebenarnya ada di database (is_super_admin() memeriksa AAL2); ini hanya antarmukanya.
 * Gagal memuat kebijakan tidak mengunci pengguna: aplikasi tetap berjalan dan database tetap menolak.
 */
export function SecurityGate({ children }: { children: ReactNode }) {
  const { context, signOut, refreshContext } = useAuth();
  const isSuperAdmin = context?.profile.role === 'super_admin';
  const configured = getSupabase() !== null;

  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [mfa, setMfa] = useState<MfaState | null>(null);
  const [checked, setChecked] = useState(false);

  const load = useCallback(async () => {
    const [p, m] = await Promise.all([
      loadSecurityPolicy(),
      isSuperAdmin ? loadMfaState() : Promise.resolve(null),
    ]);
    if (p.ok) setPolicy(p.policy);
    if (m?.ok) setMfa(m.state);
    setChecked(true);
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!configured) return;
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [configured, load]);

  // --- Keluar otomatis saat tidak aktif -----------------------------------------------------
  const lastActivity = useRef(Date.now());
  const idleMinutes = policy?.idleTimeoutMinutes ?? 0;
  useEffect(() => {
    if (!configured || idleMinutes <= 0) return;
    lastActivity.current = Date.now();
    const mark = () => {
      lastActivity.current = Date.now();
    };
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, mark, { passive: true });
    const timer = window.setInterval(() => {
      // Saat offline, jangan keluar: kasir offline tidak boleh kehilangan sesi dan antrean lokalnya.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (Date.now() - lastActivity.current >= idleMinutes * 60_000) {
        window.clearInterval(timer);
        showToast('info', 'Anda keluar otomatis karena tidak aktif.');
        void signOut();
      }
    }, CHECK_INTERVAL_MS);
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, mark);
      window.clearInterval(timer);
    };
  }, [configured, idleMinutes, signOut]);

  if (!configured) return <>{children}</>;
  if (!checked) return <div className="min-h-screen bg-bg" aria-hidden="true" />;

  if (isSuperAdmin && mfa) {
    const needsChallenge = mfa.currentLevel === 'aal1' && mfa.nextLevel === 'aal2';
    if (needsChallenge && mfa.factors[0]) {
      return (
        <ChallengeScreen
          factorId={mfa.factors[0].id}
          onVerified={() => {
            void load();
            void refreshContext?.();
          }}
        />
      );
    }
    const needsEnroll = policy?.requireMfaSuperAdmin === true && mfa.factors.length === 0;
    if (needsEnroll) {
      return (
        <FullPage>
          <h1 className="mb-2 text-h2">Aktifkan verifikasi dua langkah</h1>
          <p className="mb-4 text-ink-muted">
            Kebijakan keamanan mewajibkan MFA untuk Super Admin sebelum melanjutkan.
          </p>
          <TotpEnroll
            onDone={() => {
              void load();
              void refreshContext?.();
            }}
          />
          <div className="mt-3">
            <Button variant="ghost" onClick={() => void signOut()}>
              Keluar
            </Button>
          </div>
        </FullPage>
      );
    }
  }

  return <>{children}</>;
}
