
import CountUp from '../components/ui/CountUp';
import storeLogo from '../assets/logo-wahidiyah-store.png';

interface LoadingPageProps {
    progress?: number;
    message?: string;
    onComplete?: () => void;
  }
  
  export function LoadingPage({
    progress = 100,
    message = 'Menyiapkan aplikasi...',
    onComplete,
  }: LoadingPageProps) {
return (
    <main
      role="status"
      aria-label="Memuat Wahidiyah Store"
      className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral-950 px-6 text-white"
    >
      {/* Background decoration */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 40%, rgba(255,255,255,.09), transparent 35%)',
        }}
      />

      <div className="relative flex w-full max-w-sm flex-col items-center text-center">
        {/* Logo */}
        <div className="mb-8 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border border-white/15 bg-white p-2 shadow-2xl">
          <img
            src={storeLogo}
            alt=""
            className="h-full w-full rounded-2xl object-cover"
          />
        </div>

        {/* Brand */}
        <h1 className="text-2xl font-bold tracking-tight">
          Wahidiyah Store
        </h1>

        <p className="mt-2 text-sm tracking-widest text-neutral-400">
          SISTEM KASIR DIGITAL
        </p>

        {/* Percentage */}
        <div className="mt-12 flex items-baseline justify-center">
          <span aria-hidden="true">
          <CountUp
            from={0}
            to={Math.min(100, Math.max(0, progress))}
            mode="count"
            easing="easeOut"
            format="standard"
            duration={1.5}
            delay={0.2}
            trigger="load"
            separator=""
            suffix="%"
            className="text-6xl font-bold tracking-tighter tabular-nums"
            onEnd={onComplete}
            />
          </span>
        </div>

        <p className="mt-3 text-sm text-neutral-400">
            {message}
        </p>

        {/* Progress bar */}
        <div
          aria-hidden="true"
          className="mt-7 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
        >
<div
  className="h-full rounded-full bg-white transition-[width] duration-300 ease-out"
  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
/> 
</div>

        <p className="mt-5 text-xs text-neutral-500">
          Mohon tunggu sebentar
        </p>
      </div>

      <span className="sr-only">
        Aplikasi sedang dimuat.
      </span>
    </main>
  );
}
