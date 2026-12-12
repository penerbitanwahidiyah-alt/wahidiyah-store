import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SwitchProps {
  /** Nama sakelar untuk pembaca layar. */
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Teks status yang selalu tampil di samping sakelar (bukan hanya warna). */
  onText?: string;
  offText?: string;
  loading?: boolean;
  disabled?: boolean;
}

/** Sakelar on/off berukuran tetap, target sentuh 44 px. */
export function Switch({
  label,
  checked,
  onChange,
  onText = 'Aktif',
  offText = 'Mati',
  loading = false,
  disabled,
}: SwitchProps) {
  const off = disabled || loading;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={off}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 shrink-0 items-center gap-2 rounded-full disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="w-20 text-right text-caption text-ink-muted">
        {loading ? (
          <Loader2 className="ml-auto h-4 w-4 animate-spin" aria-hidden="true" />
        ) : checked ? (
          onText
        ) : (
          offText
        )}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-fast ease-soft',
          checked ? 'bg-primary' : 'bg-border-strong',
        )}
      >
        <span
          className={cn(
            'absolute left-0 top-1 h-5 w-5 rounded-full bg-surface shadow-sm transition-transform duration-fast ease-soft',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </span>
    </button>
  );
}
