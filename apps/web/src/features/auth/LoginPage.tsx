
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  LockKeyhole,
  Mail,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  TriangleAlert,
  Clock,
  ShoppingBag,
  Package,
  Layers3,
  Store,
} from 'lucide-react';

import { useAuth } from '../../app/auth/AuthContext';
import storeLogo from '../../assets/logo-wahidiyah-store.png';
import { getSyncQueueSummary } from '../../offline/posStore';

const entrance = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0 },
};

const staggerContainer = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.09,
      delayChildren: 0.05,
    },
  },
};

const lineReveal = {
  hidden: { y: '110%' },
  visible: { y: 0 },
};

const smoothTransition = {
  duration: 0.55,
  ease: [0.22, 1, 0.36, 1] as const,
};

const FEATURES = [
  { icon: ShoppingBag, label: 'Penjualan' },
  { icon: Package, label: 'Persediaan' },
  { icon: Layers3, label: 'Multi Organisasi' },
  { icon: Store, label: 'Manajemen Toko' },
];

const INPUT_CLASS =
  'h-12 w-full rounded-full border border-neutral-200 bg-neutral-50 pl-12 text-sm text-neutral-900 outline-none transition-all placeholder:text-neutral-400 hover:border-neutral-400 focus:border-neutral-900 focus:bg-white focus:ring-4 focus:ring-neutral-900/10 disabled:opacity-60';

function GeometricPattern({ className = '' }: { className?: string }) {
  const patternId = `store-login-geo-${useId().replace(/:/g, '')}`;

  return (
    <svg
      className={className}
      width="100%"
      height="100%"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={patternId}
          width="48"
          height="48"
          patternUnits="userSpaceOnUse"
        >
          <rect
            x="12"
            y="12"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
          <rect
            x="12"
            y="12"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            transform="rotate(45 24 24)"
          />
          <circle
            cx="24"
            cy="24"
            r="3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

function StarOrnament({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      className={className}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
    >
      {[0, 45].map((deg) => (
        <rect
          key={`outer-${deg}`}
          x="100"
          y="100"
          width="200"
          height="200"
          transform={`rotate(${deg} 200 200)`}
        />
      ))}

      {[0, 45].map((deg) => (
        <rect
          key={`inner-${deg}`}
          x="140"
          y="140"
          width="120"
          height="120"
          transform={`rotate(${deg} 200 200)`}
        />
      ))}

      <circle cx="200" cy="200" r="150" />
      <circle cx="200" cy="200" r="190" strokeDasharray="2 7" />
      <circle cx="200" cy="200" r="28" />
    </svg>
  );
}

function BrandLogo({ mobile = false }: { mobile?: boolean }) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      whileHover={
        mobile || reduceMotion ? undefined : { rotate: -3, scale: 1.05 }
      }
      className={`flex shrink-0 items-center justify-center border border-neutral-300 bg-white p-2 shadow-lg rounded-2xl ${
        mobile ? 'h-[82px] w-[82px]' : 'h-16 w-16'
      }`}
    >
      <img
        src={storeLogo}
        alt="Logo Wahidiyah Store"
        className="h-full w-full object-contain"
      />
    </motion.div>
  );
}

function LiveClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const time = now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  });

  const date = now.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });

  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white">
        <Clock className="h-4 w-4" />
      </span>

      <div>
        <p className="text-sm font-bold tabular-nums text-white">
          {time} <span className="text-[10px] text-neutral-400">WIB</span>
        </p>
        <p className="mt-1 text-[11px] text-neutral-400">{date}</p>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { status, sessionExpired, signIn } = useAuth();
  const reduceMotion = Boolean(useReducedMotion());

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [pendingLocalCount, setPendingLocalCount] = useState(0);

  useEffect(() => {
    void getSyncQueueSummary()
      .then((s) => setPendingLocalCount(s.totalUnsynced))
      .catch(() => setPendingLocalCount(0));
  }, []);

  if (status === 'ready') {
    return <Navigate to="/dashboard" replace />;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting || success) return;

    setError(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Masukkan alamat email yang valid.');
      return;
    }

    if (!password) {
      setError('Kata sandi wajib diisi.');
      return;
    }

    setSubmitting(true);

    try {
      const result = await signIn(email.trim(), password);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setSuccess(true);
    } catch {
      setError('Terjadi gangguan saat menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-neutral-950 p-3 lg:p-4">
      <div className="relative grid min-h-[calc(100vh-1.5rem)] overflow-hidden rounded-[2rem] shadow-2xl lg:min-h-[calc(100vh-2rem)] lg:grid-cols-[1.05fr_1fr]">

        {/* PANEL BRANDING DESKTOP */}
        <section className="relative hidden flex-col justify-between overflow-hidden border border-neutral-700 bg-neutral-950 p-10 text-white lg:flex xl:p-14">

          <GeometricPattern className="pointer-events-none absolute inset-0 text-white opacity-[0.07]" />

          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-48 -right-48 h-[620px] w-[620px] text-white/10"
            animate={reduceMotion ? undefined : { rotate: 360 }}
            transition={{
              duration: 160,
              repeat: Infinity,
              ease: 'linear',
            }}
          >
            <StarOrnament className="h-full w-full" />
          </motion.div>

          <motion.div
            variants={entrance}
            initial={reduceMotion ? false : 'hidden'}
            animate="visible"
            transition={smoothTransition}
            className="relative z-10 flex items-center gap-4"
          >
            <BrandLogo />

            <div>
              <p className="text-sm font-bold tracking-wide">
                WAHIDIYAH STORE
              </p>
              <p className="mt-1 text-xs text-neutral-400">
                Sistem Manajemen Penjualan
              </p>
            </div>
          </motion.div>

          <motion.div
            variants={staggerContainer}
            initial={reduceMotion ? false : 'hidden'}
            animate="visible"
            className="relative z-10 my-14 max-w-lg"
          >
            <motion.div
              variants={entrance}
              transition={smoothTransition}
              className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2"
            >
              <ShieldCheck className="h-4 w-4" />
              <span className="text-xs font-medium tracking-wide">
                STORE MANAGEMENT SYSTEM
              </span>
            </motion.div>

            <h1 className="text-4xl font-extrabold leading-[1.2] tracking-tight xl:text-5xl">
              <span className="block overflow-hidden pb-1">
                <motion.span
                  variants={lineReveal}
                  transition={smoothTransition}
                  className="block"
                >
                  Kelola toko.
                </motion.span>
              </span>

              <span className="block overflow-hidden pb-1">
                <motion.span
                  variants={lineReveal}
                  transition={smoothTransition}
                  className="block text-neutral-400"
                >
                  Lebih mudah.
                </motion.span>
              </span>
            </h1>

            <motion.p
              variants={entrance}
              transition={smoothTransition}
              className="mt-6 max-w-md text-sm leading-7 text-neutral-400 xl:text-base"
            >
              Solusi untuk membantu mengelola penjualan, produk, persediaan,
              dan organisasi toko dalam satu sistem.
            </motion.p>

            <motion.div
              variants={staggerContainer}
              className="mt-10 grid grid-cols-2 gap-3"
            >
              {FEATURES.map(({ icon: Icon, label }) => (
                <motion.div
                  key={label}
                  variants={entrance}
                  transition={smoothTransition}
                  whileHover={
                    reduceMotion
                      ? undefined
                      : { y: -3, backgroundColor: 'rgba(255,255,255,0.16)' }
                  }
                  className="flex items-center gap-3 rounded-full border border-white/15 bg-white/5 p-2 pr-4"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="text-xs font-medium">{label}</span>
                </motion.div>
              ))}
            </motion.div>
          </motion.div>

          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduceMotion ? 0 : 0.7 }}
            className="relative z-10 flex items-end justify-between gap-4 border-t border-white/15 pt-6"
          >
            <LiveClock />

            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              WAHIDIYAH STORE
            </div>
          </motion.div>
        </section>

        {/* PANEL LOGIN */}
        <section className="relative flex items-center justify-center overflow-hidden bg-white px-5 py-10 sm:px-8 lg:px-10 xl:px-16">

          <GeometricPattern className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 text-neutral-900 opacity-[0.04]" />

          <div className="relative w-full max-w-md">

            {/* BRANDING MOBILE */}
            <motion.div
              variants={entrance}
              initial={reduceMotion ? false : 'hidden'}
              animate="visible"
              transition={smoothTransition}
              className="mb-9 flex flex-col items-center text-center lg:hidden"
            >
              <BrandLogo mobile />

              <h1 className="mt-4 text-lg font-extrabold tracking-tight text-neutral-950">
                WAHIDIYAH STORE
              </h1>

              <p className="mt-1 text-xs text-neutral-500">
                Sistem Manajemen Penjualan
              </p>
            </motion.div>

            <motion.div
              initial={
                reduceMotion ? false : { opacity: 0, y: 24, scale: 0.985 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ ...smoothTransition, delay: 0.12 }}
            >
              <div className="relative mb-8">
                <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-neutral-100 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-700">
                  <Sparkles size={12} />
                  Store Access
                </p>

                <h2 className="text-3xl font-extrabold tracking-tight text-neutral-950">
                  Selamat datang
                </h2>

                <p className="mt-2 text-sm leading-relaxed text-neutral-500">
                  Masuk menggunakan akun yang telah terdaftar.
                </p>
              </div>

              {(sessionExpired || pendingLocalCount > 0) && (
                <div
                  role="status"
                  className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
                >
                  {sessionExpired
                    ? 'Sesi Anda telah berakhir. Masuk kembali saat online.'
                    : 'Terdapat transaksi lokal di perangkat ini.'}
                  {pendingLocalCount > 0
                    ? ` ${pendingLocalCount} transaksi tertunda tetap tersimpan aman dan akan disinkronkan setelah masuk.`
                    : ''}
                </div>
              )}

              {/* FORM DENGAN EFEK GETAR */}
              <motion.div
                animate={
                  error && !reduceMotion
                    ? { x: [0, -8, 8, -5, 5, 0] }
                    : { x: 0 }
                }
                transition={{ duration: 0.4 }}
              >
                <form onSubmit={onSubmit} noValidate className="space-y-5">

                  {/* EMAIL */}
                  <div className="space-y-2">
                    <label
                      htmlFor="login-email"
                      className="block pl-1 text-xs font-bold tracking-wide text-neutral-700"
                    >
                      ALAMAT EMAIL
                    </label>

                    <div className="group relative">
                      <span className="pointer-events-none absolute left-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-neutral-200 text-neutral-500 transition-colors group-focus-within:bg-neutral-900 group-focus-within:text-white">
                        <Mail className="h-4 w-4" />
                      </span>

                      <input
                        id="login-email"
                        type="email"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        autoFocus
                        value={email}
                        disabled={submitting || success}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="Masukkan email"
                        className={`${INPUT_CLASS} pr-4`}
                      />
                    </div>
                  </div>

                  {/* PASSWORD */}
                  <div className="space-y-2">
                    <label
                      htmlFor="login-password"
                      className="block pl-1 text-xs font-bold tracking-wide text-neutral-700"
                    >
                      KATA SANDI
                    </label>

                    <div className="group relative">
                      <span className="pointer-events-none absolute left-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-neutral-200 text-neutral-500 transition-colors group-focus-within:bg-neutral-900 group-focus-within:text-white">
                        <LockKeyhole className="h-4 w-4" />
                      </span>

                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        disabled={submitting || success}
                        onChange={(event) => setPassword(event.target.value)}
                        onKeyDown={(event) =>
                          setCapsLock(event.getModifierState('CapsLock'))
                        }
                        onKeyUp={(event) =>
                          setCapsLock(event.getModifierState('CapsLock'))
                        }
                        onBlur={() => setCapsLock(false)}
                        placeholder="Masukkan kata sandi"
                        className={`${INPUT_CLASS} pr-12`}
                      />

                      <button
                        type="button"
                        onClick={() => setShowPassword((previous) => !previous)}
                        disabled={submitting || success}
                        aria-label={
                          showPassword
                            ? 'Sembunyikan kata sandi'
                            : 'Tampilkan kata sandi'
                        }
                        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-full text-neutral-400 transition hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-50"
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.span
                            key={showPassword ? 'hidden' : 'visible'}
                            initial={
                              reduceMotion ? false : { opacity: 0, scale: 0.75 }
                            }
                            animate={{ opacity: 1, scale: 1 }}
                            exit={
                              reduceMotion
                                ? undefined
                                : { opacity: 0, scale: 0.75 }
                            }
                            className="flex"
                          >
                            {showPassword ? (
                              <EyeOff className="h-[18px] w-[18px]" />
                            ) : (
                              <Eye className="h-[18px] w-[18px]" />
                            )}
                          </motion.span>
                        </AnimatePresence>
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {capsLock && (
                        <motion.p
                          initial={
                            reduceMotion ? false : { opacity: 0, height: 0 }
                          }
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={
                            reduceMotion
                              ? undefined
                              : { opacity: 0, height: 0 }
                          }
                          className="flex items-center gap-1.5 overflow-hidden pl-1 text-[11px] font-medium text-neutral-700"
                        >
                          <TriangleAlert className="h-3.5 w-3.5" />
                          Caps Lock sedang menyala.
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* ERROR */}
                  <AnimatePresence mode="wait">
                    {error && (
                      <motion.div
                        key="login-error"
                        initial={
                          reduceMotion
                            ? false
                            : { opacity: 0, height: 0, y: -6 }
                        }
                        animate={{ opacity: 1, height: 'auto', y: 0 }}
                        exit={
                          reduceMotion
                            ? undefined
                            : { opacity: 0, height: 0, y: -6 }
                        }
                        role="alert"
                        aria-live="polite"
                        className="overflow-hidden"
                      >
                        <div className="flex items-start gap-3 rounded-2xl border border-neutral-300 bg-neutral-100 px-4 py-3">
                          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700" />
                          <p className="text-xs font-medium leading-relaxed text-neutral-800">
                            {error}
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* TOMBOL LOGIN */}
                  <motion.button
                    type="submit"
                    disabled={submitting || success || !email.trim() || !password}
                    whileHover={
                      reduceMotion || submitting || success
                        ? undefined
                        : { scale: 1.012, y: -1 }
                    }
                    whileTap={
                      reduceMotion || submitting || success
                        ? undefined
                        : { scale: 0.985 }
                    }
                    className="group flex h-12 w-full items-center justify-center gap-2 rounded-full bg-neutral-950 px-5 text-sm font-bold text-white shadow-lg transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-neutral-900/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {success ? (
                        <motion.span
                          key="success"
                          initial={reduceMotion ? false : { opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="flex items-center gap-2"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Login berhasil
                        </motion.span>
                      ) : submitting ? (
                        <motion.span
                          key="loading"
                          initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center gap-2"
                        >
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Memverifikasi akun...
                        </motion.span>
                      ) : (
                        <motion.span
                          key="idle"
                          initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center gap-2"
                        >
                          Masuk ke Dashboard
                          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </motion.button>
                </form>
              </motion.div>

              {/* INFORMASI KEAMANAN */}
              <div className="relative mt-7 flex items-start gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-neutral-800 ring-1 ring-neutral-200">
                  <ShieldCheck className="h-[18px] w-[18px]" />
                </span>

                <div>
                  <p className="text-xs font-bold text-neutral-800">
                    Akses Terbatas
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
                    Halaman ini hanya dapat diakses oleh pengguna yang telah
                    terdaftar dan memiliki izin akses.
                  </p>
                </div>
              </div>

              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.55 }}
                className="mt-7 space-y-3 text-center"
              >
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-neutral-700" />
                  Sistem autentikasi Wahidiyah Store
                </div>
              </motion.div>
            </motion.div>
          </div>
        </section>
      </div>
    </main>
  );
}
