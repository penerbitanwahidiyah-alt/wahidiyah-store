import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Input, Skeleton, Switch } from '../../components/ui';
import { showToast } from '../../lib/toast';
import { loadAppSettings, setAppSetting } from '../../services/admin';
import { loadMfaState, removeTotp } from '../../services/security';
import type { MfaState } from '../../services/security';
import { TotpEnroll } from '../security/TotpEnroll';

const KEY_IDLE = 'idle_timeout_minutes';
const KEY_REQUIRE_MFA = 'require_mfa_super_admin';
/** Harus sama dengan validasi set_app_setting. */
const IDLE_MIN = 5;
const IDLE_MAX = 1440;

/** Panel Sesi dan Keamanan: MFA TOTP, wajib MFA Super Admin, batas tidak aktif, dan kebijakan sandi. */
export function SessionSecurityPanel() {
  const [mfa, setMfa] = useState<MfaState | null>(null);
  const [mfaError, setMfaError] = useState<string>();
  const [enrolling, setEnrolling] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [loaded, setLoaded] = useState(false);
  const [requireMfa, setRequireMfa] = useState(false);
  const [idle, setIdle] = useState('0');
  const [idleError, setIdleError] = useState<string>();
  const [savingIdle, setSavingIdle] = useState(false);
  const [savingRequire, setSavingRequire] = useState(false);

  const loadMfa = useCallback(async () => {
    const res = await loadMfaState();
    if (res.ok) {
      setMfa(res.state);
      setMfaError(undefined);
    } else setMfaError(res.message);
  }, []);

  useEffect(() => {
    void loadMfa();
    void loadAppSettings().then((res) => {
      if (res.ok) {
        setRequireMfa(res.settings[KEY_REQUIRE_MFA] === true);
        const v = res.settings[KEY_IDLE];
        setIdle(typeof v === 'number' ? String(v) : '0');
      } else {
        setIdleError(res.message);
      }
      setLoaded(true);
    });
  }, [loadMfa]);

  const hasFactor = (mfa?.factors.length ?? 0) > 0;
  const isAal2 = mfa?.currentLevel === 'aal2';

  async function remove() {
    const factor = mfa?.factors[0];
    if (!factor || removing) return;
    setRemoving(true);
    const res = await removeTotp(factor.id);
    setRemoving(false);
    if (res.ok) {
      showToast('success', 'MFA dinonaktifkan.');
      await loadMfa();
    } else showToast('error', res.message);
  }

  async function toggleRequire(next: boolean) {
    setSavingRequire(true);
    const res = await setAppSetting(KEY_REQUIRE_MFA, next);
    setSavingRequire(false);
    if (res.ok) {
      setRequireMfa(next);
      showToast('success', next ? 'MFA diwajibkan untuk Super Admin.' : 'Kewajiban MFA dimatikan.');
    } else showToast('error', res.message);
  }

  async function saveIdle(e: FormEvent) {
    e.preventDefault();
    if (savingIdle) return;
    const n = Number(idle);
    if (!/^\d+$/.test(idle) || !(n === 0 || (n >= IDLE_MIN && n <= IDLE_MAX))) {
      return setIdleError(`Masukkan 0 (nonaktif) atau ${IDLE_MIN} sampai ${IDLE_MAX} menit.`);
    }
    setIdleError(undefined);
    setSavingIdle(true);
    const res = await setAppSetting(KEY_IDLE, n);
    setSavingIdle(false);
    if (res.ok) showToast('success', 'Pengaturan disimpan.');
    else setIdleError(res.message);
  }

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card>
        <h2 className="mb-2 text-h3">Verifikasi dua langkah (MFA)</h2>
        {!mfa && !mfaError ? (
          <Skeleton className="h-16 w-full" />
        ) : mfaError ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-caption text-danger">
              {mfaError}
            </p>
            <div>
              <Button variant="ghost" onClick={() => void loadMfa()}>
                Coba lagi
              </Button>
            </div>
          </div>
        ) : enrolling ? (
          <TotpEnroll
            onDone={() => {
              setEnrolling(false);
              showToast('success', 'MFA diaktifkan.');
              void loadMfa();
            }}
            onCancel={() => setEnrolling(false)}
          />
        ) : hasFactor ? (
          <div className="flex flex-col gap-3">
            <p>
              MFA <strong>aktif</strong> untuk akun Anda (aplikasi authenticator).
            </p>
            {requireMfa ? (
              <p className="text-caption text-ink-muted">
                MFA sedang diwajibkan, jadi tidak dapat dinonaktifkan. Matikan kewajibannya dulu.
              </p>
            ) : !isAal2 ? (
              <p className="text-caption text-ink-muted">
                Untuk menonaktifkan MFA, masuk ulang dan masukkan kode MFA lebih dulu.
              </p>
            ) : null}
            <div>
              <Button
                variant="ghost"
                loading={removing}
                disabled={requireMfa || !isAal2}
                onClick={() => void remove()}
              >
                Nonaktifkan MFA
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-ink-muted">
              MFA belum aktif untuk akun Anda. Disarankan untuk semua Super Admin.
            </p>
            <div>
              <Button onClick={() => setEnrolling(true)}>Aktifkan MFA</Button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-h3">Wajibkan MFA untuk Super Admin</h2>
            <p className="mt-1 text-caption text-ink-muted">
              Bila aktif, Super Admin tanpa verifikasi MFA tidak dapat memakai hak Super Admin
              (ditegakkan di database). Super Admin lain wajib mendaftarkan MFA saat masuk
              berikutnya. Hanya dapat diaktifkan dari sesi yang sudah terverifikasi MFA.
            </p>
          </div>
          <Switch
            label="Wajibkan MFA untuk Super Admin"
            checked={requireMfa}
            loading={savingRequire}
            disabled={!loaded || (!requireMfa && !(hasFactor && isAal2))}
            onChange={(v) => void toggleRequire(v)}
          />
        </div>
        {loaded && !requireMfa && !(hasFactor && isAal2) ? (
          <p className="mt-2 text-caption text-ink-muted">
            Aktifkan MFA untuk akun Anda dan masuk dengan kode MFA lebih dulu.
          </p>
        ) : null}
      </Card>

      <Card>
        <form onSubmit={saveIdle} noValidate className="flex flex-col gap-3">
          <h2 className="text-h3">Batas tidak aktif</h2>
          <Input
            label="Keluar otomatis setelah tidak aktif (menit)"
            inputMode="numeric"
            disabled={!loaded}
            hint={`0 = nonaktif. Selain itu ${IDLE_MIN} sampai ${IDLE_MAX} menit. Berlaku untuk semua pengguna; tidak berlaku saat perangkat offline.`}
            value={idle}
            onChange={(e) => setIdle(e.target.value)}
            error={idleError}
          />
          <div>
            <Button type="submit" loading={savingIdle} disabled={!loaded}>
              Simpan
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="mb-2 text-h3">Kata sandi dan masa berlaku sesi</h2>
        <p className="text-ink-muted">
          Kata sandi minimal <strong>10 karakter</strong>. Kebijakan kata sandi dan masa berlaku
          sesi (token) diatur di konfigurasi Supabase Auth proyek ini, bukan dari aplikasi. Ubah di
          dasbor Supabase: Authentication, lalu Sessions dan Sign In / Providers.
        </p>
      </Card>
    </div>
  );
}
